/**
 * 実績入力タブ
 * 項目×12か月のマトリクス表で過去・当月の実績金額を素早く入力・自動保存できる。
 * - 毎月固定費は設定額があらかじめ入力された状態で表示する。
 * - 固定費を設定額と異なる金額に変更した場合は、今後の固定費設定も変更するか確認ダイアログを表示する。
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
import { formatYearMonthJa, formatYen } from '../format.js';

interface ActualsTabProps {
  store: CashflowStore;
  fiscalYearMode: FiscalYearMode;
  onUpsertActuals: (entries: ActualUpsertInput[], silent?: boolean) => Promise<unknown>;
  onUpdateItem: (id: string, payload: Omit<ExpenseItem, 'id'>) => Promise<unknown>;
}

interface PendingFixedChange {
  item: ExpenseItem;
  month: YearMonth;
  newAmount: number;
}

export function ActualsTab({
  store,
  fiscalYearMode,
  onUpsertActuals,
  onUpdateItem,
}: ActualsTabProps) {
  const currentMonth = useMemo(() => getCurrentYearMonth(), []);
  const [selectedYear, setSelectedYear] = useState<number>(() =>
    getFiscalYearForMonth(currentMonth, fiscalYearMode),
  );
  // 編集中のセル入力値（key: itemId::month）
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  // 編集中の使用量入力値（key: itemId::month）
  const [draftUsageValues, setDraftUsageValues] = useState<Record<string, string>>({});
  // 固定費の設定変更確認ダイアログ用状態
  const [pendingFixedChange, setPendingFixedChange] = useState<PendingFixedChange | null>(null);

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

  const commitCell = async (item: ExpenseItem, month: YearMonth) => {
    const key = `${item.id}::${month}`;
    const raw = draftValues[key];
    if (raw === undefined) return;

    const trimmed = raw.trim();
    const existingActual = index.actualMap.get(key);
    const cell = resolveCellValue(item, month, index);

    // ドラフトを先にクリア
    setDraftValues((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });

    if (trimmed === '') {
      // 既存実績がある場合のみ削除送信
      if (existingActual) {
        await onUpsertActuals([{ itemId: item.id, month, amount: null }], true);
      }
      return;
    }

    const parsed = Number(trimmed.replace(/,/g, ''));
    if (!Number.isInteger(parsed) || parsed < 0) {
      return;
    }

    // 既に同じ実績が入っている場合は何もしない
    if (existingActual && existingActual.amount === parsed) {
      return;
    }

    // 毎月固定費で、あらかじめ表示されていた金額から変更されていない場合は何もしない
    if (item.rule.type === 'fixed_monthly' && !existingActual && parsed === cell.amount) {
      return;
    }

    // 毎月固定費で、設定されている固定費（baseAmount）と異なる金額が入力された場合は確認ダイアログを表示
    if (item.rule.type === 'fixed_monthly' && parsed !== item.baseAmount) {
      setPendingFixedChange({ item, month, newAmount: parsed });
      return;
    }

    await onUpsertActuals([{ itemId: item.id, month, amount: parsed }], true);
  };

  /** 確認ダイアログ: この月だけ実績として保存 */
  const handleApplyMonthOnly = async () => {
    if (!pendingFixedChange) return;
    const { item, month, newAmount } = pendingFixedChange;
    setPendingFixedChange(null);
    await onUpsertActuals([{ itemId: item.id, month, amount: newAmount }], false);
  };

  /** 確認ダイアログ: この月の実績保存＋今後の固定費設定（baseAmount）も更新 */
  const handleApplyMonthAndFixedSetting = async () => {
    if (!pendingFixedChange) return;
    const { item, month, newAmount } = pendingFixedChange;
    setPendingFixedChange(null);
    await onUpsertActuals([{ itemId: item.id, month, amount: newAmount }], true);
    await onUpdateItem(item.id, {
      categoryId: item.categoryId,
      name: item.name,
      rule: item.rule,
      baseAmount: newAmount,
      amountSourceMode: item.amountSourceMode,
      startMonth: item.startMonth,
      endMonth: item.endMonth,
      memo: item.memo,
      sortOrder: item.sortOrder,
      archived: item.archived,
    });
  };

  const commitUsageCell = async (itemId: string, month: YearMonth) => {
    const key = `${itemId}::${month}`;
    const raw = draftUsageValues[key];
    if (raw === undefined) return;

    const trimmed = raw.trim();
    const existingActual = index.actualMap.get(key);

    setDraftUsageValues((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });

    if (!existingActual) return;
    if (trimmed === '') {
      if (existingActual.usage !== undefined) {
        await onUpsertActuals(
          [{ itemId, month, amount: existingActual.amount, usage: null }],
          true,
        );
      }
      return;
    }

    const parsed = Number(trimmed.replace(/,/g, ''));
    if (!Number.isFinite(parsed) || parsed < 0) return;
    if (existingActual.usage === parsed) return;
    await onUpsertActuals([{ itemId, month, amount: existingActual.amount, usage: parsed }], true);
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
  const isFiscal = fiscalYearMode === 'fiscal_april';

  return (
    <>
      <section className="card actuals-card">
        <div className="card-header">
          <div>
            <h2>月次実績入力（{bounds.label}）</h2>
            <p className="card-subtitle">
              毎月固定費は設定額があらかじめ入力済みで表示されます。金額を変更して Enter
              またはフォーカスを外すと保存され、固定費と異なる値の場合は設定変更の確認が表示されます。
            </p>
          </div>
          <div className="toolbar">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setSelectedYear((y) => y - 1)}
            >
              {isFiscal ? '← 前年度' : '← 前年'}
            </button>
            <strong style={{ minWidth: 84, textAlign: 'center' }}>{bounds.label}</strong>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setSelectedYear((y) => y + 1)}
            >
              {isFiscal ? '翌年度 →' : '翌年 →'}
            </button>
          </div>
        </div>

        <div className="matrix-table-wrap">
          <table className="matrix-table">
            <thead>
              <tr>
                <th className="sticky-col">カテゴリ / 項目</th>
                {bounds.months.map((m) => {
                  const isCurrent = m === currentMonth;
                  return (
                    <th key={m} className={isCurrent ? 'current-month-col' : undefined}>
                      <div>{Number(m.slice(5, 7))}月</div>
                      {isCurrent && <span className="current-month-pill">当月</span>}
                    </th>
                  );
                })}
                <th>{isFiscal ? '年度合計' : '年間合計'}</th>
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
                      const isFixedMonthly = item.rule.type === 'fixed_monthly';

                      return (
                        <tr key={item.id}>
                          <td className="sticky-col">{item.name}</td>
                          {bounds.months.map((m) => {
                            const key = `${item.id}::${m}`;
                            const cell = resolveCellValue(item, m, index, currentMonth);
                            rowTotal += cell.amount;

                            const actual = index.actualMap.get(key);
                            // 毎月固定費は有効期間内であれば設定額をあらかじめ入力済みとして表示
                            const prefillFixed =
                              isFixedMonthly && cell.source !== 'none' && cell.amount > 0;
                            const displayValue =
                              draftValues[key] !== undefined
                                ? draftValues[key]
                                : actual
                                  ? String(actual.amount)
                                  : prefillFixed
                                    ? String(cell.amount)
                                    : '';
                            const placeholder =
                              !actual && !prefillFixed && cell.amount > 0
                                ? String(cell.amount)
                                : '0';

                            const inputClass =
                              cell.source === 'actual'
                                ? 'matrix-input has-actual'
                                : cell.source === 'override'
                                  ? 'matrix-input has-override'
                                  : 'matrix-input';

                            const isUsageBased =
                              item.rule.type === 'seasonal_monthly' &&
                              item.rule.pricingMode === 'usage_x_rate';
                            const usageUnit =
                              item.rule.type === 'seasonal_monthly' ? (item.rule.unit ?? '') : '';
                            const usageDisplayValue =
                              draftUsageValues[key] !== undefined
                                ? draftUsageValues[key]
                                : actual?.usage !== undefined
                                  ? String(actual.usage)
                                  : '';

                            const isCurrent = m === currentMonth;
                            return (
                              <td
                                key={m}
                                className={`matrix-cell${isCurrent ? ' current-month-col' : ''}`}
                              >
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  className={inputClass}
                                  aria-label={`${item.name} ${m} 金額`}
                                  value={displayValue}
                                  placeholder={placeholder}
                                  onChange={(e) =>
                                    setDraftValues((prev) => ({
                                      ...prev,
                                      [key]: e.target.value,
                                    }))
                                  }
                                  onBlur={() => void commitCell(item, m)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.currentTarget.blur();
                                    }
                                  }}
                                />
                                {isUsageBased && (
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    className="matrix-input"
                                    style={{
                                      fontSize: 10,
                                      color: 'var(--text-muted)',
                                      padding: '1px 5px',
                                    }}
                                    aria-label={`${item.name} ${m} 使用量`}
                                    title={`使用量 (${usageUnit || '単位'})`}
                                    value={usageDisplayValue}
                                    placeholder={usageUnit ? `量(${usageUnit})` : '使用量'}
                                    disabled={!actual}
                                    onChange={(e) =>
                                      setDraftUsageValues((prev) => ({
                                        ...prev,
                                        [key]: e.target.value,
                                      }))
                                    }
                                    onBlur={() => void commitUsageCell(item.id, m)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.currentTarget.blur();
                                      }
                                    }}
                                  />
                                )}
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
                {monthTotals.map((total, idx) => {
                  const m = bounds.months[idx];
                  const isCurrent = m === currentMonth;
                  return (
                    <td key={m} className={`num${isCurrent ? ' current-month-col' : ''}`}>
                      {formatYen(total)}
                    </td>
                  );
                })}
                <td className="num">{formatYen(grandTotal)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* 固定費の設定変更確認ダイアログ */}
      {pendingFixedChange && (
        <div className="modal-backdrop" onClick={() => setPendingFixedChange(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>固定費の設定も変更しますか？</h3>
            <p style={{ margin: '0 0 12px', fontSize: 14 }}>
              <strong>{pendingFixedChange.item.name}</strong>（
              {formatYearMonthJa(pendingFixedChange.month)}）に、現在の固定費設定（
              <strong>{formatYen(pendingFixedChange.item.baseAmount)}</strong>）とは異なる金額（
              <strong>{formatYen(pendingFixedChange.newAmount)}</strong>）が入力されました。
            </p>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
              今後の予測に使う固定費の基準金額も {formatYen(pendingFixedChange.newAmount)}{' '}
              に変更しますか？
            </p>
            <div className="modal-actions">
              <button type="button" className="btn" onClick={() => setPendingFixedChange(null)}>
                キャンセル
              </button>
              <button type="button" className="btn" onClick={() => void handleApplyMonthOnly()}>
                この月だけ変更
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleApplyMonthAndFixedSetting()}
              >
                今後の固定費設定も変更
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
