/**
 * スキーママイグレーション・正規化モジュール
 * 将来スキーマバージョンが上がった際も既存ユーザーのデータを非破壊で移行する。
 */
import { CURRENT_SCHEMA_VERSION } from './presets.js';
import type { CashflowStore, ExpenseItem } from './types.js';

/** 項目ルールの配列整列など軽微な正規化を行う */
function normalizeItem(item: ExpenseItem): ExpenseItem {
  // 廃止された旧プロパティがローカルJSONに残っていても取り除く
  const rest = { ...item } as ExpenseItem & { includeInReserve?: unknown };
  delete rest.includeInReserve;

  if (rest.rule.type === 'annual_scheduled') {
    const sortedUnique = Array.from(new Set(rest.rule.months)).sort((a, b) => a - b);
    return {
      ...rest,
      rule: { type: 'annual_scheduled', months: sortedUnique },
      memo: rest.memo ?? '',
    };
  }
  return {
    ...rest,
    memo: rest.memo ?? '',
  };
}

/** 読み込んだストアデータを最新スキーマバージョンへ移行・正規化する */
export function migrateStore(raw: CashflowStore): CashflowStore {
  // 現時点は schemaVersion = 1 が最新。今後のバージョン追加時はここで段階変換する。
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    updatedAt: raw.updatedAt || new Date().toISOString(),
    settings: {
      fiscalYearMode: raw.settings?.fiscalYearMode === 'calendar' ? 'calendar' : 'fiscal_april',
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
