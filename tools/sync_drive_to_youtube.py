#!/usr/bin/env python3
"""
Google Drive から YouTube (限定公開) への自動動画転送スクリプト

※ レコードの保存先:
   - 現行: users/{uid}/records/{recordId} (サブコレクション、Webアプリが正として扱う)
   - 旧式: users/{uid}/data/main の records 配列 (未移行ユーザー向けにフォールバック)

1. Firestoreから全ユーザーの sync_status == "pending" の対戦ログレコードを検索
2. created_at (または date) が古い順にソートし、成功件数が上限
   (既定100件、環境変数 MAX_DAILY_UPLOADS で変更可能) に達するまで転送
3. Google Driveから一時ダウンロード
4. YouTube Data API v3 で限定公開 (unlisted) アップロード
5. Firestoreレコード更新 (video_url -> https://youtu.be/{VIDEO_ID}, sync_status -> "uploaded")
6. Google Driveの元動画ファイルを削除
7. クォータ上限到達時は安全に中断
"""

import os
import sys
import json
import hashlib
import tempfile
import traceback
from datetime import datetime

# Google API
from google.auth.exceptions import RefreshError
from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build
from googleapiclient.http import MediaIoBaseDownload, MediaFileUpload
from googleapiclient.errors import HttpError

# Firebase
import firebase_admin
from firebase_admin import credentials, firestore

# 定数設定
# 1回あたりの最大転送件数。2026-06-01 以降、videos.insert は
# 専用クォータ枠 (既定 100 回/日、1 回 = 1) で数えられるため、
# 旧来の「1600 units/本 × 6 本 = 9600 units」という上限は当てはまらない。
# 残る上限はチャンネル自体の1日アップロード上限で、到達した場合は
# uploadLimitExceeded を受けて安全に中断し、残りは pending のまま次回に回る。
DEFAULT_MAX_DAILY_UPLOADS = 100
MAX_UPLOADS_LIMIT = 100  # videos.insert 専用枠の既定上限 (回/日)
MAX_CONSECUTIVE_FAILURES = 5  # 連続失敗が続く場合は障害とみなして中断する
SCOPES = [
    'https://www.googleapis.com/auth/youtube.upload',
    'https://www.googleapis.com/auth/youtube',
    'https://www.googleapis.com/auth/drive'
]
PENDING_STATUSES = ('pending', 'drive_pending')
BATCH_CLIENT_ID = 'youtube-sync-batch'  # mainドキュメントの updatedBy に記録 (他端末の競合バナー表示用)
QUOTA_REASONS = ('quotaExceeded', 'uploadLimitExceeded', 'dailyLimitExceeded',
                 'rateLimitExceeded', 'userRateLimitExceeded')


def get_max_daily_uploads():
    """環境変数 MAX_DAILY_UPLOADS から転送上限を読む。

    未設定・不正値の場合は既定の100件にフォールバックし、
    1〜100 (videos.insert 専用枠の既定上限) の範囲に収める。
    """
    raw = os.environ.get('MAX_DAILY_UPLOADS', '').strip()
    if not raw:
        return DEFAULT_MAX_DAILY_UPLOADS
    try:
        value = int(raw)
    except ValueError:
        print(f"⚠️ MAX_DAILY_UPLOADS={raw!r} は数値ではないため、既定の {DEFAULT_MAX_DAILY_UPLOADS} 件で実行します。")
        return DEFAULT_MAX_DAILY_UPLOADS
    clamped = max(1, min(value, MAX_UPLOADS_LIMIT))
    if clamped != value:
        print(f"⚠️ MAX_DAILY_UPLOADS={value} を {clamped} 件に制限します。")
    return clamped


def now_ms():
    return int(datetime.now().timestamp() * 1000)

