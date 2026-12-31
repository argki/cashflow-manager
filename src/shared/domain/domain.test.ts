/**
 * ドメインロジック単体テスト（Vitest）
 * すべてダミーデータ・汎用カテゴリ名のみを使用する。
 */
import { describe, expect, it } from 'vitest';
import { createDefaultStore } from '../presets.js';
import type { CashflowStore, ExpenseItem } from '../types.js';
import { generateForecastCsv } from './csv.js';
import { buildForecastIndex, resolveCellValue } from './forecast.js';
import {
  calculateMonthlySummaries,
  calculateYearlySummaries,
  extractExpenseEvents,
} from './summary.js';
import { validateStore } from './validation.js';
import {
  addMonths,
  diffMonths,
  generateMonthRange,
  getFiscalYearBounds,
  getFiscalYearForMonth,
} from './yearMonth.js';

function createTestStore(items: ExpenseItem[], partial?: Partial<CashflowStore>): CashflowStore {
  const base = createDefaultStore(new Date('2026-01-15T00:00:00Z'));
  return {
    ...base,
    items,
    actuals: partial?.actuals ?? [],
    overrides: partial?.overrides ?? [],
    settings: partial?.settings ?? base.settings,
  };
}

describe('yearMonth utilities', () => {
  it('handles year boundaries in addMonths and diffMonths', () => {
    expect(addMonths('2026-11', 3)).toBe('2027-02');
    expect(addMonths('2026-02', -3)).toBe('2025-11');
    expect(diffMonths('2028-04', '2026-04')).toBe(24);
    expect(diffMonths('2025-12', '2026-01')).toBe(-1);
  });

  it('computes calendar and April fiscal year bounds accurately', () => {
    expect(getFiscalYearForMonth('2026-03', 'fiscal_april')).toBe(2025);
    expect(getFiscalYearForMonth('2026-04', 'fiscal_april')).toBe(2026);
    expect(getFiscalYearForMonth('2026-03', 'calendar')).toBe(2026);

    const fy = getFiscalYearBounds(2026, 'fiscal_april');
    expect(fy.startMonth).toBe('2026-04');
    expect(fy.endMonth).toBe('2027-03');
    expect(fy.label).toBe('2026年度');
    expect(fy.months).toHaveLength(12);
  });
});

