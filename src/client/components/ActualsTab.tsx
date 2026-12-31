/**
 * 実績入力タブ
 * 項目×12か月のマトリクス表で過去・当月の実績金額を素早く入力・自動保存できる。
 * 未入力セルには自動予測値をプレースホルダ表示する。
 */
import { Fragment, useMemo, useState } from 'react';
import { buildForecastIndex, resolveCellValue } from '../../shared/domain/forecast.js';
import {
  getCurrentYearMonth,
  getFiscalYearBounds,
  getFiscalYearForMonth,
} from '../../shared/domain/yearMonth.js';
import type {
  ActualUpsertInput,
  CashflowStore,
  ExpenseItem,
  FiscalYearMode,
  YearMonth,
} from '../../shared/types.js';
import { formatYen } from '../format.js';

interface ActualsTabProps {
  store: CashflowStore;
  fiscalYearMode: FiscalYearMode;
  onUpsertActuals: (entries: ActualUpsertInput[], silent?: boolean) => Promise<unknown>;
}

export function ActualsTab({ store, fiscalYearMode, onUpsertActuals }: ActualsTabProps) {
  const currentMonth = useMemo(() => getCurrentYearMonth(), []);
  const [selectedYear, setSelectedYear] = useState<number>(() =>
    getFiscalYearForMonth(currentMonth, fiscalYearMode),
  );
  // 編集中のセル入力値（key: itemId::month）
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});

  const bounds = useMemo(
    () => getFiscalYearBounds(selectedYear, fiscalYearMode),
    [selectedYear, fiscalYearMode],
  );
  const index = useMemo(() => buildForecastIndex(store), [store]);

  const activeCategories = useMemo(
    () => store.categories.filter((c) => !c.archived).sort((a, b) => a.sortOrder - b.sortOrder),
    [store.categories],
  );

  const itemsByCategory = useMemo(() => {
    const map = new Map<string, ExpenseItem[]>();
    for (const item of store.items) {
      if (item.archived) continue;
      const list = map.get(item.categoryId);
      if (list) list.push(item);
      else map.set(item.categoryId, [item]);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.sortOrder - b.sortOrder);
    }
    return map;
  }, [store.items]);

  const commitCell = async (itemId: string, month: YearMonth) => {
    const key = `${itemId}::${month}`;
    const raw = draftValues[key];
    if (raw === undefined) return;

    const trimmed = raw.trim();
    const existingActual = index.actualMap.get(key);

    // ドラフトを先にクリア
    setDraftValues((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });

    if (trimmed === '') {
      // 既存実績がある場合のみ削除送信
      if (existingActual) {
        await onUpsertActuals([{ itemId, month, amount: null }], true);
      }
      return;
    }

    const parsed = Number(trimmed.replace(/,/g, ''));
    if (!Number.isInteger(parsed) || parsed < 0) {
      return;
    }
    if (existingActual && existingActual.amount === parsed) {
      return;
    }
    await onUpsertActuals([{ itemId, month, amount: parsed }], true);
  };

  // 月別合計と年間合計を計算
  const monthTotals = useMemo(() => {
    return bounds.months.map((m) => {
      let sum = 0;
      for (const item of store.items) {
        if (item.archived) continue;
        sum += resolveCellValue(item, m, index).amount;
      }
      return sum;
    });
  }, [bounds.months, store.items, index]);

  const grandTotal = monthTotals.reduce((a, b) => a + b, 0);

  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h2>月次実績入力（{bounds.label}）</h2>
          <p className="card-subtitle">
            セルに金額を入力して Enter
            またはフォーカスを外すと自動保存されます。空欄にすると実績を削除し自動予測に戻ります。薄い数字は予測値です。
          </p>
        </div>
        <div className="toolbar">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setSelectedYear((y) => y - 1)}
          >
            ← 前年
          </button>
          <strong style={{ minWidth: 84, textAlign: 'center' }}>{bounds.label}</strong>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setSelectedYear((y) => y + 1)}
          >
            翌年 →
          </button>
        </div>
      </div>

      <div className="table-wrap">
        <table className="matrix-table">
          <thead>
            <tr>
              <th className="sticky-col">カテゴリ / 項目</th>
              {bounds.months.map((m) => (
                <th key={m}>
                  {Number(m.slice(5, 7))}月
                  {m === currentMonth && (
                    <div style={{ fontSize: 10, color: 'var(--primary)' }}>当月</div>
                  )}
                </th>
              ))}
              <th>年間合計</th>
            </tr>
          </thead>
          <tbody>
            {activeCategories.map((cat) => {
              const catItems = itemsByCategory.get(cat.id) ?? [];
              if (catItems.length === 0) return null;
              return (
                <Fragment key={cat.id}>
                  <tr className="category-group-row">
                    <td colSpan={bounds.months.length + 2}>
                      <span className="cat-dot" style={{ background: cat.color }} />
                      {cat.name}
                    </td>
                  </tr>
                  {catItems.map((item) => {
                    let rowTotal = 0;
                    return (
                      <tr key={item.id}>
                        <td className="sticky-col">{item.name}</td>
                        {bounds.months.map((m) => {
                          const key = `${item.id}::${m}`;
                          const cell = resolveCellValue(item, m, index);
                          rowTotal += cell.amount;

                          const actual = index.actualMap.get(key);
                          const displayValue =
                            draftValues[key] !== undefined
                              ? draftValues[key]
                              : actual
                                ? String(actual.amount)
                                : '';
                          const placeholder =
                            !actual && cell.amount > 0 ? String(cell.amount) : '0';

                          const inputClass =
                            cell.source === 'actual'
                              ? 'matrix-input has-actual'
                              : cell.source === 'override'
                                ? 'matrix-input has-override'
                                : 'matrix-input';

                          return (
                            <td key={m} className="matrix-cell">
                              <input
                                type="text"
                                inputMode="numeric"
                                className={inputClass}
                                aria-label={`${item.name} ${m}`}
                                value={displayValue}
                                placeholder={placeholder}
                                onChange={(e) =>
                                  setDraftValues((prev) => ({
                                    ...prev,
                                    [key]: e.target.value,
                                  }))
                                }
                                onBlur={() => void commitCell(item.id, m)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.currentTarget.blur();
                                  }
                                }}
                              />
                            </td>
                          );
                        })}
                        <td className="num" style={{ fontWeight: 700, paddingRight: 8 }}>
                          {formatYen(rowTotal)}
                        </td>
                      </tr>
                    );
                  })}
                </Fragment>
              );
            })}
            <tr className="total-row">
              <td className="sticky-col">月別合計</td>
              {monthTotals.map((total, idx) => (
                <td key={bounds.months[idx]} className="num">
                  {formatYen(total)}
                </td>
              ))}
              <td className="num">{formatYen(grandTotal)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
