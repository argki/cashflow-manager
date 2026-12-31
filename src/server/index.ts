/**
 * サーバーエントリポイント
 * Docker コンテナ内で 0.0.0.0:3458 を待ち受け、compose.yaml 側で 127.0.0.1:3458 に限定公開する。
 */
import { serve } from '@hono/node-server';
import path from 'node:path';
import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 3458);
const clientDistDir = path.resolve(process.cwd(), 'dist', 'client');
const dataDir = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
const app = createApp({ clientDistDir, dataDir });

serve(
  {
    fetch: app.fetch,
    port,
    hostname: '0.0.0.0',
  },
  (info) => {
    console.log(`Cashflow Manager server listening on http://127.0.0.1:${info.port}`);
  },
);
