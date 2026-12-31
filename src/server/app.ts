/**
 * Hono バックエンドアプリケーション
 * REST API・ローカル JSON 永続化・SSE 同期・静的ファイル配信を提供する。
 */
import { serveStatic } from '@hono/node-server/serve-static';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Hono, type Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import { generateForecastCsv } from '../shared/domain/csv.js';
import {
  validateActualUpsert,
  validateCategoryInput,
  validateExpenseItemInput,
  validateOverrideUpsert,
  validateSettings,
  validateStore,
} from '../shared/domain/validation.js';
import { getCurrentYearMonth, isValidYearMonth } from '../shared/domain/yearMonth.js';
import type {
  ActualUpsertInput,
  ApiErrorResponse,
  AppSettings,
  CashflowStore,
  Category,
  ExpenseItem,
  HealthResponse,
  OverrideUpsertInput,
} from '../shared/types.js';
import { createStoreEventBus, type StoreEventBus } from './events.js';
import { createJsonStorage, type CashflowStorage } from './storage.js';

const SERVER_STARTED_AT = new Date().toISOString();

export interface CreateAppOptions {
  clientDistDir?: string;
  dataDir?: string;
  storage?: CashflowStorage;
  eventBus?: StoreEventBus;
}

/** 統一エラーレスポンスを返すヘルパー */
function jsonError(
  c: Context,
  status: 400 | 404 | 409 | 500,
  code: string,
  message: string,
  details?: string[],
) {
  const body: ApiErrorResponse = {
    error: {
      code,
      message,
      ...(details && details.length > 0 ? { details } : {}),
    },
  };
  return c.json(body, status);
}

