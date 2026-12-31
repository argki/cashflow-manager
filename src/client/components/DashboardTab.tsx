/**
 * ダッシュボードタブ
 * サマリーカード・月別支出推移（カテゴリ別 実績塗りつぶし＋予測点線積み上げ）・年別比較を表示する。
 * グラフの棒をクリックするとカテゴリ別内訳モーダルが開き、さらにカテゴリをクリックして項目別の詳細内訳を確認できる。
 */
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { buildForecastIndex, resolveCellValue } from '../../shared/domain/forecast.js';
import {
  calculateMonthlySummaries,
  calculateYearlySummaries,
  extractExpenseEvents,
} from '../../shared/domain/summary.js';
import {
  addMonths,
  generateMonthRange,
  getCurrentYearMonth,
  getFiscalYearBounds,
  getFiscalYearForMonth,
} from '../../shared/domain/yearMonth.js';
import type {
  CashflowStore,
  Category,
  CellValueSource,
  FiscalYearMode,
  ForecastYears,
  YearMonth,
} from '../../shared/types.js';
import {
  formatShortMonth,
  formatSignedYen,
  formatSourceLabel,
  formatYearMonthJa,
  formatYen,
} from '../format.js';

interface DashboardTabProps {
  store: CashflowStore;
  forecastYears: ForecastYears;
  fiscalYearMode: FiscalYearMode;
  onNavigateEvents: () => void;
}

interface ChartRowBase {
  label: string;
  actualAmount: number;
  forecastAmount: number;
  totalAmount: number;
  [key: string]: string | number | boolean;
}

interface MonthlyChartRow extends ChartRowBase {
  month: YearMonth;
  isForecastMonth: boolean;
}

interface YearlyChartRow extends ChartRowBase {
  year: number;
}

interface DrilldownTarget {
  mode: 'monthly' | 'yearly';
  title: string;
  months: YearMonth[];
}

interface DrilldownItemDetail {
  itemId: string;
  itemName: string;
  totalAmount: number;
  actualAmount: number;
  forecastAmount: number;
  source: CellValueSource;
  memo: string;
  monthBreakdown: Array<{ month: YearMonth; amount: number; source: CellValueSource }>;
}

interface DrilldownCategoryGroup {
  category: Category;
  totalAmount: number;
  actualAmount: number;
  forecastAmount: number;
  items: DrilldownItemDetail[];
}

/** 実績・予測の内訳とカテゴリ別金額をまとめて表示するカスタムツールチップ */
function UnifiedChartTooltip({
  active,
  payload,
  categories,
  mode,
}: {
  active?: boolean;
  payload?: Array<{ payload?: MonthlyChartRow | YearlyChartRow }>;
  categories: Category[];
  mode: 'monthly' | 'yearly';
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  const title =
    mode === 'monthly'
      ? formatYearMonthJa((row as MonthlyChartRow).month)
      : (row as YearlyChartRow).label;

  const hasActual = row.actualAmount > 0;
  const hasForecast = row.forecastAmount > 0;

  const breakdown = categories
    .map((cat) => {
      const actual = Number(row[`${cat.id}__actual`] ?? 0);
      const forecast = Number(row[`${cat.id}__forecast`] ?? 0);
      return {
        cat,
        total: actual + forecast,
        actual,
        forecast,
      };
    })
    .filter((entry) => entry.total > 0)
    .sort((a, b) => b.total - a.total);

  return (
    <div
      style={{
        background: '#ffffff',
        border: '1px solid #cbd5e1',
        borderRadius: 10,
        padding: '10px 12px',
        boxShadow: '0 8px 20px rgba(15, 23, 42, 0.14)',
        fontSize: 12,
        minWidth: 220,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 6,
          paddingBottom: 6,
          borderBottom: '1px solid #e2e8f0',
        }}
      >
        <strong style={{ fontSize: 13 }}>{title}</strong>
        <div style={{ display: 'inline-flex', gap: 4 }}>
          {hasActual && <span className="badge badge-actual">実績</span>}
          {hasForecast && <span className="badge badge-forecast">予測</span>}
          {!hasActual && !hasForecast && <span className="badge badge-muted">データなし</span>}
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontWeight: 700,
          fontSize: 13,
          marginBottom: 4,
        }}
      >
        <span>合計</span>
        <span className="num">{formatYen(row.totalAmount)}</span>
      </div>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          color: '#64748b',
          fontSize: 11,
          marginBottom: breakdown.length > 0 ? 8 : 0,
        }}
      >
        <span>実績 {formatYen(row.actualAmount)}</span>
        <span>予測 {formatYen(row.forecastAmount)}</span>
      </div>

      {breakdown.length > 0 && (
        <div
          style={{
            borderTop: '1px dashed #e2e8f0',
            paddingTop: 6,
            display: 'flex',
            flexDirection: 'column',
            gap: 3,
          }}
        >
          {breakdown.map(({ cat, total }) => (
            <div
              key={cat.id}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center' }}>
                <span className="cat-dot" style={{ background: cat.color }} />
                {cat.name}
              </span>
              <span className="num">{formatYen(total)}</span>
            </div>
          ))}
        </div>
      )}

      <div
        style={{
          marginTop: 8,
          paddingTop: 5,
          borderTop: '1px solid #f1f5f9',
          fontSize: 11,
          color: '#0f766e',
          textAlign: 'right',
          fontWeight: 600,
        }}
      >
        クリックで詳細内訳を表示
      </div>
    </div>
  );
}

