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
      // 毎月固定費は常に基準金額（baseAmount）を使用する。
      // 特定月だけ実績を変更しても翌月以降へ連動させないため、直近実績は参照しない。
      return item.baseAmount;

    case 'seasonal_monthly': {
      if (!matchesSeasonalParity(monthNum, rule.parity)) {
        return 0;
      }
      // 対象月より前の実績のみを参照対象とする
      const prior = itemActuals.filter((a) => a.month < targetMonth);
      const lookback = rule.lookbackYears ?? null;

      // 使用量ベース予測（基本料金 + 過去同月の平均使用量 × 従量単価）
      if (rule.pricingMode === 'usage_x_rate') {
        const priorWithUsage = prior.filter(
          (a): a is MonthlyActual & { usage: number } =>
            typeof a.usage === 'number' && Number.isFinite(a.usage) && a.usage >= 0,
        );
        if (priorWithUsage.length > 0) {
          const sameMonthUsageAll = priorWithUsage.filter(
            (a) => parseYearMonth(a.month).month === monthNum,
          );
          const sameMonthUsage =
            lookback !== null ? sameMonthUsageAll.slice(-lookback) : sameMonthUsageAll;

          let avgUsage: number;
          if (sameMonthUsage.length > 0) {
            avgUsage = sameMonthUsage.reduce((acc, r) => acc + r.usage, 0) / sameMonthUsage.length;
          } else {
            const eligibleUsageAll = priorWithUsage.filter((a) =>
              matchesSeasonalParity(parseYearMonth(a.month).month, rule.parity),
            );
            const eligibleUsage =
              lookback !== null ? eligibleUsageAll.slice(-(lookback * 12)) : eligibleUsageAll;
            const sourceList = eligibleUsage.length > 0 ? eligibleUsage : priorWithUsage;
            avgUsage = sourceList.reduce((acc, r) => acc + r.usage, 0) / sourceList.length;
          }

          const basicFee = rule.basicFee ?? 0;
          let effectiveUnitPrice = rule.unitPrice ?? 0;

          // 単価が未指定（0）の場合は直近最大12件の実績から実効従量単価を自動推定する
          if (effectiveUnitPrice <= 0) {
            const recentForRate = priorWithUsage.filter((a) => a.usage > 0).slice(-12);
            const totalUsage = recentForRate.reduce((acc, r) => acc + r.usage, 0);
            const totalAmount = recentForRate.reduce((acc, r) => acc + r.amount, 0);
            if (totalUsage > 0) {
              effectiveUnitPrice = Math.max(
                0,
                (totalAmount - basicFee * recentForRate.length) / totalUsage,
              );
            }
          }

          return Math.max(0, Math.round(basicFee + avgUsage * effectiveUnitPrice));
        }
      }

      // 金額平均ベース予測（従来互換および使用量未入力時のフォールバック）
      // 1. 同じ月番号（1〜12）の過去実績平均（1年分のみなら自動的に前年同月）
      const sameMonthRecordsAll = prior.filter((a) => parseYearMonth(a.month).month === monthNum);
      const sameMonthRecords =
        lookback !== null ? sameMonthRecordsAll.slice(-lookback) : sameMonthRecordsAll;
      if (sameMonthRecords.length > 0) {
        const sum = sameMonthRecords.reduce((acc, r) => acc + r.amount, 0);
        return Math.round(sum / sameMonthRecords.length);
      }
      // 2. 同月実績がない場合は、対象隔月パターンに合致する過去実績の平均
      const eligiblePriorAll = prior.filter((a) =>
        matchesSeasonalParity(parseYearMonth(a.month).month, rule.parity),
      );
      const eligiblePrior =
        lookback !== null ? eligiblePriorAll.slice(-(lookback * 12)) : eligiblePriorAll;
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
 * ※ currentMonth が指定されている場合、当月以前の毎月固定費（fixed_monthly）は設定額で確定した実績（actual）として扱う。
 */
export function resolveCellValue(
  item: ExpenseItem,
  month: YearMonth,
  index: ForecastIndex,
  currentMonth?: YearMonth,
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

  // 4. ルール別自動予測（当月以前の毎月固定費は確定実績として扱う）
  const itemActuals = index.actualsByItem.get(item.id) ?? [];
  const amount = calculateRuleForecastAmount(item, month, itemActuals);
  const isImplicitFixedActual =
    item.rule.type === 'fixed_monthly' &&
    currentMonth !== undefined &&
    month <= currentMonth &&
    amount > 0;
  return {
    itemId: item.id,
    categoryId: item.categoryId,
    month,
    amount,
    source: isImplicitFixedActual ? 'actual' : 'forecast',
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
