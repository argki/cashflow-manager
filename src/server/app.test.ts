import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';

describe('GET /api/health', () => {
  it('returns ok status and timestamps', async () => {
    const app = createApp();
    const res = await app.request('/api/health');

    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; timestamp: string; startedAt: string };
    expect(body.ok).toBe(true);
    expect(typeof body.timestamp).toBe('string');
    expect(typeof body.startedAt).toBe('string');
  });
});