def init_google_apis():
    """OAuth 2.0 資格情報から Google Drive & YouTube API クライアントを初期化"""
    client_id = os.environ.get("GCP_CLIENT_ID")
    client_secret = os.environ.get("GCP_CLIENT_SECRET")
    refresh_token = os.environ.get("GCP_REFRESH_TOKEN")

    if not all([client_id, client_secret, refresh_token]):
        raise ValueError("環境変数 GCP_CLIENT_ID, GCP_CLIENT_SECRET, GCP_REFRESH_TOKEN が設定されていません。")

    creds = Credentials(
        None,
        refresh_token=refresh_token,
        token_uri="https://oauth2.googleapis.com/token",
        client_id=client_id,
        client_secret=client_secret,
        scopes=SCOPES
    )

    drive_service = build('drive', 'v3', credentials=creds)
    youtube_service = build('youtube', 'v3', credentials=creds)
    return drive_service, youtube_service

def init_firestore():
    """Firebase Admin SDK を初期化して Firestore クライアントを取得"""
    sa_key = os.environ.get("FIREBASE_SERVICE_ACCOUNT_KEY")
    if not sa_key:
        raise ValueError("環境変数 FIREBASE_SERVICE_ACCOUNT_KEY が設定されていません。")

    try:
        # JSON 文字列またはファイルパスの判定
        if sa_key.strip().startswith("{"):
            key_dict = json.loads(sa_key)
            cred = credentials.Certificate(key_dict)
        else:
            cred = credentials.Certificate(sa_key)

        if not firebase_admin._apps:
            firebase_admin.initialize_app(cred)
        return firestore.client()
    except Exception as e:
        raise RuntimeError(f"Firebase Admin SDK 初期化失敗: {e}")

def _is_pending(rec):
    return isinstance(rec, dict) and rec.get('sync_status') in PENDING_STATUSES and rec.get('drive_file_id')

def _sort_key(rec):
    """ソート用キー: created_at → drive_uploaded_at → id (ミリ秒タイムスタンプ) → date の順で採用"""
    for key in ('created_at', 'drive_uploaded_at', 'id'):
        val = rec.get(key)
        if val:
            try:
                return int(val)
            except (TypeError, ValueError):
                pass
    try:
        return int(datetime.fromisoformat(rec.get('date', '')).timestamp() * 1000)
    except Exception:
        return 0

def _uid_of_record_doc(doc):
    """users/{uid}/records/{id} 形式であれば uid を返す。それ以外は None"""
    try:
        user_ref = doc.reference.parent.parent
        if user_ref is not None and user_ref.parent.id == 'users':
            return user_ref.id
    except Exception:
        pass
    return None

def fetch_pending_records(db):
    """
    全ユーザーのレコードから sync_status が pending/drive_pending のものを抽出し、
    古い順 (FIFO) でソートして返す。
    サブコレクション (現行) を正とし、旧 main 配列にしか無いレコードも拾う。
    """
    found = {}  # (uid, record_id) -> item

    # 1. 現行方式: users/{uid}/records/{id}
    sub_total = 0
    try:
        for doc in db.collection_group('records').stream():
            uid = _uid_of_record_doc(doc)
            if not uid:
                continue
            sub_total += 1
            rec = doc.to_dict() or {}
            if not _is_pending(rec):
                continue
            record_id = rec.get('id', doc.id)
            found[(uid, str(record_id))] = {
                'uid': uid,
                'record_id': record_id,
                'record': rec,
                'sub_doc_ref': doc.reference,
                'created_at': _sort_key(rec),
            }
    except Exception as e:
        print(f"⚠️ サブコレクション (records) 取得警告: {e}")
    print(f"  🔍 サブコレクションのレコード数: {sub_total}")

    # 2. 旧方式: users/{uid}/data/main の records 配列 (未移行ユーザー向け)
    legacy_total = 0
    try:
        for d in db.collection_group('data').stream():
            if d.id != 'main':
                continue
            try:
                uid = d.reference.parent.parent.id
            except Exception:
                continue
            records = (d.to_dict() or {}).get('records')
            if not isinstance(records, list):
                continue
            for rec in records:
                legacy_total += 1
                if not _is_pending(rec):
                    continue
                key = (uid, str(rec.get('id')))
                if key in found:
                    continue  # サブコレクション側を優先
                found[key] = {
                    'uid': uid,
                    'record_id': rec.get('id'),
                    'record': rec,
                    'sub_doc_ref': None,
                    'created_at': _sort_key(rec),
                }
    except Exception as e:
        print(f"⚠️ mainドキュメント取得警告: {e}")
    print(f"  🔍 旧形式 (main配列) のレコード数: {legacy_total}")

    pending_items = sorted(found.values(), key=lambda x: x['created_at'])
    return pending_items

