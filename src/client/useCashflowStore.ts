/**
 * ストア状態管理＋SSE 自動同期カスタムフック
 */
import { useCallback, useEffect, useState } from 'react';
import type {
  ActualUpsertInput,
  AppSettings,
  CashflowStore,
  Category,
  ExpenseItem,
  OverrideUpsertInput,
  YearMonth,
} from '../shared/types.js';
import { api, CLIENT_ID } from './api.js';

export interface ToastMessage {
  id: number;
  kind: 'success' | 'error';
  text: string;
}

export function useCashflowStore() {
  const [store, setStore] = useState<CashflowStore | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback((kind: 'success' | 'error', text: string) => {
    setToast({ id: Date.now(), kind, text });
  }, []);

  // トースト自動消去
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const reload = useCallback(async () => {
    try {
      const next = await api.fetchStore();
      setStore(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'データの読み込みに失敗しました。');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .fetchStore()
      .then((next) => {
        if (!active) return;
        setStore(next);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'データの読み込みに失敗しました。');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // 他タブでの変更を SSE で受信して自動リロードする
  useEffect(() => {
    const es = new EventSource('/api/events');
    const onUpdated = (event: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(event.data) as { sourceClientId?: string };
        if (parsed.sourceClientId !== CLIENT_ID) {
          void reload();
        }
      } catch {
        // 想定外ペイロードは無視
      }
    };
    es.addEventListener('store-updated', onUpdated as EventListener);
    return () => {
      es.removeEventListener('store-updated', onUpdated as EventListener);
      es.close();
    };
  }, [reload]);

  /** 更新系 API 呼び出し共通ラッパー */
  const mutate = useCallback(
    async (action: () => Promise<CashflowStore>, successMessage?: string) => {
      setSaving(true);
      try {
        const updated = await action();
        setStore(updated);
        if (successMessage) {
          showToast('success', successMessage);
        }
        return updated;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '保存に失敗しました。';
        showToast('error', msg);
        throw err;
      } finally {
        setSaving(false);
      }
    },
    [showToast],
  );

  return {
    store,
    loading,
    error,
    saving,
    toast,
    dismissToast: () => setToast(null),
    reload,
    updateSettings: (settings: AppSettings) =>
      mutate(() => api.updateSettings(settings), '表示設定を保存しました'),
    createCategory: (payload: Omit<Category, 'id' | 'sortOrder'>) =>
      mutate(() => api.createCategory(payload), 'カテゴリを追加しました'),
    updateCategory: (id: string, payload: Omit<Category, 'id'>) =>
      mutate(() => api.updateCategory(id, payload), 'カテゴリを更新しました'),
    deleteCategory: (id: string) => mutate(() => api.deleteCategory(id), 'カテゴリを削除しました'),
    createItem: (payload: Omit<ExpenseItem, 'id' | 'sortOrder'>) =>
      mutate(() => api.createItem(payload), '支出項目を追加しました'),
    updateItem: (id: string, payload: Omit<ExpenseItem, 'id'>) =>
      mutate(() => api.updateItem(id, payload), '支出項目を更新しました'),
    deleteItem: (id: string) => mutate(() => api.deleteItem(id), '支出項目を削除しました'),
    upsertActuals: (entries: ActualUpsertInput[], silent = false) =>
      mutate(() => api.upsertActuals(entries), silent ? undefined : '実績を保存しました'),
    upsertOverride: (payload: OverrideUpsertInput) =>
      mutate(() => api.upsertOverride(payload), '予測金額を上書きしました'),
    deleteOverride: (itemId: string, month: YearMonth) =>
      mutate(() => api.deleteOverride(itemId, month), '手動上書きを解除しました'),
    importJson: (jsonText: string) =>
      mutate(() => api.importJson(jsonText), 'バックアップから復元しました'),
  };
}
