# Pokemon Battle Log - プロジェクトルール (Antigravity 共有設定)

このファイルは、どの端末の Antigravity からこのリポジトリを開いても自動的に読み込まれるプロジェクト固有のルールです。

## プロジェクト概要
- **アプリ名**: ポケモン対戦記録 (Pokemon Battle Log)
- **技術構成**: ビルド不要の Vanilla HTML / CSS / JavaScript (PWA)
- **クラウド連携**:
  - **Firebase Authentication & Cloud Firestore** (`pokemon-battle-log-9eaf6`): ユーザー認証・対戦ログ・パーティ等のクラウド保存
  - **Google Identity Services & Drive Uploader** (`src/utils/driveUploader.js`): 録画データのアップロード連携
- **主なファイル構成**:
  - `index.html`: エントリーポイント・Firebase SDK 初期化
  - `src/js/app.js`: メインアプリケーションロジック
  - `src/js/pc_auto_mode.js`: PC 自動記録モード
  - `src/css/style.css`: スタイルシート
  - `scripts/`: OCR・画面認識エンジンおよびローカルサーバー (`serve.ps1`)
  - `data/`: ポケモン・技・持ち物などのマスターデータ
  - `docs/`: 仕様書・セットアップ手順書

## 開発・編集時のルール
1. **文字コードは必ず UTF-8 を維持する**
   - `src/js/app.js` は規模が大きく日本語文字列を多く含むため、編集時に文字化けやエンコーディング破損を起こさないこと。
2. **編集後の構文チェック**
   - `src/js/app.js` やその他 JS ファイルを編集したら、可能な限り `node --check src/js/app.js` などで構文エラーがないことを確認する。
3. **一時ファイルの配置**
   - デバッグ用の一時スクリプトや検証ファイルはリポジトリ直下に放置せず、`scratch/`（`.gitignore` 対象）に作成するか、作業後に削除する。
4. **ローカル動作確認**
   - Windows: `start_test_server.bat` を実行（`http://localhost:8000/`）
   - macOS / Linux: `python3 -m http.server 8000` などでリポジトリルートを配信
5. **クラウド同期と引き継ぎ**
   - ユーザーデータのクラウド保存は Firebase (Auth + Firestore) を前提とする。
   - 設計変更や他端末へ引き継ぎたいタスクメモは `docs/` 配下に Markdown で残し、Git にコミットする。