def get_drive_file_meta(drive_service, file_id):
    """Drive ファイルのメタデータ (名前・MIMEタイプ・サイズ) を取得。存在しない場合は HttpError(404)"""
    return drive_service.files().get(
        fileId=file_id, fields='id,name,mimeType,size,trashed', supportsAllDrives=True
    ).execute()

def download_drive_file(drive_service, file_id, dest_path):
    """Google Drive から一時ファイルへダウンロード"""
    print(f"  📥 Google Drive からダウンロード中... (File ID: {file_id})")
    request = drive_service.files().get_media(fileId=file_id)
    with open(dest_path, 'wb') as f:
        downloader = MediaIoBaseDownload(f, request, chunksize=1024 * 1024 * 5)
        done = False
        while not done:
            status, done = downloader.next_chunk()
            if status:
                print(f"    ダウンロード進捗: {int(status.progress() * 100)}%")
    print(f"  ✅ ダウンロード完了: {os.path.getsize(dest_path)} bytes")

def create_video_metadata(rec):
    """対戦レコードから YouTube アップロード用のタイトルと概要欄を生成"""
    rec_date = rec.get('date') or datetime.now().strftime('%Y-%m-%d %H:%M')
    result = rec.get('result', '')
    result_str = '【勝利】' if result == 'win' else ('【敗北】' if result == 'lose' else ('【引分】' if result == 'draw' else ''))
    opp = rec.get('oppTrainer')
    opp_str = f" vs {opp}" if opp else ""
    format_str = f"[{rec.get('matchType', 'ランクマ')}]"

    title = f"{format_str} {result_str} ポケモン対戦録画 {opp_str} ({rec_date})"
    if len(title) > 95:
        title = title[:92] + "..."

    description_lines = [
        "ポケモンスカーレット・バイオレット / ポケモン対戦記録動画",
        f"日時: {rec_date}",
        f"形式: {rec.get('matchType', 'ランクマ')} / {rec.get('format', 'bo1').upper()}",
    ]
    if rec.get('regulation'):
        description_lines.append(f"レギュレーション: {rec['regulation']}")
    if rec.get('season'):
        description_lines.append(f"シーズン: {rec['season']}")
    if rec.get('tags'):
        description_lines.append(f"タグ: {', '.join(rec['tags'])}")
    if rec.get('memo'):
        description_lines.append(f"\n■ 対戦メモ:\n{rec['memo']}")
    
    description_lines.append("\n※ この動画は対戦記録アプリより限定公開で自動転送されたアーカイブです。")

    return {
        'snippet': {
            'title': title,
            'description': "\n".join(description_lines),
            'tags': ['Pokemon', 'ポケモン対戦', 'バトルログ'],
            'categoryId': '20'  # 20 = Gaming
        },
        'status': {
            'privacyStatus': 'unlisted',  # 限定公開（URLを知っている人のみ閲覧可能）
            'selfDeclaredMadeForKids': False
        }
    }

def upload_to_youtube(youtube_service, file_path, metadata, mimetype='video/mp4'):
    """YouTube Data API v3 で動画をアップロード (限定公開)"""
    print(f"  📤 YouTube へアップロード中 (限定公開, {mimetype})...")
    body = metadata
    media = MediaFileUpload(file_path, mimetype=mimetype, chunksize=1024 * 1024 * 5, resumable=True)

    request = youtube_service.videos().insert(
        part="snippet,status",
        body=body,
        media_body=media
    )

    response = None
    while response is None:
        status, response = request.next_chunk()
        if status:
            print(f"    アップロード進捗: {int(status.progress() * 100)}%")

    video_id = response.get('id')
    print(f"  🎉 YouTube アップロード完了！ Video ID: {video_id}")
    return video_id

