/**
 * 将来支出予測計算エンジン（純粋関数）
 * 優先順位: 実績 > 手動上書き > ルール別自動予測
 */
import type {
  AmountYen,
  CashflowStore,
  EntityId,
  ExpenseItem,
  ForecastOverride,
  MonthlyActual,
  ResolvedCellValue,
  SeasonalParity,
  YearMonth,
} from '../types.js';
import { diffMonths, parseYearMonth } from './yearMonth.js';

/** 検索高速化用の事前構築インデックス */
export interface ForecastIndex {
  actualMap: Map<string, MonthlyActual>;
  overrideMap: Map<string, ForecastOverride>;
  /** 項目ごとの実績を month 昇順に並べた配列 */
  actualsByItem: Map<EntityId, MonthlyActual[]>;
}

/** 項目IDと年月からマップキーを生成する */
export function makeCellKey(itemId: EntityId, month: YearMonth): string {
  return `${itemId}::${month}`;
}

/** ストアから予測計算用インデックスを構築する */
export function buildForecastIndex(store: CashflowStore): ForecastIndex {
  const actualMap = new Map<string, MonthlyActual>();
  const actualsByItem = new Map<EntityId, MonthlyActual[]>();

  for (const actual of store.actuals) {
    actualMap.set(makeCellKey(actual.itemId, actual.month), actual);
    const list = actualsByItem.get(actual.itemId);
    if (list) {
      list.push(actual);
    } else {
      actualsByItem.set(actual.itemId, [actual]);
    }
  }

  for (const list of actualsByItem.values()) {
    list.sort((a, b) => a.month.localeCompare(b.month));
  }

  const overrideMap = new Map<string, ForecastOverride>();
  for (const ov of store.overrides) {
    overrideMap.set(makeCellKey(ov.itemId, ov.month), ov);
  }

  return { actualMap, overrideMap, actualsByItem };
}

/** 隔月設定に対して指定月番号（1〜12）が請求対象かを判定する */
export function matchesSeasonalParity(monthNumber: number, parity: SeasonalParity): boolean {
  if (parity === 'even') return monthNumber % 2 === 0;
  if (parity === 'odd') return monthNumber % 2 === 1;
  return true;
}

/** 対象月より前の直近実績額を取得する（存在しない場合は null） */
export function findLatestPriorActualAmount(
  itemActuals: MonthlyActual[],
  targetMonth: YearMonth,
): AmountYen | null {
  for (let i = itemActuals.length - 1; i >= 0; i -= 1) {
    const record = itemActuals[i];
    if (record && record.month < targetMonth) {
      return record.amount;
    }
  }
  return null;
}

/** 年次・数年周期・毎月固定の単価（1回あたり見積額）を決定する */
export function resolveBaseOrLatestAmount(
  item: ExpenseItem,
  itemActuals: MonthlyActual[],
  referenceMonth: YearMonth,
): AmountYen {
  if (item.amountSourceMode === 'latest_actual_or_base') {
    const latest = findLatestPriorActualAmount(itemActuals, referenceMonth);
    if (latest !== null) {
      return latest;
    }
  }
  return item.baseAmount;
}

/** 項目と対象月に対してルール別の自動予測金額を計算する */
export function calculateRuleForecastAmount(
  item: ExpenseItem,
  targetMonth: YearMonth,
  itemActuals: MonthlyActual[],
): AmountYen {
  const { month: monthNum } = parseYearMonth(targetMonth);
  const { rule } = item;

  switch (rule.type) {
    case 'fixed_monthly':
      return resolveBaseOrLatestAmount(item, itemActuals, targetMonth);

    case 'seasonal_monthly': {
      if (!matchesSeasonalParity(monthNum, rule.parity)) {
        return 0;
      }
      // 対象月より前の実績のみを参照対象とする
      const prior = itemActuals.filter((a) => a.month < targetMonth);
      // 1. 同じ月番号（1〜12）の過去実績平均（1年分のみなら自動的に前年同月）
      const sameMonthRecords = prior.filter((a) => parseYearMonth(a.month).month === monthNum);
      if (sameMonthRecords.length > 0) {
        const sum = sameMonthRecords.reduce((acc, r) => acc + r.amount, 0);
        return Math.round(sum / sameMonthRecords.length);
      }
      // 2. 同月実績がない場合は、対象隔月パターンに合致する過去実績の平均
      const eligiblePrior = prior.filter((a) =>
        matchesSeasonalParity(parseYearMonth(a.month).month, rule.parity),
      );
      if (eligiblePrior.length > 0) {
        const sum = eligiblePrior.reduce((acc, r) => acc + r.amount, 0);
        return Math.round(sum / eligiblePrior.length);
      }
      // 3. 過去実績が一切ない場合は基準金額
      return item.baseAmount;
    }

    case 'annual_scheduled': {
      if (!rule.months.includes(monthNum)) {
        return 0;
      }
      return resolveBaseOrLatestAmount(item, itemActuals, targetMonth);
    }

    case 'multi_year_cycle': {
      const diff = diffMonths(targetMonth, rule.anchorMonth);
      if (diff % rule.intervalMonths !== 0) {
        return 0;
      }
      return resolveBaseOrLatestAmount(item, itemActuals, targetMonth);
    }
  }
}

/**
 * 1項目×1か月の最終的な金額・由来を解決する
 * 優先順位: 1. 実績値 > 2. アーカイブ/期間外なら0 > 3. 手動上書き > 4. ルール自動予測
 */
export function resolveCellValue(
  item: ExpenseItem,
  month: YearMonth,
  index: ForecastIndex,
): ResolvedCellValue {
  const key = makeCellKey(item.id, month);

  // 1. 実績値が存在すれば常に実績として採用（アーカイブ済み項目の過去履歴も保持）
  const actual = index.actualMap.get(key);
  if (actual) {
    return {
      itemId: item.id,
      categoryId: item.categoryId,
      month,
      amount: actual.amount,
      source: 'actual',
      memo: actual.memo,
    };
  }

  // 2. アーカイブ済みまたは有効期間外は 0
  if (item.archived) {
    return { itemId: item.id, categoryId: item.categoryId, month, amount: 0, source: 'none' };
  }
  if (item.startMonth && month < item.startMonth) {
    return { itemId: item.id, categoryId: item.categoryId, month, amount: 0, source: 'none' };
  }
  if (item.endMonth && month > item.endMonth) {
    return { itemId: item.id, categoryId: item.categoryId, month, amount: 0, source: 'none' };
  }

  // 3. 手動上書きが存在すれば採用
  const override = index.overrideMap.get(key);
  if (override) {
    return {
      itemId: item.id,
      categoryId: item.categoryId,
      month,
      amount: override.amount,
      source: 'override',
      memo: override.memo,
    };
  }

  // 4. ルール別自動予測
  const itemActuals = index.actualsByItem.get(item.id) ?? [];
  const amount = calculateRuleForecastAmount(item, month, itemActuals);
  return {
    itemId: item.id,
    categoryId: item.categoryId,
    month,
    amount,
    source: 'forecast',
  };
}

/** 複数月×全項目の解決済みセル一覧を生成する */
export function resolveMatrix(
  store: CashflowStore,
  months: YearMonth[],
  precomputedIndex?: ForecastIndex,
): ResolvedCellValue[] {
  const index = precomputedIndex ?? buildForecastIndex(store);
  const cells: ResolvedCellValue[] = [];

  for (const month of months) {
    for (const item of store.items) {
      cells.push(resolveCellValue(item, month, index));
    }
  }
  return cells;
}
