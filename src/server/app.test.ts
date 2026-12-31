/**
 * バックエンド API およびローカル JSON 永続化の統合テスト（Vitest）
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CashflowStore } from '../shared/types.js';
import { createApp } from './app.js';

describe('Cashflow Manager API', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cashflow-api-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('GET /api/health returns ok status and timestamps', async () => {
    const app = createApp({ dataDir: tmpDir });
    const res = await app.request('/api/health');

    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; timestamp: string; startedAt: string };
    expect(body.ok).toBe(true);
    expect(typeof body.timestamp).toBe('string');
    expect(typeof body.startedAt).toBe('string');
  });

  it('initializes default preset store and persists CRUD operations to JSON', async () => {
    const app = createApp({ dataDir: tmpDir });

    // 初回取得でプリセットが生成・永続化される
    const initialRes = await app.request('/api/store');
    expect(initialRes.status).toBe(200);
    const initialStore = (await initialRes.json()) as CashflowStore;
    expect(initialStore.categories.length).toBeGreaterThanOrEqual(7);
    expect(initialStore.items.length).toBeGreaterThanOrEqual(10);
    expect(fs.existsSync(path.join(tmpDir, 'cashflow-store.json'))).toBe(true);

    // 実績バッチ登録
    const actualRes = await app.request('/api/actuals', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([
        { itemId: 'item-electricity', month: '2026-01', amount: 15000 },
        { itemId: 'item-car-tax', month: '2026-05', amount: 34500 },
      ]),
    });
    expect(actualRes.status).toBe(200);
    const afterActuals = (await actualRes.json()) as CashflowStore;
    expect(afterActuals.actuals).toHaveLength(2);

    // 手動上書き登録と解除
    const ovRes = await app.request('/api/overrides', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        itemId: 'item-car-inspection',
        month: '2028-04',
        amount: 120000,
        memo: '整備込み見積',
      }),
    });
    expect(ovRes.status).toBe(200);
    const afterOv = (await ovRes.json()) as CashflowStore;
    expect(afterOv.overrides).toHaveLength(1);

    const delOvRes = await app.request('/api/overrides/item-car-inspection/2028-04', {
      method: 'DELETE',
    });
    expect(delOvRes.status).toBe(200);
    const afterDelOv = (await delOvRes.json()) as CashflowStore;
    expect(afterDelOv.overrides).toHaveLength(0);

    // 紐づく項目があるカテゴリ削除は 409 Conflict
    const conflictRes = await app.request('/api/categories/cat-tax', { method: 'DELETE' });
    expect(conflictRes.status).toBe(409);

    // CSV エクスポート（UTF-8 BOM 付きバイト列であることを確認）
    const csvRes = await app.request('/api/export/csv?startMonth=2026-01&months=6');
    expect(csvRes.status).toBe(200);
    const csvBytes = new Uint8Array(await csvRes.arrayBuffer());
    expect(Array.from(csvBytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const csvText = new TextDecoder('utf-8').decode(csvBytes);
    expect(csvText).toContain('電気代');

    // 不正 JSON インポート時は 400 で既存データを保護
    const badImport = await app.request('/api/import/json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schemaVersion: 1, invalid: true }),
    });
    expect(badImport.status).toBe(400);

    // 正常 JSON エクスポート → インポート復元
    const exportRes = await app.request('/api/export/json');
    expect(exportRes.status).toBe(200);
    const exportedJson = await exportRes.text();
    const restoreRes = await app.request('/api/import/json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: exportedJson,
    });
    expect(restoreRes.status).toBe(200);
  });
});