def delete_drive_file(drive_service, file_id):
    """Google Drive からファイルを削除"""
    print(f"  🗑️ Google Drive からファイル削除中... (File ID: {file_id})")
    try:
        drive_service.files().delete(fileId=file_id).execute()
        print("  ✅ Google Drive のファイル削除完了")
    except Exception as e:
        print(f"  ⚠️ Google Drive のファイル削除に失敗しました (手動削除推奨): {e}")

def _update_share_data(db, uid, main_data, record_id, share_fields):
    """共有用 shares_data/{hash} の該当レコードにも反映 (共有が有効な場合のみ)"""
    share_passcode = main_data.get('sharePasscode', '')
    if not (main_data.get('shareEnabled') and share_passcode):
        return
    try:
        hash_str = hashlib.sha256(f"{uid}:{share_passcode}".encode('utf-8')).hexdigest()
        share_ref = db.collection('shares_data').document(hash_str)
        share_doc = share_ref.get()
        if not share_doc.exists:
            return
        share_records = (share_doc.to_dict() or {}).get('records', [])
        updated = False
        for sr in share_records:
            if isinstance(sr, dict) and str(sr.get('id')) == str(record_id):
                sr.update(share_fields)
                updated = True
                break
        if updated:
            share_ref.update({'records': share_records, 'updatedAt': firestore.SERVER_TIMESTAMP})
            print(f"  ✅ Firestore shares_data レコード更新完了 (Record ID: {record_id})")
    except Exception as e:
        print(f"  ⚠️ shares_data 更新エラー: {e}")

def update_firestore_record(db, uid, record_id, fields, sub_doc_ref=None, share_fields=None):
    """
    Firestore の該当レコードを更新する。
    - サブコレクション users/{uid}/records/{id} (現行・Webアプリが正として扱う)
    - 旧 main ドキュメントの records 配列 (残っている場合のみ)
    - mainドキュメントの updatedAt/updatedBy を更新し、開いている端末に「最新データあり」を通知
    - shares_data (共有有効時)
    """
    updated_any = False

    # 1. サブコレクション
    if sub_doc_ref is None:
        sub_doc_ref = db.collection('users').document(uid).collection('records').document(str(record_id))
    try:
        if sub_doc_ref.get().exists:
            sub_doc_ref.update(fields)
            updated_any = True
            print(f"  ✅ Firestore サブコレクション レコード更新完了 (Record ID: {record_id})")
    except Exception as e:
        print(f"  ⚠️ サブコレクション更新エラー: {e}")

    # 2. 旧 main 配列 + 競合通知 + 共有データ
    main_doc_ref = db.collection('users').document(uid).collection('data').document('main')
    main_doc = main_doc_ref.get()
    main_data = (main_doc.to_dict() or {}) if main_doc.exists else {}

    main_update = {
        'updatedAt': firestore.SERVER_TIMESTAMP,
        'updatedBy': BATCH_CLIENT_ID,
    }
    records = main_data.get('records')
    if isinstance(records, list):
        for rec in records:
            if isinstance(rec, dict) and str(rec.get('id')) == str(record_id):
                rec.update(fields)
                main_update['records'] = records
                updated_any = True
                print(f"  ✅ Firestore mainドキュメント(旧形式) レコード更新完了 (Record ID: {record_id})")
                break
    try:
        main_doc_ref.set(main_update, merge=True)
    except Exception as e:
        print(f"  ⚠️ mainドキュメント更新エラー: {e}")

    if share_fields:
        _update_share_data(db, uid, main_data, record_id, share_fields)

    if not updated_any:
        print(f"  ⚠️ レコード ID {record_id} が Firestore 上に見つかりませんでした")
    return updated_any

