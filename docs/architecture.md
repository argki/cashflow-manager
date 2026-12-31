# アーキテクチャ設計 — 収支予測マネージャー (cashflow-manager)

## 1. 構成概要

- **Frontend (`src/client/`)**: React 19 + TypeScript + Vite 8 + Recharts
- **Backend (`src/server/`)**: Hono + `@hono/node-server`
- **Shared (`src/shared/`)**: UI・サーバー共通の型定義およびドメインロジック
- **Storage (`./data`)**: ホストバインドマウントによるローカル永続化
- **Runtime**: Docker / Docker Compose (`node:26-alpine`, `127.0.0.1:3458:3458`)

## 2. エンドポイント（初期）

- `GET /api/health` — ヘルスチェック（`ok`, `timestamp`, `startedAt`）
- `GET /*` — ビルド済みクライアント静的ファイルおよび SPA フォールバック
