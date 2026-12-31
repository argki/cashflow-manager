import { serveStatic } from '@hono/node-server/serve-static';
import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import type { HealthResponse } from '../shared/types.js';

const SERVER_STARTED_AT = new Date().toISOString();

export function createApp(clientDistDir?: string): Hono {
  const app = new Hono();

  app.get('/api/health', (c) => {
    c.header('Access-Control-Allow-Origin', '*');
    const body: HealthResponse = {
      ok: true,
      timestamp: new Date().toISOString(),
      startedAt: SERVER_STARTED_AT,
    };
    return c.json(body);
  });

  if (clientDistDir && fs.existsSync(clientDistDir)) {
    const relativeRoot = path.relative(process.cwd(), clientDistDir) || '.';
    app.use('/*', serveStatic({ root: relativeRoot }));
    app.get('*', (c) => {
      const indexHtmlPath = path.join(clientDistDir, 'index.html');
      if (fs.existsSync(indexHtmlPath)) {
        return c.html(fs.readFileSync(indexHtmlPath, 'utf-8'));
      }
      return c.text('Not Found', 404);
    });
  }

  return app;
}