def mark_uploaded(db, item, youtube_video_id):
    url = f"https://youtu.be/{youtube_video_id}"
    fields = {
        'video_url': url,
        'youtube_video_id': youtube_video_id,
        'sync_status': 'uploaded',
        'synced_at': now_ms(),
        'sync_error': firestore.DELETE_FIELD,
    }
    return update_firestore_record(
        db, item['uid'], item['record_id'], fields, item.get('sub_doc_ref'),
        share_fields={'video_url': url, 'youtube_video_id': youtube_video_id}
    )

def mark_error(db, item, message):
    """恒久的なエラー (Driveファイル消失など)。pending から外して無限リトライを防ぐ"""
    fields = {
        'sync_status': 'error',
        'sync_error': str(message)[:500],
        'synced_at': now_ms(),
    }
    try:
        update_firestore_record(db, item['uid'], item['record_id'], fields, item.get('sub_doc_ref'))
    except Exception as e:
        print(f"  ⚠️ エラーステータス書き込み失敗: {e}")

def _http_error_info(err):
    """HttpError から (status, reasons, 本文) を取り出す"""
    status = getattr(getattr(err, 'resp', None), 'status', None)
    content = ''
    try:
        content = err.content.decode('utf-8', errors='ignore')
    except Exception:
        content = str(err)
    reasons = []
    try:
        for d in (json.loads(content).get('error', {}).get('errors') or []):
            if d.get('reason'):
                reasons.append(d['reason'])
    except Exception:
        pass
    return status, reasons, content