/** Hono アプリケーションインスタンスを生成する */
export function createApp(options: CreateAppOptions | string = {}): Hono {
  const resolvedOptions: CreateAppOptions =
    typeof options === 'string' ? { clientDistDir: options } : options;

  const dataDir =
    resolvedOptions.dataDir ?? process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
  const storage = resolvedOptions.storage ?? createJsonStorage(dataDir);
  const eventBus = resolvedOptions.eventBus ?? createStoreEventBus();
  const app = new Hono();

  /** 変更通知を SSE 購読クライアントへブロードキャストする */
  const publishUpdate = (c: Context, store: CashflowStore) => {
    const sourceClientId = c.req.header('x-client-id') ?? undefined;
    eventBus.publish({
      updatedAt: store.updatedAt,
      sourceClientId,
    });
  };

  // --- ヘルスチェック ---
  app.get('/api/health', (c) => {
    c.header('Access-Control-Allow-Origin', '*');
    const body: HealthResponse = {
      ok: true,
      timestamp: new Date().toISOString(),
      startedAt: SERVER_STARTED_AT,
    };
    return c.json(body);
  });

  // --- ストア全体取得 ---
  app.get('/api/store', async (c) => {
    const store = await storage.read();
    return c.json(store);
  });

  // --- アプリ全体設定更新 ---
  app.put('/api/settings', async (c) => {
    const body = await c.req.json().catch(() => null);
    const check = validateSettings(body);
    if (!check.valid) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '設定内容が不正です。', check.errors);
    }
    const nextSettings = body as AppSettings;
    const updated = await storage.update((store) => ({
      ...store,
      settings: nextSettings,
    }));
    publishUpdate(c, updated);
    return c.json(updated);
  });

  // --- カテゴリ作成 ---
  app.post('/api/categories', async (c) => {
    const body = await c.req.json().catch(() => null);
    const check = validateCategoryInput(body);
    if (!check.valid) {
      return jsonError(c, 400, 'VALIDATION_ERROR', 'カテゴリ入力が不正です。', check.errors);
    }
    const input = body as Partial<Category>;
    const updated = await storage.update((store) => {
      const maxOrder = store.categories.reduce((m, cat) => Math.max(m, cat.sortOrder), 0);
      const newCategory: Category = {
        id: `cat-${crypto.randomUUID().slice(0, 8)}`,
        name: input.name!.trim(),
        color: input.color!,
        sortOrder: input.sortOrder ?? maxOrder + 1,
        archived: Boolean(input.archived),
      };
      return {
        ...store,
        categories: [...store.categories, newCategory],
      };
    });
    publishUpdate(c, updated);
    return c.json(updated, 201);
  });

  // --- カテゴリ更新 ---
  app.put('/api/categories/:id', async (c) => {
    const id = c.req.param('id');
    const body = await c.req.json().catch(() => null);
    const check = validateCategoryInput(body);
    if (!check.valid) {
      return jsonError(c, 400, 'VALIDATION_ERROR', 'カテゴリ入力が不正です。', check.errors);
    }
    const current = await storage.read();
    if (!current.categories.some((cat) => cat.id === id)) {
      return jsonError(c, 404, 'NOT_FOUND', '指定されたカテゴリが見つかりません。');
    }
    const input = body as Partial<Category>;
    const updated = await storage.update((store) => ({
      ...store,
      categories: store.categories.map((cat) =>
        cat.id === id
          ? {
              ...cat,
              name: input.name!.trim(),
              color: input.color!,
              sortOrder: input.sortOrder ?? cat.sortOrder,
              archived: input.archived ?? cat.archived,
            }
          : cat,
      ),
    }));
    publishUpdate(c, updated);
    return c.json(updated);
  });

  // --- カテゴリ削除（項目が紐づく場合は 409） ---
  app.delete('/api/categories/:id', async (c) => {
    const id = c.req.param('id');
    const current = await storage.read();
    if (!current.categories.some((cat) => cat.id === id)) {
      return jsonError(c, 404, 'NOT_FOUND', '指定されたカテゴリが見つかりません。');
    }
    if (current.items.some((item) => item.categoryId === id)) {
      return jsonError(
        c,
        409,
        'CATEGORY_IN_USE',
        'このカテゴリには支出項目が紐づいているため削除できません。アーカイブをご利用ください。',
      );
    }
    const updated = await storage.update((store) => ({
      ...store,
      categories: store.categories.filter((cat) => cat.id !== id),
    }));
    publishUpdate(c, updated);
    return c.json(updated);
  });

  // --- 支出項目作成 ---
  app.post('/api/items', async (c) => {
    const body = await c.req.json().catch(() => null);
    const current = await storage.read();
    const categoryIds = new Set(current.categories.map((cat) => cat.id));
    const check = validateExpenseItemInput(body, categoryIds);
    if (!check.valid) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '支出項目の入力が不正です。', check.errors);
    }
    const input = body as Omit<ExpenseItem, 'id' | 'sortOrder'> & { sortOrder?: number };
    const updated = await storage.update((store) => {
      const maxOrder = store.items.reduce((m, item) => Math.max(m, item.sortOrder), 0);
      const newItem: ExpenseItem = {
        id: `item-${crypto.randomUUID().slice(0, 8)}`,
        categoryId: input.categoryId,
        name: input.name.trim(),
        rule: input.rule,
        baseAmount: input.baseAmount,
        amountSourceMode: input.amountSourceMode,
        startMonth: input.startMonth ?? null,
        endMonth: input.endMonth ?? null,
        memo: input.memo ?? '',
        sortOrder: input.sortOrder ?? maxOrder + 1,
        archived: Boolean(input.archived),
      };
      return {
        ...store,
        items: [...store.items, newItem],
      };
    });
    publishUpdate(c, updated);
    return c.json(updated, 201);
  });

  // --- 支出項目更新 ---
  app.put('/api/items/:id', async (c) => {
    const id = c.req.param('id');
    const body = await c.req.json().catch(() => null);
    const current = await storage.read();
    if (!current.items.some((item) => item.id === id)) {
      return jsonError(c, 404, 'NOT_FOUND', '指定された支出項目が見つかりません。');
    }
    const categoryIds = new Set(current.categories.map((cat) => cat.id));
    const check = validateExpenseItemInput(body, categoryIds);
    if (!check.valid) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '支出項目の入力が不正です。', check.errors);
    }
    const input = body as Omit<ExpenseItem, 'id'>;
    const updated = await storage.update((store) => ({
      ...store,
      items: store.items.map((item) =>
        item.id === id
          ? {
              ...item,
              categoryId: input.categoryId,
              name: input.name.trim(),
              rule: input.rule,
              baseAmount: input.baseAmount,
              amountSourceMode: input.amountSourceMode,
              startMonth: input.startMonth ?? null,
              endMonth: input.endMonth ?? null,
              memo: input.memo ?? '',
              sortOrder: input.sortOrder ?? item.sortOrder,
              archived: input.archived ?? item.archived,
            }
          : item,
      ),
    }));
    publishUpdate(c, updated);
    return c.json(updated);
  });

  // --- 支出項目削除（紐づく実績・上書きも削除） ---
  app.delete('/api/items/:id', async (c) => {
    const id = c.req.param('id');
    const current = await storage.read();
    if (!current.items.some((item) => item.id === id)) {
      return jsonError(c, 404, 'NOT_FOUND', '指定された支出項目が見つかりません。');
    }
    const updated = await storage.update((store) => ({
      ...store,
      items: store.items.filter((item) => item.id !== id),
      actuals: store.actuals.filter((a) => a.itemId !== id),
      overrides: store.overrides.filter((o) => o.itemId !== id),
    }));
    publishUpdate(c, updated);
    return c.json(updated);
  });

  // --- 月次実績 Upsert（単一または配列バッチ対応） ---
  app.put('/api/actuals', async (c) => {
    const body = await c.req.json().catch(() => null);
    const list: unknown[] = Array.isArray(body) ? body : body ? [body] : [];
    if (list.length === 0) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '更新対象の実績データが指定されていません。');
    }
    const current = await storage.read();
    const itemIds = new Set(current.items.map((item) => item.id));
    const errors: string[] = [];
    for (const entry of list) {
      const check = validateActualUpsert(entry, itemIds);
      if (!check.valid) errors.push(...check.errors);
    }
    if (errors.length > 0) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '実績データに不正な値があります。', errors);
    }

    const entries = list as ActualUpsertInput[];
    const updated = await storage.update((store) => {
      const map = new Map(store.actuals.map((a) => [`${a.itemId}::${a.month}`, a]));
      for (const entry of entries) {
        const key = `${entry.itemId}::${entry.month}`;
        if (entry.amount === null) {
          map.delete(key);
        } else {
          const prev = map.get(key);
          const nextUsage =
            entry.usage === null
              ? undefined
              : entry.usage !== undefined
                ? entry.usage
                : prev?.usage;
          map.set(key, {
            itemId: entry.itemId,
            month: entry.month,
            amount: entry.amount,
            ...(nextUsage !== undefined ? { usage: nextUsage } : {}),
            ...(entry.memo !== undefined ? { memo: entry.memo } : {}),
          });
        }
      }
      return {
        ...store,
        actuals: Array.from(map.values()).sort((a, b) => a.month.localeCompare(b.month)),
      };
    });
    publishUpdate(c, updated);
    return c.json(updated);
  });

  // --- 予測手動上書き Upsert ---
  app.put('/api/overrides', async (c) => {
    const body = await c.req.json().catch(() => null);
    const current = await storage.read();
    const itemIds = new Set(current.items.map((item) => item.id));
    const check = validateOverrideUpsert(body, itemIds);
    if (!check.valid) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '上書きデータが不正です。', check.errors);
    }
    const input = body as OverrideUpsertInput;
    const updated = await storage.update((store) => {
      const filtered = store.overrides.filter(
        (o) => !(o.itemId === input.itemId && o.month === input.month),
      );
      filtered.push({
        itemId: input.itemId,
        month: input.month,
        amount: input.amount,
        ...(input.memo !== undefined ? { memo: input.memo } : {}),
      });
      return {
        ...store,
        overrides: filtered.sort((a, b) => a.month.localeCompare(b.month)),
      };
    });
    publishUpdate(c, updated);
    return c.json(updated);
  });

  // --- 予測手動上書き解除 ---
  app.delete('/api/overrides/:itemId/:month', async (c) => {
    const itemId = c.req.param('itemId');
    const month = c.req.param('month');
    if (!isValidYearMonth(month)) {
      return jsonError(c, 400, 'VALIDATION_ERROR', 'month は YYYY-MM 形式で指定してください。');
    }
    const updated = await storage.update((store) => ({
      ...store,
      overrides: store.overrides.filter((o) => !(o.itemId === itemId && o.month === month)),
    }));
    publishUpdate(c, updated);
    return c.json(updated);
  });

  // --- JSON バックアップダウンロード ---
  app.get('/api/export/json', async (c) => {
    const store = await storage.read();
    const stamp = new Date().toISOString().slice(0, 10);
    c.header('Content-Type', 'application/json; charset=utf-8');
    c.header('Content-Disposition', `attachment; filename="cashflow-backup-${stamp}.json"`);
    return c.body(`${JSON.stringify(store, null, 2)}\n`);
  });

  // --- JSON 復元（スキーマ検証後に全件置換） ---
  app.post('/api/import/json', async (c) => {
    const body = await c.req.json().catch(() => null);
    const check = validateStore(body);
    if (!check.valid) {
      return jsonError(
        c,
        400,
        'INVALID_BACKUP_JSON',
        'バックアップ JSON の形式が正しくありません。既存データは変更されていません。',
        check.errors,
      );
    }
    const replaced = await storage.replace(body as CashflowStore);
    publishUpdate(c, replaced);
    return c.json(replaced);
  });

  // --- CSV エクスポート（UTF-8 BOM 付き） ---
  app.get('/api/export/csv', async (c) => {
    const startMonthParam = c.req.query('startMonth') ?? getCurrentYearMonth();
    const monthsParam = Number(c.req.query('months') ?? 36);
    if (!isValidYearMonth(startMonthParam)) {
      return jsonError(
        c,
        400,
        'VALIDATION_ERROR',
        'startMonth は YYYY-MM 形式で指定してください。',
      );
    }
    if (!Number.isInteger(monthsParam) || monthsParam < 1 || monthsParam > 120) {
      return jsonError(c, 400, 'VALIDATION_ERROR', 'months は 1〜120 の整数で指定してください。');
    }
    const store = await storage.read();
    const csv = generateForecastCsv(store, startMonthParam, monthsParam);
    c.header('Content-Type', 'text/csv; charset=utf-8');
    c.header(
      'Content-Disposition',
      `attachment; filename="cashflow-forecast-${startMonthParam}-${monthsParam}m.csv"`,
    );
    return c.body(csv);
  });

  // --- SSE リアルタイム同期 ---
  app.get('/api/events', (c) => {
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ event: 'connected', data: JSON.stringify({ ok: true }) });
      const unsubscribe = eventBus.subscribe((event) => {
        void stream.writeSSE({
          event: 'store-updated',
          data: JSON.stringify(event),
        });
      });

      const heartbeat = setInterval(() => {
        void stream.writeSSE({ event: 'ping', data: '' });
      }, 25000);

      await new Promise<void>((resolve) => {
        stream.onAbort(() => {
          clearInterval(heartbeat);
          unsubscribe();
          resolve();
        });
      });
    });
  });

  // --- 静的クライアント配信 & SPA フォールバック ---
  const clientDistDir = resolvedOptions.clientDistDir;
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
