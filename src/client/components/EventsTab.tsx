/**
 * 年間イベントタブ
 * 税金・車検・年払い保険・タイヤ交換など大きな特別費の発生月をタイムライン表示し、
 * 特定月だけ手動上書きできる機能を提供する。
 */
import { useMemo, useState } from 'react';
import { buildForecastIndex } from '../../shared/domain/forecast.js';
import { extractExpenseEvents } from '../../shared/domain/summary.js';
import {
  generateMonthRange,
  getCurrentYearMonth,
  getFiscalYearForMonth,
} from '../../shared/domain/yearMonth.js';
import type {
  CashflowStore,
  ExpenseEvent,
  FiscalYearMode,
  ForecastYears,
  OverrideUpsertInput,
  YearMonth,
} from '../../shared/types.js';
import { formatSourceLabel, formatYearMonthJa, formatYen } from '../format.js';

interface EventsTabProps {
  store: CashflowStore;
  forecastYears: ForecastYears;
  fiscalYearMode: FiscalYearMode;
  onSaveOverride: (payload: OverrideUpsertInput) => Promise<unknown>;
  onDeleteOverride: (itemId: string, month: YearMonth) => Promise<unknown>;
}

export function EventsTab({
  store,
  forecastYears,
  fiscalYearMode,
  onSaveOverride,
  onDeleteOverride,
}: EventsTabProps) {
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [editingEvent, setEditingEvent] = useState<ExpenseEvent | null>(null);
  const [overrideAmount, setOverrideAmount] = useState<string>('');
  const [overrideMemo, setOverrideMemo] = useState<string>('');

  const currentMonth = useMemo(() => getCurrentYearMonth(), []);
  const months = useMemo(
    () => generateMonthRange(currentMonth, forecastYears * 12),
    [currentMonth, forecastYears],
  );
  const index = useMemo(() => buildForecastIndex(store), [store]);

  const allEvents = useMemo(
    () =>
      extractExpenseEvents(store, months, categoryFilter === 'all' ? null : categoryFilter, index),
    [store, months, categoryFilter, index],
  );

  // 年（暦年または年度）ごとにグループ化
  const groupedByYear = useMemo(() => {
    const groups = new Map<number, ExpenseEvent[]>();
    for (const ev of allEvents) {
      const y = getFiscalYearForMonth(ev.month, fiscalYearMode);
      const list = groups.get(y);
      if (list) list.push(ev);
      else groups.set(y, [ev]);
    }
    return Array.from(groups.entries()).sort((a, b) => a[0] - b[0]);
  }, [allEvents, fiscalYearMode]);

  const visibleGroups = useMemo(() => {
    if (yearFilter === 'all') return groupedByYear;
    const targetYear = Number(yearFilter);
    return groupedByYear.filter(([y]) => y === targetYear);
  }, [groupedByYear, yearFilter]);

  const openOverrideModal = (ev: ExpenseEvent) => {
    setEditingEvent(ev);
    setOverrideAmount(String(ev.amount));
    setOverrideMemo(ev.memo);
  };

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEvent) return;
    const num = Number(overrideAmount);
    if (!Number.isInteger(num) || num < 0) return;
    await onSaveOverride({
      itemId: editingEvent.itemId,
      month: editingEvent.month,
      amount: num,
      memo: overrideMemo.trim(),
    });
    setEditingEvent(null);
  };

  const handleResetOverride = async () => {
    if (!editingEvent) return;
    await onDeleteOverride(editingEvent.itemId, editingEvent.month);
    setEditingEvent(null);
  };

  return (
    <div>
      <section className="card">
        <div className="card-header">
          <div>
            <h2>年間イベント一覧（特別費カレンダー）</h2>
            <p className="card-subtitle">
              年次・数年周期の大きな出費がいつ発生するかを確認し、特定の月だけ予測金額を上書き調整できます。
            </p>
          </div>
          <div className="toolbar">
            <select
              aria-label="年絞り込み"
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              style={{
                border: '1px solid var(--border-strong)',
                borderRadius: 8,
                padding: '6px 10px',
                fontSize: 13,
              }}
            >
              <option value="all">全期間</option>
              {groupedByYear.map(([y]) => (
                <option key={y} value={String(y)}>
                  {fiscalYearMode === 'fiscal_april' ? `${y}年度` : `${y}年`}
                </option>
              ))}
            </select>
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
              {store.categories
                .filter((c) => !c.archived)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </div>
        </div>

        {visibleGroups.length === 0 ? (
          <p className="empty-note">表示対象の特別費イベントがありません。</p>
        ) : (
          visibleGroups.map(([year, events]) => {
            const yearTotal = events.reduce((s, ev) => s + ev.amount, 0);
            const title = fiscalYearMode === 'fiscal_april' ? `${year}年度` : `${year}年`;
            return (
              <div key={year} className="event-year-block">
                <h3 className="event-year-title">
                  <span>{title}</span>
                  <span className="num">特別費合計: {formatYen(yearTotal)}</span>
                </h3>
                <div className="event-grid">
                  {events.map((ev) => (
                    <div
                      key={`${ev.itemId}-${ev.month}`}
                      className="event-card"
                      style={{ borderLeftColor: ev.categoryColor }}
                    >
                      <div className="event-card-top">
                        <strong>{formatYearMonthJa(ev.month)}</strong>
                        <span className={`badge badge-${ev.source}`}>
                          {formatSourceLabel(ev.source)}
                        </span>
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          gap: 12,
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontWeight: 700, fontSize: 15 }}>{ev.itemName}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            <span className="cat-dot" style={{ background: ev.categoryColor }} />
                            {ev.categoryName}
                          </div>
                        </div>
                        <div className="event-amount">{formatYen(ev.amount)}</div>
                      </div>
                      {ev.memo && (
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{ev.memo}</div>
                      )}
                      {ev.source !== 'actual' && (
                        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => openOverrideModal(ev)}
                          >
                            {ev.source === 'override' ? '上書き編集 / 解除' : 'この月だけ金額調整'}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })
        )}
      </section>

      {/* 特定月手動上書きモーダル */}
      {editingEvent && (
        <div className="modal-backdrop" onClick={() => setEditingEvent(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>
              特定月の予測金額を上書き（{editingEvent.itemName} /{' '}
              {formatYearMonthJa(editingEvent.month)}）
            </h3>
            <form className="form-grid" onSubmit={handleSaveOverride}>
              <div className="field">
                <label htmlFor="ov-amount">この月の見積もり金額（円）</label>
                <input
                  id="ov-amount"
                  type="number"
                  min={0}
                  step={1}
                  required
                  value={overrideAmount}
                  onChange={(e) => setOverrideAmount(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="ov-memo">メモ（任意）</label>
                <input
                  id="ov-memo"
                  type="text"
                  maxLength={300}
                  placeholder="例: 次回は部品交換を見込む"
                  value={overrideMemo}
                  onChange={(e) => setOverrideMemo(e.target.value)}
                />
              </div>
              <div className="modal-actions">
                {editingEvent.source === 'override' && (
                  <button type="button" className="btn btn-danger" onClick={handleResetOverride}>
                    自動予測に戻す
                  </button>
                )}
                <button type="button" className="btn" onClick={() => setEditingEvent(null)}>
                  キャンセル
                </button>
                <button type="submit" className="btn btn-primary">
                  上書き保存
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
