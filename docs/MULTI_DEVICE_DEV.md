# 複数端末・クラウド連携での開発ガイド

このリポジトリを複数端末から Antigravity で安全に開発するための運用手順です。

## 構成の役割分担
- **ソースコード**: GitHub (`https://github.com/varonvgc/pokemon-battle-log.git`)
- **Antigravity の共有ルール**: リポジトリ直下の `AGENTS.md`（Git で自動同期）
- **アプリのデータ（対戦記録・パーティ等）**: Firebase Auth + Cloud Firestore（アプリ内でログインして自動同期）

## 初期セットアップ（新しい端末・または OneDrive 外への移行時）
OneDrive や Dropbox などのクラウドストレージ同期フォルダ内に Git リポジトリを置くと `.git` が破損する恐れがあるため、**必ずローカル専用フォルダ**に `clone` してください。

### Windows の例
```powershell
mkdir C:\dev -Force
cd C:\dev
git clone https://github.com/varonvgc/pokemon-battle-log.git
```

### macOS / Linux の例
```bash
mkdir -p ~/dev
cd ~/dev
git clone https://github.com/varonvgc/pokemon-battle-log.git
```

`clone` が終わったら、Antigravity からそのフォルダ（例: `C:\dev\pokemon-battle-log`）を開いて開発します。

## 普段の開発フロー
1. **作業開始前**（最新コードを取得）:
   ```bash
   git pull
   ```
2. **ローカル動作確認**:
   - Windows: `start_test_server.bat` を実行 → `http://localhost:8000/`
   - macOS / Linux: `python3 -m http.server 8000` → `http://localhost:8000/`
3. **作業終了時**（変更をクラウドへ反映）:
   ```bash
   git status
   git add .
   git commit -m "変更内容の要約"
   git push
   ```

## 別端末へ作業を引き継ぐコツ
- Antigravity の会話履歴自体は端末ローカルに保存されます。
- 途中の設計メモや未完了タスクがある場合は、`docs/` 内にメモを残して `git push` し、別端末の Antigravity で `@docs/...` を参照させるとスムーズに続きから再開できます。
