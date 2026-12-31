#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

echo "[収支予測マネージャー] コンテナを停止しています..."
docker compose down
echo "[収支予測マネージャー] 停止しました。"