describe('forecast engine', () => {
  it('respects startMonth and endMonth for fixed_monthly loan item', () => {
    const loan: ExpenseItem = {
      id: 'item-loan',
      categoryId: 'cat-loan',
      name: '自動車ローン',
      rule: { type: 'fixed_monthly' },
      baseAmount: 30000,
      amountSourceMode: 'always_base',
      startMonth: '2026-02',
      endMonth: '2026-04',
      memo: '',
      sortOrder: 1,
      archived: false,
    };
    const store = createTestStore([loan]);
    const idx = buildForecastIndex(store);

    expect(resolveCellValue(loan, '2026-01', idx)).toMatchObject({ amount: 0, source: 'none' });
    expect(resolveCellValue(loan, '2026-02', idx)).toMatchObject({
      amount: 30000,
      source: 'forecast',
    });
    expect(resolveCellValue(loan, '2026-04', idx)).toMatchObject({
      amount: 30000,
      source: 'forecast',
    });
    expect(resolveCellValue(loan, '2026-05', idx)).toMatchObject({ amount: 0, source: 'none' });
  });

  it('keeps subsequent fixed_monthly months at baseAmount when one month actual differs and marks past months as actual', () => {
    const mobile: ExpenseItem = {
      id: 'item-mobile',
      categoryId: 'cat-telecom',
      name: '携帯電話',
      rule: { type: 'fixed_monthly' },
      baseAmount: 3000,
      amountSourceMode: 'latest_actual_or_base',
      startMonth: null,
      endMonth: null,
      memo: '',
      sortOrder: 1,
      archived: false,
    };
    const store = createTestStore([mobile], {
      // 2026-10 だけ 4500 円に変更
      actuals: [{ itemId: 'item-mobile', month: '2026-10', amount: 4500 }],
    });
    const idx = buildForecastIndex(store);

    // 変更月は 4500 円の実績
    expect(resolveCellValue(mobile, '2026-10', idx, '2026-12')).toMatchObject({
      amount: 4500,
      source: 'actual',
    });
    // 翌月（当月以前）は連動せず baseAmount 3000 円のまま実績扱い
    expect(resolveCellValue(mobile, '2026-11', idx, '2026-12')).toMatchObject({
      amount: 3000,
      source: 'actual',
    });
    // 将来月は baseAmount 3000 円の予測扱い
    expect(resolveCellValue(mobile, '2027-01', idx, '2026-12')).toMatchObject({
      amount: 3000,
      source: 'forecast',
    });
  });

  it('uses multi-year same-month average, fallback average, and even parity for seasonal_monthly', () => {
    const electricity: ExpenseItem = {
      id: 'item-elec',
      categoryId: 'cat-utilities',
      name: '電気代',
      rule: { type: 'seasonal_monthly', parity: 'all' },
      baseAmount: 10000,
      amountSourceMode: 'latest_actual_or_base',
      startMonth: null,
      endMonth: null,
      memo: '',
      sortOrder: 1,
      archived: false,
    };
    const water: ExpenseItem = {
      id: 'item-water',
      categoryId: 'cat-utilities',
      name: '水道代',
      rule: { type: 'seasonal_monthly', parity: 'even' },
      baseAmount: 8000,
      amountSourceMode: 'latest_actual_or_base',
      startMonth: null,
      endMonth: null,
      memo: '',
      sortOrder: 2,
      archived: false,
    };

    const store = createTestStore([electricity, water], {
      actuals: [
        { itemId: 'item-elec', month: '2024-08', amount: 18000 },
        { itemId: 'item-elec', month: '2025-08', amount: 22000 },
        { itemId: 'item-elec', month: '2025-09', amount: 14000 },
      ],
    });
    const idx = buildForecastIndex(store);

    // 過去2年の8月平均 (18000 + 22000) / 2 = 20000
    expect(resolveCellValue(electricity, '2026-08', idx)).toMatchObject({
      amount: 20000,
      source: 'forecast',
    });
    // 1年分のみの9月は前年同月 14000
    expect(resolveCellValue(electricity, '2026-09', idx)).toMatchObject({
      amount: 14000,
      source: 'forecast',
    });
    // 同月実績がない10月は全過去実績の平均 (18000+22000+14000)/3 = 18000
    expect(resolveCellValue(electricity, '2026-10', idx)).toMatchObject({
      amount: 18000,
      source: 'forecast',
    });
    // 偶数月請求の水道代は奇数月0、偶数月は実績なしのため基準金額8000
    expect(resolveCellValue(water, '2026-05', idx)).toMatchObject({
      amount: 0,
      source: 'forecast',
    });
    expect(resolveCellValue(water, '2026-06', idx)).toMatchObject({
      amount: 8000,
      source: 'forecast',
    });
  });

  it('calculates usage_x_rate seasonal forecast with basicFee, unitPrice, and lookbackYears', () => {
    const electricity: ExpenseItem = {
      id: 'item-elec-usage',
      categoryId: 'cat-utilities',
      name: '電気代',
      rule: {
        type: 'seasonal_monthly',
        parity: 'all',
        pricingMode: 'usage_x_rate',
        unit: 'kWh',
        basicFee: 2000,
        unitPrice: 40,
        lookbackYears: 2,
      },
      baseAmount: 10000,
      amountSourceMode: 'latest_actual_or_base',
      startMonth: null,
      endMonth: null,
      memo: '',
      sortOrder: 1,
      archived: false,
    };

    const store = createTestStore([electricity], {
      actuals: [
        // 古い年の8月（lookbackYears=2 により除外されるべき）
        { itemId: 'item-elec-usage', month: '2023-08', amount: 8000, usage: 100 },
        // 直近2年の8月（平均使用量 = (400 + 500) / 2 = 450 kWh）
        { itemId: 'item-elec-usage', month: '2024-08', amount: 14000, usage: 400 },
        { itemId: 'item-elec-usage', month: '2025-08', amount: 18000, usage: 500 },
      ],
    });
    const idx = buildForecastIndex(store);

    // 予測 = 基本料 2000 + 平均使用量 450 * 単価 40 = 20000
    expect(resolveCellValue(electricity, '2026-08', idx)).toMatchObject({
      amount: 20000,
      source: 'forecast',
    });
  });

  it('calculates annual_scheduled and multi_year_cycle with priority actual > override > forecast', () => {
    const inspection: ExpenseItem = {
      id: 'item-insp',
      categoryId: 'cat-vehicle',
      name: '車検',
      rule: { type: 'multi_year_cycle', anchorMonth: '2026-04', intervalMonths: 24 },
      baseAmount: 100000,
      amountSourceMode: 'latest_actual_or_base',
      startMonth: null,
      endMonth: null,
      memo: '',
      sortOrder: 1,
      archived: false,
    };
    const store = createTestStore([inspection], {
      actuals: [{ itemId: 'item-insp', month: '2026-04', amount: 115000 }],
      overrides: [{ itemId: 'item-insp', month: '2028-04', amount: 130000, memo: '部品交換込み' }],
    });
    const idx = buildForecastIndex(store);

    // 実績優先
    expect(resolveCellValue(inspection, '2026-04', idx)).toMatchObject({
      amount: 115000,
      source: 'actual',
    });
    // 非該当月
    expect(resolveCellValue(inspection, '2027-04', idx)).toMatchObject({
      amount: 0,
      source: 'forecast',
    });
    // 手動上書き優先
    expect(resolveCellValue(inspection, '2028-04', idx)).toMatchObject({
      amount: 130000,
      source: 'override',
    });
    // 2030-04 は直近実績（115000）を自動採用
    expect(resolveCellValue(inspection, '2030-04', idx)).toMatchObject({
      amount: 115000,
      source: 'forecast',
    });
  });

  it('keeps past actuals even when item is archived', () => {
    const archivedItem: ExpenseItem = {
      id: 'item-old',
      categoryId: 'cat-other',
      name: '解約済みサービス',
      rule: { type: 'fixed_monthly' },
      baseAmount: 5000,
      amountSourceMode: 'always_base',
      startMonth: null,
      endMonth: null,
      memo: '',
      sortOrder: 1,
      archived: true,
    };
    const store = createTestStore([archivedItem], {
      actuals: [{ itemId: 'item-old', month: '2026-01', amount: 5000 }],
    });
    const idx = buildForecastIndex(store);

    expect(resolveCellValue(archivedItem, '2026-01', idx)).toMatchObject({
      amount: 5000,
      source: 'actual',
    });
    expect(resolveCellValue(archivedItem, '2026-02', idx)).toMatchObject({
      amount: 0,
      source: 'none',
    });
  });
});

