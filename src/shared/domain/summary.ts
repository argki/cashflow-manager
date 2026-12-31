/**
 * 集計・年別比較・イベント一覧計算モジュール
 */
import type {
  AmountYen,
  CashflowStore,
  Category,
  EntityId,
  ExpenseEvent,
  FiscalYearMode,
  MonthlySummary,
  YearMonth,
  YearlySummary,
} from '../types.js';
import { buildForecastIndex, resolveCellValue, type ForecastIndex } from './forecast.js';
import { getFiscalYearBounds } from './yearMonth.js';

/** カテゴリフィルタ（単一ID / 複数IDセット / 未指定）に合致するかを判定する */
function matchesCategoryFilter(
  categoryId: EntityId,
  filter?: EntityId | ReadonlySet<EntityId> | null,
): boolean {
  if (filter === null || filter === undefined) return true;
  if (typeof filter === 'string') return categoryId === filter;
  return filter.has(categoryId);
}

/** 指定した月リストの月別集計（合計・実績/予測内訳・カテゴリ別）を計算する */
export function calculateMonthlySummaries(
  store: CashflowStore,
  months: YearMonth[],
  categoryFilter?: EntityId | ReadonlySet<EntityId> | null,
  precomputedIndex?: ForecastIndex,
  currentMonth?: YearMonth,
): MonthlySummary[] {
  const index = precomputedIndex ?? buildForecastIndex(store);
  const targetItems = store.items.filter((item) =>
    matchesCategoryFilter(item.categoryId, categoryFilter),
  );

  return months.map((month) => {
    let totalAmount = 0;
    let actualAmount = 0;
    let forecastAmount = 0;
    let hasActual = false;
    const byCategory: Record<EntityId, AmountYen> = {};
    const actualByCategory: Record<EntityId, AmountYen> = {};
    const forecastByCategory: Record<EntityId, AmountYen> = {};

    for (const item of targetItems) {
      const cell = resolveCellValue(item, month, index, currentMonth);
      if (cell.source === 'actual') {
        actualAmount += cell.amount;
        actualByCategory[item.categoryId] = (actualByCategory[item.categoryId] ?? 0) + cell.amount;
        hasActual = true;
      } else if (cell.source === 'override' || cell.source === 'forecast') {
        forecastAmount += cell.amount;
        forecastByCategory[item.categoryId] =
          (forecastByCategory[item.categoryId] ?? 0) + cell.amount;
      }
      totalAmount += cell.amount;
      byCategory[item.categoryId] = (byCategory[item.categoryId] ?? 0) + cell.amount;
    }

    return {
      month,
      totalAmount,
      actualAmount,
      forecastAmount,
      hasActual,
      byCategory,
      actualByCategory,
      forecastByCategory,
    };
  });
}

