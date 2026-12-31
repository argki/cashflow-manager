/**
 * 項目設定タブ
 * 2階層（カテゴリ管理＋支出項目管理）の追加・編集・周期ルール設定・アーカイブ切替を提供する。
 */
import { useMemo, useState } from 'react';
import { getCurrentYearMonth } from '../../shared/domain/yearMonth.js';
import type {
  AmountSourceMode,
  CashflowStore,
  Category,
  ExpenseItem,
  ForecastRule,
  SeasonalParity,
} from '../../shared/types.js';
import { formatRuleSummary, formatYen } from '../format.js';

interface ItemsTabProps {
  store: CashflowStore;
  onCreateCategory: (payload: Omit<Category, 'id' | 'sortOrder'>) => Promise<unknown>;
  onUpdateCategory: (id: string, payload: Omit<Category, 'id'>) => Promise<unknown>;
  onDeleteCategory: (id: string) => Promise<unknown>;
  onCreateItem: (payload: Omit<ExpenseItem, 'id' | 'sortOrder'>) => Promise<unknown>;
  onUpdateItem: (id: string, payload: Omit<ExpenseItem, 'id'>) => Promise<unknown>;
  onDeleteItem: (id: string) => Promise<unknown>;
}

interface ItemFormState {
  id: string | null;
  categoryId: string;
  name: string;
  ruleType: ForecastRule['type'];
  seasonalParity: SeasonalParity;
  annualMonths: number[];
  anchorMonth: string;
  intervalMonths: number;
  baseAmount: string;
  amountSourceMode: AmountSourceMode;
  startMonth: string;
  endMonth: string;
  includeInReserve: boolean;
  memo: string;
  archived: boolean;
  sortOrder: number;
}