export function DashboardTab({
  store,
  forecastYears,
  fiscalYearMode,
  onNavigateEvents,
}: DashboardTabProps) {
  // null は全カテゴリ選択状態、Set の場合は選択中のカテゴリ ID 集合
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<Set<string> | null>(null);
  const [drilldown, setDrilldown] = useState<DrilldownTarget | null>(null);
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(() => new Set());

  const currentMonth = useMemo(() => getCurrentYearMonth(), []);
  const currentFiscalYear = useMemo(
    () => getFiscalYearForMonth(currentMonth, fiscalYearMode),
    [currentMonth, fiscalYearMode],
  );

  const forecastIndex = useMemo(() => buildForecastIndex(store), [store]);

  const activeCategories = useMemo(
    () => store.categories.filter((c) => !c.archived).sort((a, b) => a.sortOrder - b.sortOrder),
    [store.categories],
  );

  // 実際にフィルタ対象となるカテゴリ ID セット（全選択時は null 扱い）
  const effectiveCategoryFilter = useMemo(() => {
    if (selectedCategoryIds === null) return null;
    if (
      selectedCategoryIds.size === activeCategories.length &&
      activeCategories.every((c) => selectedCategoryIds.has(c.id))
    ) {
      return null;
    }
    return selectedCategoryIds;
  }, [selectedCategoryIds, activeCategories]);

  // グラフ・ツールチップに表示するカテゴリ一覧
  const visibleCategories = useMemo(() => {
    if (effectiveCategoryFilter === null) return activeCategories;
    return activeCategories.filter((c) => effectiveCategoryFilter.has(c.id));
  }, [activeCategories, effectiveCategoryFilter]);

  const toggleCategoryFilter = (catId: string) => {
    setSelectedCategoryIds((prev) => {
      const base = prev === null ? new Set(activeCategories.map((c) => c.id)) : new Set(prev);
      if (base.has(catId)) base.delete(catId);
      else base.add(catId);
      return base;
    });
  };

  // 推移グラフ表示期間: 過去6か月 + 選択した予測年数（12〜60か月）
  const chartMonths = useMemo(
    () => generateMonthRange(addMonths(currentMonth, -6), 6 + forecastYears * 12),
    [currentMonth, forecastYears],
  );

  const monthlySummaries = useMemo(
    () =>
      calculateMonthlySummaries(
        store,
        chartMonths,
        effectiveCategoryFilter,
        forecastIndex,
        currentMonth,
      ),
    [store, chartMonths, effectiveCategoryFilter, forecastIndex, currentMonth],
  );

  const yearlySummaries = useMemo(
    () =>
      calculateYearlySummaries(
        store,
        currentFiscalYear,
        forecastYears + 1,
        fiscalYearMode,
        effectiveCategoryFilter,
        forecastIndex,
        currentMonth,
      ),
    [
      store,
      currentFiscalYear,
      forecastYears,
      fiscalYearMode,
      effectiveCategoryFilter,
      forecastIndex,
      currentMonth,
    ],
  );

  // 直近3か月以内の特別費イベント
  const upcomingEvents = useMemo(() => {
    const next3 = generateMonthRange(currentMonth, 3);
    return extractExpenseEvents(store, next3, null, forecastIndex).filter((e) => e.amount > 0);
  }, [store, currentMonth, forecastIndex]);

  const categoryMap = useMemo(
    () => new Map(store.categories.map((c) => [c.id, c])),
    [store.categories],
  );

  // 月別データ（各カテゴリごとに実績・予測を分離して積み上げる）
  const monthlyChartData: MonthlyChartRow[] = useMemo(
    () =>
      monthlySummaries.map((m) => {
        const row: MonthlyChartRow = {
          month: m.month,
          label: formatShortMonth(m.month),
          isForecastMonth: m.month > currentMonth,
          actualAmount: m.actualAmount,
          forecastAmount: m.forecastAmount,
          totalAmount: m.totalAmount,
        };
        for (const cat of activeCategories) {
          row[`${cat.id}__actual`] = m.actualByCategory[cat.id] ?? 0;
          row[`${cat.id}__forecast`] = m.forecastByCategory[cat.id] ?? 0;
        }
        return row;
      }),
    [monthlySummaries, activeCategories, currentMonth],
  );

  const firstForecastLabel = useMemo(
    () => monthlyChartData.find((d) => d.isForecastMonth)?.label ?? null,
    [monthlyChartData],
  );
  const lastChartLabel = monthlyChartData[monthlyChartData.length - 1]?.label ?? null;

  // 年別比較データ（各カテゴリごとに実績・予測を分離して積み上げる）
  const yearlyChartData: YearlyChartRow[] = useMemo(
    () =>
      yearlySummaries.map((y) => {
        const row: YearlyChartRow = {
          year: y.year,
          label: y.label,
          actualAmount: y.actualAmount,
          forecastAmount: y.forecastAmount,
          totalAmount: y.totalAmount,
        };
        for (const cat of activeCategories) {
          row[`${cat.id}__actual`] = y.actualByCategory[cat.id] ?? 0;
          row[`${cat.id}__forecast`] = y.forecastByCategory[cat.id] ?? 0;
        }
        return row;
      }),
    [yearlySummaries, activeCategories],
  );

  /** 月別バーをクリックして内訳モーダルを開く（初期状態は全カテゴリ展開） */
  const openMonthlyDrilldown = (month: YearMonth) => {
    setDrilldown({
      mode: 'monthly',
      title: `${formatYearMonthJa(month)} の内訳`,
      months: [month],
    });
    setExpandedCategories(new Set(store.categories.map((c) => c.id)));
  };

  /** 年別バーまたは比較行をクリックして内訳モーダルを開く（初期状態は全カテゴリ展開） */
  const openYearlyDrilldown = (year: number) => {
    const bounds = getFiscalYearBounds(year, fiscalYearMode);
    setDrilldown({
      mode: 'yearly',
      title: `${bounds.label} の内訳（${bounds.startMonth} 〜 ${bounds.endMonth}）`,
      months: bounds.months,
    });
    setExpandedCategories(new Set(store.categories.map((c) => c.id)));
  };

  const toggleCategoryExpand = (catId: string) => {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(catId)) next.delete(catId);
      else next.add(catId);
      return next;
    });
  };

  // ドリルダウンモーダル用のカテゴリ別・項目別明細を集計
  const drilldownGroups: DrilldownCategoryGroup[] = useMemo(() => {
    if (!drilldown) return [];
    const targetItems =
      effectiveCategoryFilter === null
        ? store.items
        : store.items.filter((i) => effectiveCategoryFilter.has(i.categoryId));

    const groupMap = new Map<string, DrilldownCategoryGroup>();

    for (const item of targetItems) {
      let totalAmount = 0;
      let actualAmount = 0;
      let forecastAmount = 0;
      let lastSource: CellValueSource = 'none';
      let resolvedMemo = item.memo;
      const monthBreakdown: DrilldownItemDetail['monthBreakdown'] = [];

      for (const m of drilldown.months) {
        const cell = resolveCellValue(item, m, forecastIndex, currentMonth);
        if (cell.amount <= 0) continue;
        totalAmount += cell.amount;
        if (cell.source === 'actual') actualAmount += cell.amount;
        else if (cell.source === 'override' || cell.source === 'forecast') {
          forecastAmount += cell.amount;
        }
        lastSource = cell.source;
        if (cell.memo) resolvedMemo = cell.memo;
        monthBreakdown.push({ month: m, amount: cell.amount, source: cell.source });
      }

      if (totalAmount <= 0) continue;

      const cat = categoryMap.get(item.categoryId) ?? {
        id: item.categoryId,
        name: '未分類',
        color: '#64748b',
        sortOrder: 999,
        archived: false,
      };
      const existing = groupMap.get(cat.id) ?? {
        category: cat,
        totalAmount: 0,
        actualAmount: 0,
        forecastAmount: 0,
        items: [],
      };
      existing.totalAmount += totalAmount;
      existing.actualAmount += actualAmount;
      existing.forecastAmount += forecastAmount;
      existing.items.push({
        itemId: item.id,
        itemName: item.name,
        totalAmount,
        actualAmount,
        forecastAmount,
        source: lastSource,
        memo: resolvedMemo,
        monthBreakdown,
      });
      groupMap.set(cat.id, existing);
    }

    const groups = Array.from(groupMap.values()).sort((a, b) => b.totalAmount - a.totalAmount);
    for (const g of groups) {
      g.items.sort((a, b) => b.totalAmount - a.totalAmount);
    }
    return groups;
  }, [drilldown, effectiveCategoryFilter, store.items, forecastIndex, currentMonth, categoryMap]);

  const drilldownTotals = useMemo(() => {
    const total = drilldownGroups.reduce((s, g) => s + g.totalAmount, 0);
    const actual = drilldownGroups.reduce((s, g) => s + g.actualAmount, 0);
    const forecast = drilldownGroups.reduce((s, g) => s + g.forecastAmount, 0);
    return { total, actual, forecast };
  }, [drilldownGroups]);

  const thisYear = yearlySummaries[0];
  const nextYear = yearlySummaries[1];
  const upcomingTotal = upcomingEvents.reduce((sum, e) => sum + e.amount, 0);

  return (
    <div>
      {/* サマリー KPI カード3枚 */}
      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">{thisYear?.label ?? '今年'} 合計支出見込み</div>
          <div className="kpi-value">{formatYen(thisYear?.totalAmount ?? 0)}</div>
          <div className="kpi-meta">
            <span>実績 {formatYen(thisYear?.actualAmount ?? 0)}</span>
            <span>/</span>
            <span>予測 {formatYen(thisYear?.forecastAmount ?? 0)}</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">{nextYear?.label ?? '来年'} 合計支出予測</div>
          <div className="kpi-value">{formatYen(nextYear?.totalAmount ?? 0)}</div>
          <div className="kpi-meta">
            {nextYear && nextYear.diffFromPreviousYear !== null ? (
              <span
                className={`badge ${nextYear.diffFromPreviousYear > 0 ? 'badge-up' : 'badge-down'}`}
              >
                前年比 {formatSignedYen(nextYear.diffFromPreviousYear)}
                {nextYear.diffRatePercent !== null ? ` (${nextYear.diffRatePercent}%)` : ''}
              </span>
            ) : (
              <span>前年比較データなし</span>
            )}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">直近3か月の特別費イベント</div>
          <div className="kpi-value">{formatYen(upcomingTotal)}</div>
          <div className="kpi-meta">
            <span>{upcomingEvents.length} 件予定</span>
            <button type="button" className="btn btn-sm" onClick={onNavigateEvents}>
              イベント一覧へ
            </button>
          </div>
        </div>
      </section>

      {/* 月別支出推移グラフ */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2>月別支出推移（過去6か月〜{forecastYears}年先）</h2>
          </div>
          <div className="toolbar">
            <button
              type="button"
              className="btn btn-sm"
              disabled={effectiveCategoryFilter === null}
              onClick={() => setSelectedCategoryIds(null)}
            >
              すべて選択
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={effectiveCategoryFilter !== null && effectiveCategoryFilter.size === 0}
              onClick={() => setSelectedCategoryIds(new Set())}
            >
              すべて解除
            </button>
          </div>
        </div>

        <div className="cat-filter-bar" role="group" aria-label="表示カテゴリの複数選択">
          {activeCategories.map((cat) => {
            const isSelected =
              effectiveCategoryFilter === null || effectiveCategoryFilter.has(cat.id);
            return (
              <button
                key={cat.id}
                type="button"
                className={`cat-chip ${isSelected ? 'active' : ''}`}
                aria-pressed={isSelected}
                onClick={() => toggleCategoryFilter(cat.id)}
              >
                <span className="cat-dot" style={{ background: cat.color, marginRight: 0 }} />
                {cat.name}
              </button>
            );
          })}
        </div>

        <div className="chart-box">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={monthlyChartData} margin={{ top: 22, right: 16, left: 10, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              {firstForecastLabel && lastChartLabel && (
                <ReferenceArea
                  x1={firstForecastLabel}
                  x2={lastChartLabel}
                  fill="#eff6ff"
                  fillOpacity={0.75}
                  ifOverflow="extendDomain"
                />
              )}
              {firstForecastLabel && (
                <ReferenceLine
                  x={firstForecastLabel}
                  stroke="#2563eb"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: '予測 ▶',
                    position: 'top',
                    fill: '#2563eb',
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                />
              )}
              <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
              <YAxis
                tick={{ fontSize: 11 }}
                tickFormatter={(v: number) => `${Math.round(v / 10000)}万`}
              />
              <Tooltip
                wrapperStyle={{ zIndex: 30, pointerEvents: 'none' }}
                content={<UnifiedChartTooltip categories={visibleCategories} mode="monthly" />}
              />
              <Legend />
              {visibleCategories.map((cat) => (
                <Bar
                  key={`${cat.id}-actual`}
                  dataKey={`${cat.id}__actual`}
                  name={cat.name}
                  stackId="cat"
                  fill={cat.color}
                  fillOpacity={1}
                  cursor="pointer"
                  onClick={(barData) => {
                    const row = barData?.payload as MonthlyChartRow | undefined;
                    if (row?.month) openMonthlyDrilldown(row.month);
                  }}
                />
              ))}
              {visibleCategories.map((cat) => (
                <Bar
                  key={`${cat.id}-forecast`}
                  dataKey={`${cat.id}__forecast`}
                  name={cat.name}
                  stackId="cat"
                  fill={cat.color}
                  fillOpacity={0.35}
                  stroke={cat.color}
                  strokeDasharray="3 2"
                  strokeWidth={1.2}
                  legendType="none"
                  cursor="pointer"
                  onClick={(barData) => {
                    const row = barData?.payload as MonthlyChartRow | undefined;
                    if (row?.month) openMonthlyDrilldown(row.month);
                  }}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* 年別合計比較 */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2>年別合計支出の比較</h2>
          </div>
        </div>

        <div className="chart-box" style={{ height: 260, marginBottom: 14 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={yearlyChartData} margin={{ top: 8, right: 16, left: 10, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 12 }} />
              <YAxis
                tick={{ fontSize: 11 }}
                tickFormatter={(v: number) => `${Math.round(v / 10000)}万`}
              />
              <Tooltip
                wrapperStyle={{ zIndex: 30, pointerEvents: 'none' }}
                content={<UnifiedChartTooltip categories={visibleCategories} mode="yearly" />}
              />
              <Legend />
              {visibleCategories.map((cat) => (
                <Bar
                  key={`${cat.id}-yr-actual`}
                  dataKey={`${cat.id}__actual`}
                  name={cat.name}
                  stackId="yr-cat"
                  fill={cat.color}
                  fillOpacity={1}
                  cursor="pointer"
                  onClick={(barData) => {
                    const row = barData?.payload as YearlyChartRow | undefined;
                    if (row?.year !== undefined) openYearlyDrilldown(row.year);
                  }}
                />
              ))}
              {visibleCategories.map((cat) => (
                <Bar
                  key={`${cat.id}-yr-forecast`}
                  dataKey={`${cat.id}__forecast`}
                  name={cat.name}
                  stackId="yr-cat"
                  fill={cat.color}
                  fillOpacity={0.35}
                  stroke={cat.color}
                  strokeDasharray="3 2"
                  strokeWidth={1.2}
                  legendType="none"
                  cursor="pointer"
                  onClick={(barData) => {
                    const row = barData?.payload as YearlyChartRow | undefined;
                    if (row?.year !== undefined) openYearlyDrilldown(row.year);
                  }}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>対象期間</th>
                <th className="num">実績合計</th>
                <th className="num">予測合計</th>
                <th className="num">年間合計</th>
                <th className="num">前年差額</th>
              </tr>
            </thead>
            <tbody>
              {yearlySummaries.map((y) => (
                <tr
                  key={y.year}
                  className="clickable-row"
                  onClick={() => openYearlyDrilldown(y.year)}
                  title="クリックでカテゴリ・項目別の詳細内訳を表示"
                >
                  <td>
                    <strong>{y.label}</strong>{' '}
                    <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                      ({y.startMonth} 〜 {y.endMonth})
                    </span>
                  </td>
                  <td className="num">{formatYen(y.actualAmount)}</td>
                  <td className="num">{formatYen(y.forecastAmount)}</td>
                  <td className="num">
                    <strong>{formatYen(y.totalAmount)}</strong>
                  </td>
                  <td className="num">
                    {y.diffFromPreviousYear !== null ? (
                      <span
                        className={`badge ${y.diffFromPreviousYear > 0 ? 'badge-up' : 'badge-down'}`}
                      >
                        {formatSignedYen(y.diffFromPreviousYear)}
                        {y.diffRatePercent !== null ? ` (${y.diffRatePercent}%)` : ''}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* グラフクリック時の2段階ドリルダウン内訳モーダル */}
      {drilldown && (
        <div className="modal-backdrop" onClick={() => setDrilldown(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                marginBottom: 10,
              }}
            >
              <h3 style={{ margin: 0 }}>{drilldown.title}</h3>
              <div style={{ display: 'inline-flex', gap: 4 }}>
                {drilldownTotals.actual > 0 && <span className="badge badge-actual">実績</span>}
                {drilldownTotals.forecast > 0 && <span className="badge badge-forecast">予測</span>}
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                gap: 8,
                padding: '10px 14px',
                borderRadius: 10,
                background: 'var(--surface-subtle)',
                border: '1px solid var(--border)',
              }}
            >
              <div style={{ fontSize: 18, fontWeight: 700 }} className="num">
                合計 {formatYen(drilldownTotals.total)}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', gap: 12 }}>
                <span>実績 {formatYen(drilldownTotals.actual)}</span>
                <span>予測 {formatYen(drilldownTotals.forecast)}</span>
              </div>
            </div>

            <p style={{ margin: '10px 0 4px', fontSize: 12, color: 'var(--text-muted)' }}>
              各カテゴリをクリックすると、項目ごとの細かい内訳を展開できます。
            </p>

            {drilldownGroups.length === 0 ? (
              <p className="empty-note">該当期間の支出データはありません。</p>
            ) : (
              <div className="drilldown-list">
                {drilldownGroups.map((group) => {
                  const isOpen = expandedCategories.has(group.category.id);
                  return (
                    <div key={group.category.id} className="drilldown-cat">
                      <button
                        type="button"
                        className="drilldown-cat-btn"
                        aria-expanded={isOpen}
                        onClick={() => toggleCategoryExpand(group.category.id)}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                          <span
                            className="cat-dot"
                            style={{ background: group.category.color, marginRight: 2 }}
                          />
                          <span>{group.category.name}</span>
                          <span
                            style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 400 }}
                          >
                            ({group.items.length}項目)
                          </span>
                        </span>
                        <span className="num">{formatYen(group.totalAmount)}</span>
                      </button>

                      {isOpen && (
                        <div className="drilldown-items">
                          {group.items.map((item) => (
                            <div key={item.itemId} className="drilldown-item-row">
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 6,
                                    flexWrap: 'wrap',
                                  }}
                                >
                                  <strong>{item.itemName}</strong>
                                  {drilldown.mode === 'monthly' ? (
                                    <span className={`badge badge-${item.source}`}>
                                      {formatSourceLabel(item.source)}
                                    </span>
                                  ) : (
                                    <>
                                      {item.actualAmount > 0 && (
                                        <span className="badge badge-actual">実績</span>
                                      )}
                                      {item.forecastAmount > 0 && (
                                        <span className="badge badge-forecast">予測</span>
                                      )}
                                    </>
                                  )}
                                </div>

                                {item.memo && (
                                  <div
                                    style={{
                                      fontSize: 12,
                                      color: 'var(--text-muted)',
                                      marginTop: 2,
                                    }}
                                  >
                                    {item.memo}
                                  </div>
                                )}

                                {drilldown.mode === 'yearly' && item.monthBreakdown.length > 0 && (
                                  <div className="drilldown-month-chips">
                                    {item.monthBreakdown.length === 12 &&
                                    item.monthBreakdown.every(
                                      (mb) => mb.amount === item.monthBreakdown[0]?.amount,
                                    ) ? (
                                      <span className="drilldown-month-chip">
                                        毎月 {formatYen(item.monthBreakdown[0]?.amount ?? 0)} ×
                                        12か月
                                      </span>
                                    ) : (
                                      item.monthBreakdown.map((mb) => (
                                        <span key={mb.month} className="drilldown-month-chip">
                                          {Number(mb.month.slice(5, 7))}月 {formatYen(mb.amount)}
                                        </span>
                                      ))
                                    )}
                                  </div>
                                )}
                              </div>
                              <div
                                className="num"
                                style={{ fontWeight: 700, whiteSpace: 'nowrap' }}
                              >
                                {formatYen(item.totalAmount)}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="modal-actions">
              <button type="button" className="btn btn-primary" onClick={() => setDrilldown(null)}>
                閉じる
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
