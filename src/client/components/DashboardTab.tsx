/**
 * ダッシュボードタブ
 * サマリーカード・月別支出推移グラフ（実績/予測区別・カテゴリ積み上げ切替）・年別比較・積立目安額を表示する。
 */
import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { buildForecastIndex } from '../../shared/domain/forecast.js';
import {
  calculateMonthlySummaries,
  calculateReservePlan,
  calculateYearlySummaries,
  extractExpenseEvents,
} from '../../shared/domain/summary.js';
import {
  addMonths,
  generateMonthRange,
  getCurrentYearMonth,
  getFiscalYearForMonth,
} from '../../shared/domain/yearMonth.js';
import type { CashflowStore, FiscalYearMode, ForecastYears } from '../../shared/types.js';
import { formatShortMonth, formatSignedYen, formatYearMonthJa, formatYen } from '../format.js';

interface DashboardTabProps {
  store: CashflowStore;
  forecastYears: ForecastYears;
  fiscalYearMode: FiscalYearMode;
  onNavigateEvents: () => void;
}

type ChartViewMode = 'total' | 'category';

export function DashboardTab({
  store,
  forecastYears,
  fiscalYearMode,
  onNavigateEvents,
}: DashboardTabProps) {
  const [chartMode, setChartMode] = useState<ChartViewMode>('total');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const currentMonth = useMemo(() => getCurrentYearMonth(), []);
  const currentFiscalYear = useMemo(
    () => getFiscalYearForMonth(currentMonth, fiscalYearMode),
    [currentMonth, fiscalYearMode],
  );

  // 予測計算インデックスをメモ化
  const forecastIndex = useMemo(() => buildForecastIndex(store), [store]);

  // 推移グラフ表示期間: 過去6か月 + 選択した予測年数（12〜60か月）
  const chartMonths = useMemo(
    () => generateMonthRange(addMonths(currentMonth, -6), 6 + forecastYears * 12),
    [currentMonth, forecastYears],
  );

  const filterCatId = categoryFilter === 'all' ? null : categoryFilter;

  const monthlySummaries = useMemo(
    () => calculateMonthlySummaries(store, chartMonths, filterCatId, forecastIndex),
    [store, chartMonths, filterCatId, forecastIndex],
  );

  const yearlySummaries = useMemo(
    () =>
      calculateYearlySummaries(
        store,
        currentFiscalYear,
        forecastYears + 1,
        fiscalYearMode,
        filterCatId,
        forecastIndex,
      ),
    [store, currentFiscalYear, forecastYears, fiscalYearMode, filterCatId, forecastIndex],
  );

  const reservePlan = useMemo(
    () => calculateReservePlan(store, currentMonth, forecastIndex),
    [store, currentMonth, forecastIndex],
  );

  // 直近3か月以内の特別費イベント
  const upcomingEvents = useMemo(() => {
    const next3 = generateMonthRange(currentMonth, 3);
    return extractExpenseEvents(store, next3, null, forecastIndex).filter((e) => e.amount > 0);
  }, [store, currentMonth, forecastIndex]);

  const activeCategories = useMemo(
    () => store.categories.filter((c) => !c.archived).sort((a, b) => a.sortOrder - b.sortOrder),
    [store.categories],
  );

  // Recharts 用月別データ変換
  const monthlyChartData = useMemo(
    () =>
      monthlySummaries.map((m) => {
        const row: Record<string, string | number> = {
          month: m.month,
          label: formatShortMonth(m.month),
          実績: m.actualAmount,
          予測: m.forecastAmount,
          合計: m.totalAmount,
        };
        for (const cat of activeCategories) {
          row[cat.id] = m.byCategory[cat.id] ?? 0;
        }
        return row;
      }),
    [monthlySummaries, activeCategories],
  );

  // Recharts 用年別比較データ変換
  const yearlyChartData = useMemo(
    () =>
      yearlySummaries.map((y) => ({
        label: y.label,
        実績: y.actualAmount,
        予測: y.forecastAmount,
        合計: y.totalAmount,
      })),
    [yearlySummaries],
  );

  const thisYear = yearlySummaries[0];
  const nextYear = yearlySummaries[1];
  const upcomingTotal = upcomingEvents.reduce((sum, e) => sum + e.amount, 0);

  return (
    <div>
      {/* サマリー KPI カード4枚 */}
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
          <div className="kpi-label">特別費の毎月積立目安</div>
          <div className="kpi-value">{formatYen(reservePlan.totalMonthlyReserve)} / 月</div>
          <div className="kpi-meta">
            <span>対象 {reservePlan.items.length} 項目</span>
            <span>（年換算 {formatYen(reservePlan.totalAnnualEquivalent)}）</span>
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
            <p className="card-subtitle">
              実績と予測を色分けして表示します。項目設定で基準金額や実績を入力すると自動反映されます。
            </p>
          </div>
          <div className="toolbar">
            <select
              aria-label="カテゴリ絞り込み"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              style={{
                border: '1px solid var(--border-strong)',
                borderRadius: 8,
                padding: '6px 10px',
                fontSize: 13,
              }}
            >
              <option value="all">すべてのカテゴリ</option>
              {activeCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <div className="segmented">
              <button
                type="button"
                className={chartMode === 'total' ? 'active' : ''}
                onClick={() => setChartMode('total')}
              >
                実績 vs 予測
              </button>
              <button
                type="button"
                className={chartMode === 'category' ? 'active' : ''}
                onClick={() => setChartMode('category')}
              >
                カテゴリ積み上げ
              </button>
            </div>
          </div>
        </div>

        <div className="chart-box">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={monthlyChartData} margin={{ top: 10, right: 16, left: 10, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
              <YAxis
                tick={{ fontSize: 11 }}
                tickFormatter={(v: number) => `${Math.round(v / 10000)}万`}
              />
              <Tooltip
                formatter={(value: unknown, name: unknown) => [
                  formatYen(Number(value ?? 0)),
                  String(name ?? ''),
                ]}
                labelFormatter={(_label, payload) => {
                  const item = payload?.[0]?.payload as { month?: string } | undefined;
                  return item?.month ? formatYearMonthJa(item.month) : '';
                }}
              />
              <Legend />
              {chartMode === 'total' ? (
                <>
                  <Bar dataKey="実績" stackId="total" fill="#0f766e" radius={[0, 0, 0, 0]} />
                  <Bar
                    dataKey="予測"
                    stackId="total"
                    fill="#93c5fd"
                    stroke="#2563eb"
                    strokeDasharray="3 2"
                    radius={[3, 3, 0, 0]}
                  />
                </>
              ) : (
                activeCategories.map((cat) => (
                  <Bar
                    key={cat.id}
                    dataKey={cat.id}
                    name={cat.name}
                    stackId="cat"
                    fill={cat.color}
                  />
                ))
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* 年別合計比較 */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2>年別合計支出の比較</h2>
            <p className="card-subtitle">
              車検やタイヤ交換・ローン完済などによる年ごとの支出増減を比較できます。
            </p>
          </div>
        </div>

        <div className="chart-box" style={{ height: 240, marginBottom: 14 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={yearlyChartData} margin={{ top: 8, right: 16, left: 10, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 12 }} />
              <YAxis
                tick={{ fontSize: 11 }}
                tickFormatter={(v: number) => `${Math.round(v / 10000)}万`}
              />
              <Tooltip
                formatter={(value: unknown, name: unknown) => [
                  formatYen(Number(value ?? 0)),
                  String(name ?? ''),
                ]}
              />
              <Legend />
              <Bar dataKey="実績" stackId="yr" fill="#0f766e" />
              <Bar dataKey="予測" stackId="yr" fill="#60a5fa" radius={[4, 4, 0, 0]} />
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
                <tr key={y.year}>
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

      {/* 特別費の毎月積立目安 */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2>特別費の毎月積立目安</h2>
            <p className="card-subtitle">
              年次・数年周期の大きな出費を月割り換算した積立目安額です（1円未満切り上げ）。
            </p>
          </div>
          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--primary)' }}>
            毎月合計: {formatYen(reservePlan.totalMonthlyReserve)}
          </div>
        </div>

        {reservePlan.items.length === 0 ? (
          <p className="empty-note">積立対象に設定された項目がありません。</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>項目名</th>
                  <th>カテゴリ</th>
                  <th>周期</th>
                  <th>次回予定月</th>
                  <th className="num">1回見積額</th>
                  <th className="num">毎月積立目安</th>
                </tr>
              </thead>
              <tbody>
                {reservePlan.items.map((item) => (
                  <tr key={item.itemId}>
                    <td>
                      <strong>{item.itemName}</strong>
                    </td>
                    <td>
                      <span className="cat-dot" style={{ background: item.categoryColor }} />
                      {item.categoryName}
                    </td>
                    <td>{item.cycleDescription}</td>
                    <td>
                      {item.nextScheduledMonth ? formatYearMonthJa(item.nextScheduledMonth) : '—'}
                    </td>
                    <td className="num">{formatYen(item.unitAmount)}</td>
                    <td className="num">
                      <strong>{formatYen(item.monthlyReserve)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
