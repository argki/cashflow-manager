/**
 * スキーママイグレーション・正規化モジュール
 * 将来スキーマバージョンが上がった際も既存ユーザーのデータを非破壊で移行する。
 */
import { CURRENT_SCHEMA_VERSION } from './presets.js';
import type { CashflowStore, ExpenseItem } from './types.js';

/** 項目ルールの配列整列など軽微な正規化を行う */
function normalizeItem(item: ExpenseItem): ExpenseItem {
  if (item.rule.type === 'annual_scheduled') {
    const sortedUnique = Array.from(new Set(item.rule.months)).sort((a, b) => a - b);
    return {
      ...item,
      rule: { type: 'annual_scheduled', months: sortedUnique },
      memo: item.memo ?? '',
    };
  }
  return {
    ...item,
    memo: item.memo ?? '',
  };
}

/** 読み込んだストアデータを最新スキーマバージョンへ移行・正規化する */
export function migrateStore(raw: CashflowStore): CashflowStore {
  // 現時点は schemaVersion = 1 が最新。今後のバージョン追加時はここで段階変換する。
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    updatedAt: raw.updatedAt || new Date().toISOString(),
    settings: {
      fiscalYearMode: raw.settings?.fiscalYearMode === 'fiscal_april' ? 'fiscal_april' : 'calendar',
      defaultForecastYears: [1, 2, 3, 4, 5].includes(raw.settings?.defaultForecastYears)
        ? raw.settings.defaultForecastYears
        : 3,
    },
    categories: raw.categories.map((c) => ({
      ...c,
      archived: Boolean(c.archived),
    })),
    items: raw.items.map(normalizeItem),
    actuals: [...raw.actuals],
    overrides: [...raw.overrides],
  };
}
