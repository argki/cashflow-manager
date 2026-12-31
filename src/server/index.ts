import { serve } from '@hono/node-server';
import path from 'node:path';
import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 3458);
const clientDistDir = path.resolve(process.cwd(), 'dist', 'client');
const app = createApp(clientDistDir);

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