/** 基準年（暦年または年度）から指定年数分の年別比較サマリーを計算する */
export function calculateYearlySummaries(
  store: CashflowStore,
  baseYear: number,
  yearCount: number,
  fiscalYearMode: FiscalYearMode,
  categoryFilter?: EntityId | ReadonlySet<EntityId> | null,
  precomputedIndex?: ForecastIndex,
  currentMonth?: YearMonth,
): YearlySummary[] {
  const index = precomputedIndex ?? buildForecastIndex(store);
  const summaries: YearlySummary[] = [];

  for (let offset = 0; offset < yearCount; offset += 1) {
    const year = baseYear + offset;
    const bounds = getFiscalYearBounds(year, fiscalYearMode);
    const monthly = calculateMonthlySummaries(
      store,
      bounds.months,
      categoryFilter,
      index,
      currentMonth,
    );

    let totalAmount = 0;
    let actualAmount = 0;
    let forecastAmount = 0;
    const byCategory: Record<EntityId, AmountYen> = {};
    const actualByCategory: Record<EntityId, AmountYen> = {};
    const forecastByCategory: Record<EntityId, AmountYen> = {};

    for (const m of monthly) {
      totalAmount += m.totalAmount;
      actualAmount += m.actualAmount;
      forecastAmount += m.forecastAmount;
      for (const [catId, amt] of Object.entries(m.byCategory)) {
        byCategory[catId] = (byCategory[catId] ?? 0) + amt;
      }
      for (const [catId, amt] of Object.entries(m.actualByCategory)) {
        actualByCategory[catId] = (actualByCategory[catId] ?? 0) + amt;
      }
      for (const [catId, amt] of Object.entries(m.forecastByCategory)) {
        forecastByCategory[catId] = (forecastByCategory[catId] ?? 0) + amt;
      }
    }

    const prev = summaries[summaries.length - 1];
    const diffFromPreviousYear = prev ? totalAmount - prev.totalAmount : null;
    const diffRatePercent =
      prev && prev.totalAmount > 0
        ? Math.round(((totalAmount - prev.totalAmount) / prev.totalAmount) * 1000) / 10
        : null;

    summaries.push({
      year,
      label: bounds.label,
      startMonth: bounds.startMonth,
      endMonth: bounds.endMonth,
      totalAmount,
      actualAmount,
      forecastAmount,
      byCategory,
      actualByCategory,
      forecastByCategory,
      diffFromPreviousYear,
      diffRatePercent,
    });
  }

  return summaries;
}

/** 指定期間の年間イベント（年次・数年周期の特別費、および手動上書きされた出費）を抽出する */
export function extractExpenseEvents(
  store: CashflowStore,
  months: YearMonth[],
  categoryFilterId?: EntityId | null,
  precomputedIndex?: ForecastIndex,
): ExpenseEvent[] {
  const index = precomputedIndex ?? buildForecastIndex(store);
  const categoryMap = new Map<EntityId, Category>(store.categories.map((c) => [c.id, c]));
  const events: ExpenseEvent[] = [];

  for (const month of months) {
    for (const item of store.items) {
      if (categoryFilterId && item.categoryId !== categoryFilterId) {
        continue;
      }
      const cell = resolveCellValue(item, month, index);
      if (cell.source === 'none') continue;

      const isSpecialRule =
        item.rule.type === 'annual_scheduled' || item.rule.type === 'multi_year_cycle';
      const isPositiveOverride = cell.source === 'override' && cell.amount > 0;

      // 特別費ルール（発生月）または手動上書きで金額が設定された月をイベントとして抽出
      if (!isSpecialRule && !isPositiveOverride) {
        continue;
      }
      // 特別費ルールで非発生月（自動予測0円かつ実績・上書きなし）は除外
      if (cell.source === 'forecast' && cell.amount === 0) {
        // 基準金額が0円の雛形項目でも、発生月自体はカレンダー上で気づけるよう判定する
        if (item.rule.type === 'annual_scheduled') {
          const monthNum = Number(month.slice(5, 7));
          if (!item.rule.months.includes(monthNum)) continue;
        } else if (item.rule.type === 'multi_year_cycle') {
          const itemYear = Number(item.rule.anchorMonth.slice(0, 4));
          const itemMonth = Number(item.rule.anchorMonth.slice(5, 7));
          const curYear = Number(month.slice(0, 4));
          const curMonth = Number(month.slice(5, 7));
          const diff = (curYear - itemYear) * 12 + (curMonth - itemMonth);
          if (diff % item.rule.intervalMonths !== 0) continue;
        }
      }

      const category = categoryMap.get(item.categoryId);
      events.push({
        month,
        itemId: item.id,
        itemName: item.name,
        categoryId: item.categoryId,
        categoryName: category?.name ?? '未分類',
        categoryColor: category?.color ?? '#64748b',
        amount: cell.amount,
        source: cell.source,
        memo: cell.memo ?? item.memo,
        ruleType: item.rule.type,
      });
    }
  }

  return events.sort((a, b) => {
    const monthCmp = a.month.localeCompare(b.month);
    if (monthCmp !== 0) return monthCmp;
    return b.amount - a.amount;
  });
}
