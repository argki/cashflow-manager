/**
 * 集計・年別比較・イベント一覧・特別費積立目安計算モジュール
 */
import type {
  AmountYen,
  CashflowStore,
  Category,
  EntityId,
  ExpenseEvent,
  ExpenseItem,
  FiscalYearMode,
  MonthlySummary,
  ReservePlanItem,
  ReservePlanSummary,
  YearMonth,
  YearlySummary,
} from '../types.js';
import {
  buildForecastIndex,
  calculateRuleForecastAmount,
  resolveBaseOrLatestAmount,
  resolveCellValue,
  type ForecastIndex,
} from './forecast.js';
import { addMonths, generateMonthRange, getFiscalYearBounds } from './yearMonth.js';

/** 指定した月リストの月別集計（合計・実績/予測内訳・カテゴリ別）を計算する */
export function calculateMonthlySummaries(
  store: CashflowStore,
  months: YearMonth[],
  categoryFilterId?: EntityId | null,
  precomputedIndex?: ForecastIndex,
): MonthlySummary[] {
  const index = precomputedIndex ?? buildForecastIndex(store);
  const targetItems = categoryFilterId
    ? store.items.filter((item) => item.categoryId === categoryFilterId)
    : store.items;

  return months.map((month) => {
    let totalAmount = 0;
    let actualAmount = 0;
    let forecastAmount = 0;
    let hasActual = false;
    const byCategory: Record<EntityId, AmountYen> = {};

    for (const item of targetItems) {
      const cell = resolveCellValue(item, month, index);
      if (cell.source === 'actual') {
        actualAmount += cell.amount;
        hasActual = true;
      } else if (cell.source === 'override' || cell.source === 'forecast') {
        forecastAmount += cell.amount;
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
    };
  });
}

/** 基準年（暦年または年度）から指定年数分の年別比較サマリーを計算する */
export function calculateYearlySummaries(
  store: CashflowStore,
  baseYear: number,
  yearCount: number,
  fiscalYearMode: FiscalYearMode,
  categoryFilterId?: EntityId | null,
  precomputedIndex?: ForecastIndex,
): YearlySummary[] {
  const index = precomputedIndex ?? buildForecastIndex(store);
  const summaries: YearlySummary[] = [];

  for (let offset = 0; offset < yearCount; offset += 1) {
    const year = baseYear + offset;
    const bounds = getFiscalYearBounds(year, fiscalYearMode);
    const monthly = calculateMonthlySummaries(store, bounds.months, categoryFilterId, index);

    let totalAmount = 0;
    let actualAmount = 0;
    let forecastAmount = 0;
    const byCategory: Record<EntityId, AmountYen> = {};

    for (const m of monthly) {
      totalAmount += m.totalAmount;
      actualAmount += m.actualAmount;
      forecastAmount += m.forecastAmount;
      for (const [catId, amt] of Object.entries(m.byCategory)) {
        byCategory[catId] = (byCategory[catId] ?? 0) + amt;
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

/** ルールの日本語周期説明を生成する */
function describeItemCycle(item: ExpenseItem): string {
  switch (item.rule.type) {
    case 'fixed_monthly':
      return '毎月固定';
    case 'seasonal_monthly':
      if (item.rule.parity === 'even') return '季節変動（偶数月）';
      if (item.rule.parity === 'odd') return '季節変動（奇数月）';
      return '季節変動（毎月）';
    case 'annual_scheduled':
      return `年${item.rule.months.length}回（${item.rule.months.join('・')}月）`;
    case 'multi_year_cycle': {
      const years = item.rule.intervalMonths / 12;
      return Number.isInteger(years) ? `${years}年ごと` : `${item.rule.intervalMonths}か月ごと`;
    }
  }
}

/** 基準月以降の次回発生予定月を探索する（最大120か月先まで） */
function findNextScheduledMonth(
  item: ExpenseItem,
  referenceMonth: YearMonth,
  index: ForecastIndex,
): YearMonth | null {
  const maxMonths =
    item.rule.type === 'multi_year_cycle' ? Math.max(item.rule.intervalMonths, 60) : 24;
  for (let i = 0; i < maxMonths; i += 1) {
    const m = addMonths(referenceMonth, i);
    if (item.endMonth && m > item.endMonth) return null;
    if (item.startMonth && m < item.startMonth) continue;

    if (item.rule.type === 'annual_scheduled') {
      const monthNum = Number(m.slice(5, 7));
      if (item.rule.months.includes(monthNum)) return m;
    } else if (item.rule.type === 'multi_year_cycle') {
      const anchorY = Number(item.rule.anchorMonth.slice(0, 4));
      const anchorM = Number(item.rule.anchorMonth.slice(5, 7));
      const curY = Number(m.slice(0, 4));
      const curM = Number(m.slice(5, 7));
      const diff = (curY - anchorY) * 12 + (curM - anchorM);
      if (diff % item.rule.intervalMonths === 0) return m;
    } else {
      const cell = resolveCellValue(item, m, index);
      if (cell.amount > 0) return m;
    }
  }
  return null;
}

/** 特別費の「毎月の積立目安額」を算出する */
export function calculateReservePlan(
  store: CashflowStore,
  referenceMonth: YearMonth,
  precomputedIndex?: ForecastIndex,
): ReservePlanSummary {
  const index = precomputedIndex ?? buildForecastIndex(store);
  const categoryMap = new Map<EntityId, Category>(store.categories.map((c) => [c.id, c]));
  const items: ReservePlanItem[] = [];

  for (const item of store.items) {
    if (item.archived || !item.includeInReserve) continue;
    if (item.endMonth && referenceMonth > item.endMonth) continue;

    const itemActuals = index.actualsByItem.get(item.id) ?? [];
    // 基準月を含めて最新の実績を参照できるよう +1 か月を上限に検索
    const nextMonthBoundary = addMonths(referenceMonth, 1);
    const unitAmount = resolveBaseOrLatestAmount(item, itemActuals, nextMonthBoundary);

    let monthlyReserve = 0;
    let annualEquivalent = 0;

    switch (item.rule.type) {
      case 'annual_scheduled': {
        annualEquivalent = unitAmount * item.rule.months.length;
        monthlyReserve = Math.ceil(annualEquivalent / 12);
        break;
      }
      case 'multi_year_cycle': {
        monthlyReserve = Math.ceil(unitAmount / item.rule.intervalMonths);
        annualEquivalent = Math.ceil((unitAmount * 12) / item.rule.intervalMonths);
        break;
      }
      case 'fixed_monthly': {
        monthlyReserve = unitAmount;
        annualEquivalent = unitAmount * 12;
        break;
      }
      case 'seasonal_monthly': {
        const next12 = generateMonthRange(referenceMonth, 12);
        const sum12 = next12.reduce(
          (acc, m) => acc + calculateRuleForecastAmount(item, m, itemActuals),
          0,
        );
        annualEquivalent = sum12;
        monthlyReserve = Math.ceil(sum12 / 12);
        break;
      }
    }

    const category = categoryMap.get(item.categoryId);
    items.push({
      itemId: item.id,
      itemName: item.name,
      categoryId: item.categoryId,
      categoryName: category?.name ?? '未分類',
      categoryColor: category?.color ?? '#64748b',
      unitAmount,
      monthlyReserve,
      annualEquivalent,
      nextScheduledMonth: findNextScheduledMonth(item, referenceMonth, index),
      cycleDescription: describeItemCycle(item),
    });
  }

  items.sort((a, b) => b.monthlyReserve - a.monthlyReserve);

  return {
    totalMonthlyReserve: items.reduce((acc, i) => acc + i.monthlyReserve, 0),
    totalAnnualEquivalent: items.reduce((acc, i) => acc + i.annualEquivalent, 0),
    items,
  };
}
