/**
 * フロントエンド API クライアント
 * 各タブごとに固有の X-Client-Id を付与し、SSE で他タブからの変更のみ自動再取得する。
 */
import type {
  ActualUpsertInput,
  ApiErrorResponse,
  AppSettings,
  CashflowStore,
  Category,
  ExpenseItem,
  OverrideUpsertInput,
  YearMonth,
} from '../shared/types.js';

export const CLIENT_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `client-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-Client-Id': CLIENT_ID,
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => null)) as ApiErrorResponse | null;
    const detailText = errBody?.error.details?.length
      ? `\n${errBody.error.details.join('\n')}`
      : '';
    throw new Error((errBody?.error.message ?? `通信エラー (${res.status})`) + detailText);
  }
  return (await res.json()) as T;
}

export const api = {
  fetchStore: () => requestJson<CashflowStore>('/api/store'),

  updateSettings: (settings: AppSettings) =>
    requestJson<CashflowStore>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),

  createCategory: (payload: Omit<Category, 'id' | 'sortOrder'> & { sortOrder?: number }) =>
    requestJson<CashflowStore>('/api/categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateCategory: (id: string, payload: Omit<Category, 'id'>) =>
    requestJson<CashflowStore>(`/api/categories/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteCategory: (id: string) =>
    requestJson<CashflowStore>(`/api/categories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  createItem: (payload: Omit<ExpenseItem, 'id' | 'sortOrder'> & { sortOrder?: number }) =>
    requestJson<CashflowStore>('/api/items', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateItem: (id: string, payload: Omit<ExpenseItem, 'id'>) =>
    requestJson<CashflowStore>(`/api/items/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteItem: (id: string) =>
    requestJson<CashflowStore>(`/api/items/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  upsertActuals: (entries: ActualUpsertInput[]) =>
    requestJson<CashflowStore>('/api/actuals', {
      method: 'PUT',
      body: JSON.stringify(entries),
    }),

  upsertOverride: (payload: OverrideUpsertInput) =>
    requestJson<CashflowStore>('/api/overrides', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteOverride: (itemId: string, month: YearMonth) =>
    requestJson<CashflowStore>(
      `/api/overrides/${encodeURIComponent(itemId)}/${encodeURIComponent(month)}`,
      { method: 'DELETE' },
    ),

  importJson: (jsonText: string) =>
    requestJson<CashflowStore>('/api/import/json', {
      method: 'POST',
      body: jsonText,
    }),

  getExportJsonUrl: () => '/api/export/json',

  getExportCsvUrl: (startMonth: YearMonth, months: number) =>
    `/api/export/csv?startMonth=${encodeURIComponent(startMonth)}&months=${months}`,
};