describe('summaries, events, validation and CSV', () => {
  it('computes yearly comparison, events, and UTF-8 BOM CSV', () => {
    const carTax: ExpenseItem = {
      id: 'item-car-tax',
      categoryId: 'cat-tax',
      name: '自動車税',
      rule: { type: 'annual_scheduled', months: [5] },
      baseAmount: 36000,
      amountSourceMode: 'always_base',
      startMonth: null,
      endMonth: null,
      memo: '5月末納付',
      sortOrder: 1,
      archived: false,
    };
    const inspection: ExpenseItem = {
      id: 'item-insp',
      categoryId: 'cat-vehicle',
      name: '車検',
      rule: { type: 'multi_year_cycle', anchorMonth: '2026-04', intervalMonths: 24 },
      baseAmount: 120000,
      amountSourceMode: 'always_base',
      startMonth: null,
      endMonth: null,
      memo: '',
      sortOrder: 2,
      archived: false,
    };

    const store = createTestStore([carTax, inspection]);
    expect(validateStore(store).valid).toBe(true);

    // 年別比較: 2026年は 36000+120000=156000、2027年は 36000
    const yearly = calculateYearlySummaries(store, 2026, 2, 'calendar');
    expect(yearly[0]?.totalAmount).toBe(156000);
    expect(yearly[1]?.totalAmount).toBe(36000);
    expect(yearly[1]?.diffFromPreviousYear).toBe(-120000);

    // イベント抽出
    const months = generateMonthRange('2026-01', 12);
    const events = extractExpenseEvents(store, months);
    expect(events).toHaveLength(2);
    expect(events[0]?.month).toBe('2026-04');
    expect(events[1]?.month).toBe('2026-05');

    // 月別サマリー
    const monthly = calculateMonthlySummaries(store, ['2026-04', '2026-05']);
    expect(monthly[0]?.totalAmount).toBe(120000);
    expect(monthly[1]?.totalAmount).toBe(36000);

    // CSV（UTF-8 BOM 付き）
    const csv = generateForecastCsv(store, '2026-04', 2);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('自動車税');
    expect(csv).toContain('車検');
  });
});
