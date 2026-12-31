# 収支予測マネージャー (cashflow-manager)

過去の実績から今後の収入・支出を推測し、グラフ化する完全ローカル完結型の Web アプリケーションです。

## 技術スタック

- **フロントエンド**: TypeScript / React 19 / Vite 8 / Recharts
- **バックエンド**: Hono（`@hono/node-server`）
- **永続化**: ローカルマウントディレクトリ（`./data` → `/app/data`）
- **実行基盤**: Docker / Docker Compose（`127.0.0.1:3458` 限定公開）

## 起動・停止・更新

### Windows

- 起動: `start.bat` をダブルクリック
- 停止: `stop.bat` をダブルクリック
- 更新: `update.bat` をダブルクリック

### macOS

- 起動: `start.command` をダブルクリック
- 停止: `stop.command` をダブルクリック
- 更新: `update.command` をダブルクリック

### コマンドライン

```bash
docker compose up -d --build
docker compose down
```

アプリ URL: http://127.0.0.1:3458