def main():
    print("=" * 60)
    print("🚀 Google Drive ➔ YouTube 自動転送バッチ開始")
    print(f"実行時刻: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
    print("=" * 60)

    # 1. 各種クライアント初期化
    try:
        drive_service, youtube_service = init_google_apis()
        db = init_firestore()
    except Exception as e:
        print(f"❌ 初期化エラー: {e}")
        sys.exit(1)

    # 2. 待機中 (pending) のレコードを取得
    pending_items = fetch_pending_records(db)
    print(f"📋 転送待機中の動画総数: {len(pending_items)} 件")

    if not pending_items:
        print("✨ 転送対象の動画はありませんでした。処理を終了します。")
        return

    # 古い順に、成功件数が上限（既定100件、MAX_DAILY_UPLOADS で変更可能）に
    # 達するまで転送する。失敗したレコードで枠を消費しないため、
    # 壊れた古いレコードがあっても後続の転送で上限まで埋められる。
    max_daily_uploads = get_max_daily_uploads()
    print(f"🎯 転送目標: 最大 {max_daily_uploads} 件成功まで (待機中 {len(pending_items)} 件、古い順)")
    print()

    success_count = 0
    failure_count = 0
    attempted_count = 0
    consecutive_failures = 0
    fatal = False
    quota_stopped = False  # クォータ/アップロード上限到達は正常終了として扱う

    for item in pending_items:
        if success_count >= max_daily_uploads:
            break
        if consecutive_failures >= MAX_CONSECUTIVE_FAILURES:
            print(f"🛑 {MAX_CONSECUTIVE_FAILURES} 件連続で失敗したため、障害とみなして中断します。残りは次回実行します。")
            break
        attempted_count += 1
        uid = item['uid']
        rec = item['record']
        record_id = item['record_id']
        drive_file_id = rec.get('drive_file_id')

        print(f"[試行 {attempted_count} 件目 / 成功 {success_count}/{max_daily_uploads}] レコード処理中 (ID: {record_id}, User: {uid})")

        temp_video_path = None
        stage = 'drive'  # どの段階で失敗したか (drive / youtube / firestore)
        try:
            # Drive 上のファイル存在確認 + MIMEタイプ取得
            meta = get_drive_file_meta(drive_service, drive_file_id)
            if meta.get('trashed'):
                raise FileNotFoundError(f"Drive ファイルがゴミ箱にあります: {meta.get('name')}")
            mimetype = meta.get('mimeType') or 'video/mp4'
            if not mimetype.startswith('video/'):
                mimetype = 'video/mp4'
            ext = os.path.splitext(meta.get('name') or '')[1] or '.mp4'
            print(f"  📄 Drive ファイル: {meta.get('name')} ({mimetype}, {meta.get('size', '?')} bytes)")

            # 一時ファイル作成
            with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as temp_file:
                temp_video_path = temp_file.name

            # Google Drive からダウンロード
            download_drive_file(drive_service, drive_file_id, temp_video_path)

            # YouTube メタデータ作成 & アップロード
            stage = 'youtube'
            metadata = create_video_metadata(rec)
            youtube_video_id = upload_to_youtube(youtube_service, temp_video_path, metadata, mimetype)

            # Firestore 更新 (失敗時は Drive を消さない＝データを失わない)
            stage = 'firestore'
            if not mark_uploaded(db, item, youtube_video_id):
                raise RuntimeError(f"Firestore 更新に失敗したため Drive ファイルは削除しません (YouTube: {youtube_video_id})")

            # Google Drive 元動画削除
            delete_drive_file(drive_service, drive_file_id)

            success_count += 1
            consecutive_failures = 0
            print(f"  ✨ 転送パイプライン完了: https://youtu.be/{youtube_video_id}")
            print()

        except RefreshError as e:
            # リフレッシュトークン失効など。全件失敗するので即中断してジョブを失敗させる
            print(f"❌ OAuth 認証エラー (GCP_REFRESH_TOKEN が失効/取り消しの可能性): {e}")
            fatal = True
            break
        except HttpError as err:
            status, reasons, content = _http_error_info(err)
            print(f"❌ Google API エラー [{stage}] status={status} reasons={reasons}")
            print(f"   {content[:1000]}")
            failure_count += 1
            consecutive_failures += 1
            if status == 429 or any(r in QUOTA_REASONS for r in reasons):
                print("🛑 API のクォータ上限に達しました。バッチを安全に中断し、残りは次回実行します。")
                quota_stopped = True
                break
            if status == 401:
                print("🛑 認証エラーのため中断します。GCP_REFRESH_TOKEN 等を確認してください。")
                fatal = True
                break
            if stage == 'drive' and status == 404:
                print("⚠️ Drive 上にファイルが見つかりません。エラーステータスにして次回以降の対象から外します。")
                mark_error(db, item, f"Drive file not found ({drive_file_id})")
            elif status is not None and status >= 500:
                print("⚠️ 一時的なサーバーエラーです。pending のまま次回再試行します。")
            else:
                print("⚠️ この動画の転送をスキップし、エラーステータスにします。")
                mark_error(db, item, f"[{stage}] HTTP {status} {reasons}")
        except FileNotFoundError as e:
            print(f"❌ {e}")
            failure_count += 1
            consecutive_failures += 1
            mark_error(db, item, str(e))
        except Exception as e:
            print(f"❌ 予期せぬエラー [{stage}]: {e}")
            traceback.print_exc()
            failure_count += 1
            consecutive_failures += 1
            print("⚠️ この動画の転送をスキップして次へ進みます (pending のまま次回再試行)。")
        finally:
            # 一時ファイル削除
            if temp_video_path and os.path.exists(temp_video_path):
                try:
                    os.remove(temp_video_path)
                except Exception:
                    pass

    print("=" * 60)
    print(f"🏁 バッチ処理完了: 成功 {success_count} / 失敗 {failure_count} / 試行 {attempted_count} 件 (開始時の待機 {len(pending_items)} 件)")
    print("=" * 60)

    # 全件失敗・認証エラー時はジョブを失敗扱いにして GitHub Actions 上で気付けるようにする。
    # ただしクォータ/アップロード上限到達は想定内の停止なので失敗扱いにしない
    # (外部cronとscheduleの二重起動で上限に当たった回が赤くならないように)。
    if fatal or (success_count == 0 and failure_count > 0 and not quota_stopped):
        sys.exit(1)

if __name__ == '__main__':
    main()