const ALL_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export function ItemsTab({
  store,
  onCreateCategory,
  onUpdateCategory,
  onDeleteCategory,
  onCreateItem,
  onUpdateItem,
  onDeleteItem,
}: ItemsTabProps) {
  const [showArchived, setShowArchived] = useState(false);
  const [showCategoryPanel, setShowCategoryPanel] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState('#0f766e');
  const [formState, setFormState] = useState<ItemFormState | null>(null);

  const categoryMap = useMemo(
    () => new Map(store.categories.map((c) => [c.id, c])),
    [store.categories],
  );

  const visibleItems = useMemo(
    () =>
      store.items
        .filter((i) => showArchived || !i.archived)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [store.items, showArchived],
  );

  const openNewItemModal = () => {
    const defaultCat =
      store.categories.find((c) => !c.archived)?.id ?? store.categories[0]?.id ?? '';
    setFormState({
      id: null,
      categoryId: defaultCat,
      name: '',
      ruleType: 'fixed_monthly',
      seasonalParity: 'all',
      annualMonths: [5],
      anchorMonth: getCurrentYearMonth(),
      intervalMonths: 24,
      baseAmount: '0',
      amountSourceMode: 'latest_actual_or_base',
      startMonth: '',
      endMonth: '',
      includeInReserve: false,
      memo: '',
      archived: false,
      sortOrder: store.items.length + 1,
    });
  };

  const openEditItemModal = (item: ExpenseItem) => {
    setFormState({
      id: item.id,
      categoryId: item.categoryId,
      name: item.name,
      ruleType: item.rule.type,
      seasonalParity: item.rule.type === 'seasonal_monthly' ? item.rule.parity : 'all',
      annualMonths: item.rule.type === 'annual_scheduled' ? [...item.rule.months] : [5],
      anchorMonth:
        item.rule.type === 'multi_year_cycle' ? item.rule.anchorMonth : getCurrentYearMonth(),
      intervalMonths: item.rule.type === 'multi_year_cycle' ? item.rule.intervalMonths : 24,
      baseAmount: String(item.baseAmount),
      amountSourceMode: item.amountSourceMode,
      startMonth: item.startMonth ?? '',
      endMonth: item.endMonth ?? '',
      includeInReserve: item.includeInReserve,
      memo: item.memo,
      archived: item.archived,
      sortOrder: item.sortOrder,
    });
  };

  const toggleAnnualMonth = (m: number) => {
    if (!formState) return;
    const exists = formState.annualMonths.includes(m);
    const next = exists
      ? formState.annualMonths.filter((x) => x !== m)
      : [...formState.annualMonths, m].sort((a, b) => a - b);
    if (next.length === 0) return;
    setFormState({ ...formState, annualMonths: next });
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState) return;

    let rule: ForecastRule;
    switch (formState.ruleType) {
      case 'fixed_monthly':
        rule = { type: 'fixed_monthly' };
        break;
      case 'seasonal_monthly':
        rule = { type: 'seasonal_monthly', parity: formState.seasonalParity };
        break;
      case 'annual_scheduled':
        rule = { type: 'annual_scheduled', months: formState.annualMonths };
        break;
      case 'multi_year_cycle':
        rule = {
          type: 'multi_year_cycle',
          anchorMonth: formState.anchorMonth,
          intervalMonths: Number(formState.intervalMonths),
        };
        break;
    }

    const basePayload = {
      categoryId: formState.categoryId,
      name: formState.name.trim(),
      rule,
      baseAmount: Number(formState.baseAmount) || 0,
      amountSourceMode: formState.amountSourceMode,
      startMonth: formState.startMonth.trim() || null,
      endMonth: formState.endMonth.trim() || null,
      includeInReserve: formState.includeInReserve,
      memo: formState.memo.trim(),
      archived: formState.archived,
    };

    if (formState.id) {
      await onUpdateItem(formState.id, { ...basePayload, sortOrder: formState.sortOrder });
    } else {
      await onCreateItem(basePayload);
    }
    setFormState(null);
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    await onCreateCategory({
      name: newCatName.trim(),
      color: newCatColor,
      archived: false,
    });
    setNewCatName('');
  };

  return (
    <div>
      {/* カテゴリ管理セクション（折りたたみ可） */}
      <section className="card">
        <div className="card-header" style={{ marginBottom: showCategoryPanel ? 14 : 0 }}>
          <div>
            <h2>カテゴリ管理（{store.categories.length} 件）</h2>
            <p className="card-subtitle">支出項目の大分類とグラフの色をカスタマイズできます。</p>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowCategoryPanel((v) => !v)}
          >
            {showCategoryPanel ? '閉じる' : 'カテゴリを編集'}
          </button>
        </div>

        {showCategoryPanel && (
          <div>
            <form
              onSubmit={handleAddCategory}
              style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}
            >
              <input
                type="text"
                placeholder="新しいカテゴリ名"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                required
                style={{
                  border: '1px solid var(--border-strong)',
                  borderRadius: 8,
                  padding: '7px 10px',
                  fontSize: 13,
                }}
              />
              <input
                type="color"
                aria-label="カテゴリ色"
                value={newCatColor}
                onChange={(e) => setNewCatColor(e.target.value)}
                style={{
                  width: 42,
                  height: 34,
                  border: '1px solid var(--border-strong)',
                  borderRadius: 6,
                }}
              />
              <button type="submit" className="btn btn-primary btn-sm">
                カテゴリ追加
              </button>
            </form>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>カテゴリ名</th>
                    <th>状態</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {store.categories.map((cat) => (
                    <tr key={cat.id} className={cat.archived ? 'archived-row' : ''}>
                      <td>
                        <span className="cat-dot" style={{ background: cat.color }} />
                        <strong>{cat.name}</strong>
                      </td>
                      <td>
                        <span className={`badge ${cat.archived ? 'badge-muted' : 'badge-actual'}`}>
                          {cat.archived ? 'アーカイブ' : '有効'}
                        </span>
                      </td>
                      <td>
                        <div className="toolbar">
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() =>
                              void onUpdateCategory(cat.id, {
                                name: cat.name,
                                color: cat.color,
                                sortOrder: cat.sortOrder,
                                archived: !cat.archived,
                              })
                            }
                          >
                            {cat.archived ? '有効化' : 'アーカイブ'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            onClick={() => {
                              if (window.confirm(`カテゴリ「${cat.name}」を削除しますか？`)) {
                                void onDeleteCategory(cat.id);
                              }
                            }}
                          >
                            削除
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* 支出項目一覧 */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2>支出項目一覧</h2>
            <p className="card-subtitle">
              各支出項目の予測ルール・基準金額・完済月・積立対象フラグを設定します。
            </p>
          </div>
          <div className="toolbar">
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
              />
              アーカイブ済みを表示
            </label>
            <button type="button" className="btn btn-primary" onClick={openNewItemModal}>
              + 支出項目を追加
            </button>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>項目名</th>
                <th>カテゴリ</th>
                <th>予測ルール</th>
                <th className="num">基準金額</th>
                <th>期間</th>
                <th>積立</th>
                <th>メモ</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {visibleItems.map((item) => {
                const cat = categoryMap.get(item.categoryId);
                return (
                  <tr key={item.id} className={item.archived ? 'archived-row' : ''}>
                    <td>
                      <strong>{item.name}</strong>
                      {item.archived && (
                        <span className="badge badge-muted" style={{ marginLeft: 6 }}>
                          アーカイブ
                        </span>
                      )}
                    </td>
                    <td>
                      <span className="cat-dot" style={{ background: cat?.color ?? '#64748b' }} />
                      {cat?.name ?? '未分類'}
                    </td>
                    <td>{formatRuleSummary(item.rule)}</td>
                    <td className="num">{formatYen(item.baseAmount)}</td>
                    <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {item.startMonth || item.endMonth
                        ? `${item.startMonth ?? '指定なし'} 〜 ${item.endMonth ?? '継続'}`
                        : '継続'}
                    </td>
                    <td>{item.includeInReserve ? '対象' : '—'}</td>
                    <td style={{ fontSize: 12, color: 'var(--text-muted)', maxWidth: 180 }}>
                      {item.memo || '—'}
                    </td>
                    <td>
                      <div className="toolbar">
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => openEditItemModal(item)}
                        >
                          編集
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() => {
                            if (
                              window.confirm(
                                `支出項目「${item.name}」と紐づく実績・上書きをすべて削除しますか？\n（過去実績を残したい場合は「編集」からアーカイブを選択してください）`,
                              )
                            ) {
                              void onDeleteItem(item.id);
                            }
                          }}
                        >
                          削除
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 項目追加・編集モーダル */}
      {formState && (
        <div className="modal-backdrop" onClick={() => setFormState(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>{formState.id ? '支出項目を編集' : '支出項目を追加'}</h3>
            <form className="form-grid" onSubmit={handleSaveItem}>
              <div className="form-row-2">
                <div className="field">
                  <label htmlFor="item-name">項目名</label>
                  <input
                    id="item-name"
                    type="text"
                    required
                    maxLength={80}
                    value={formState.name}
                    onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label htmlFor="item-cat">カテゴリ</label>
                  <select
                    id="item-cat"
                    value={formState.categoryId}
                    onChange={(e) => setFormState({ ...formState, categoryId: e.target.value })}
                  >
                    {store.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field">
                <label htmlFor="item-rule">予測ルール</label>
                <select
                  id="item-rule"
                  value={formState.ruleType}
                  onChange={(e) => {
                    const nextType = e.target.value as ForecastRule['type'];
                    const defaultReserve =
                      nextType === 'annual_scheduled' || nextType === 'multi_year_cycle';
                    setFormState({
                      ...formState,
                      ruleType: nextType,
                      includeInReserve: formState.id ? formState.includeInReserve : defaultReserve,
                    });
                  }}
                >
                  <option value="fixed_monthly">
                    毎月固定（携帯・ネット・ローン・月払保険など）
                  </option>
                  <option value="seasonal_monthly">
                    季節変動・過去同月ベース（電気・ガス・水道など）
                  </option>
                  <option value="annual_scheduled">
                    年次・定期（自動車税・固定資産税・年払保険など）
                  </option>
                  <option value="multi_year_cycle">
                    数年周期（車検・タイヤ交換・家電買替など）
                  </option>
                </select>
              </div>

              {formState.ruleType === 'seasonal_monthly' && (
                <div className="field">
                  <label htmlFor="item-parity">請求間隔</label>
                  <select
                    id="item-parity"
                    value={formState.seasonalParity}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        seasonalParity: e.target.value as SeasonalParity,
                      })
                    }
                  >
                    <option value="all">毎月</option>
                    <option value="even">偶数月のみ（2・4・6・8・10・12月）</option>
                    <option value="odd">奇数月のみ（1・3・5・7・9・11月）</option>
                  </select>
                </div>
              )}

              {formState.ruleType === 'annual_scheduled' && (
                <div className="field">
                  <label>発生月（複数選択可）</label>
                  <div className="month-picker">
                    {ALL_MONTHS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={`month-chip ${formState.annualMonths.includes(m) ? 'selected' : ''}`}
                        onClick={() => toggleAnnualMonth(m)}
                      >
                        {m}月
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {formState.ruleType === 'multi_year_cycle' && (
                <div className="form-row-2">
                  <div className="field">
                    <label htmlFor="item-anchor">基準年月（前回実施または次回予定）</label>
                    <input
                      id="item-anchor"
                      type="month"
                      required
                      value={formState.anchorMonth}
                      onChange={(e) => setFormState({ ...formState, anchorMonth: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="item-interval">周期（か月単位）</label>
                    <input
                      id="item-interval"
                      type="number"
                      min={12}
                      max={120}
                      step={1}
                      required
                      value={formState.intervalMonths}
                      onChange={(e) =>
                        setFormState({ ...formState, intervalMonths: Number(e.target.value) })
                      }
                    />
                  </div>
                </div>
              )}

              <div className="form-row-2">
                <div className="field">
                  <label htmlFor="item-amount">1回あたり基準金額（円）</label>
                  <input
                    id="item-amount"
                    type="number"
                    min={0}
                    step={1}
                    required
                    value={formState.baseAmount}
                    onChange={(e) => setFormState({ ...formState, baseAmount: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label htmlFor="item-source-mode">自動予測の金額ベース</label>
                  <select
                    id="item-source-mode"
                    value={formState.amountSourceMode}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        amountSourceMode: e.target.value as AmountSourceMode,
                      })
                    }
                  >
                    <option value="latest_actual_or_base">
                      直近実績を自動採用（未入力時は基準金額）
                    </option>
                    <option value="always_base">常に基準金額を使用</option>
                  </select>
                </div>
              </div>

              <div className="form-row-2">
                <div className="field">
                  <label htmlFor="item-start">開始年月（任意）</label>
                  <input
                    id="item-start"
                    type="month"
                    value={formState.startMonth}
                    onChange={(e) => setFormState({ ...formState, startMonth: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label htmlFor="item-end">終了年月・完済月（任意）</label>
                  <input
                    id="item-end"
                    type="month"
                    value={formState.endMonth}
                    onChange={(e) => setFormState({ ...formState, endMonth: e.target.value })}
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="item-memo">メモ（契約更新月・支払メモなど任意）</label>
                <textarea
                  id="item-memo"
                  rows={2}
                  maxLength={500}
                  value={formState.memo}
                  onChange={(e) => setFormState({ ...formState, memo: e.target.value })}
                />
              </div>

              <div className="toolbar">
                <label
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}
                >
                  <input
                    type="checkbox"
                    checked={formState.includeInReserve}
                    onChange={(e) =>
                      setFormState({ ...formState, includeInReserve: e.target.checked })
                    }
                  />
                  特別費の「毎月積立目安」に含める
                </label>

                {formState.id && (
                  <label
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}
                  >
                    <input
                      type="checkbox"
                      checked={formState.archived}
                      onChange={(e) => setFormState({ ...formState, archived: e.target.checked })}
                    />
                    アーカイブ（今後の予測から除外し過去実績のみ保持）
                  </label>
                )}
              </div>

              <div className="modal-actions">
                <button type="button" className="btn" onClick={() => setFormState(null)}>
                  キャンセル
                </button>
                <button type="submit" className="btn btn-primary">
                  保存する
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
