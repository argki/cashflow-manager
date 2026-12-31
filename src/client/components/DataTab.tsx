/**
 * データ管理タブ
 * JSON バックアップ／復元、UTF-8 BOM 付き CSV エクスポート、ローカル保存ステータスを提供する。
 */
import { useState } from 'react';
import { getCurrentYearMonth } from '../../shared/domain/yearMonth.js';
import type { CashflowStore } from '../../shared/types.js';
import { api } from '../api.js';

interface DataTabProps {
  store: CashflowStore;
  onImportJson: (jsonText: string) => Promise<unknown>;
}

interface PendingImport {
  fileName: string;
  jsonText: string;
  categoriesCount: number;
  itemsCount: number;
  actualsCount: number;
  overridesCount: number;
}

export function DataTab({ store, onImportJson }: DataTabProps) {
  const [csvStartMonth, setCsvStartMonth] = useState(() => getCurrentYearMonth());
  const [csvMonths, setCsvMonths] = useState(36);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<CashflowStore>;
      if (
        !parsed ||
        !Array.isArray(parsed.categories) ||
        !Array.isArray(parsed.items) ||
        !Array.isArray(parsed.actuals)
      ) {
        setImportError('選択されたファイルは有効なバックアップ JSON 形式ではありません。');
        return;
      }
      setPendingImport({
        fileName: file.name,
        jsonText: text,
        categoriesCount: parsed.categories.length,
        itemsCount: parsed.items.length,
        actualsCount: parsed.actuals.length,
        overridesCount: Array.isArray(parsed.overrides) ? parsed.overrides.length : 0,
      });
    } catch {
      setImportError('JSON の読み込みに失敗しました。ファイル形式を確認してください。');
    } finally {
      e.target.value = '';
    }
  };

  const confirmImport = async () => {
    if (!pendingImport) return;
    await onImportJson(pendingImport.jsonText);
    setPendingImport(null);
  };

  return (
    <div>
      {/* ローカル動作ステータス */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2>完全ローカル保存ステータス</h2>
            <p className="card-subtitle">
              すべての家計データは外部へ一切送信されず、ホスト側の{' '}
              <code>./data/cashflow-store.json</code> に直接保存されます。
            </p>
          </div>
          <span className="badge badge-actual">ローカル完結（127.0.0.1:3458）</span>
        </div>

        <div className="kpi-grid" style={{ marginBottom: 0 }}>
          <div className="kpi-card">
            <div className="kpi-label">登録カテゴリ数</div>
            <div className="kpi-value">{store.categories.length}</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">登録支出項目数</div>
            <div className="kpi-value">{store.items.length}</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">入力済み実績件数</div>
            <div className="kpi-value">{store.actuals.length}</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">最終更新日時</div>
            <div style={{ fontSize: 14, fontWeight: 700, marginTop: 8 }}>
              {new Date(store.updatedAt).toLocaleString('ja-JP')}
            </div>
          </div>
        </div>
      </section>

      {/* JSON バックアップ・復元 */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2>JSON バックアップ / 復元</h2>
            <p className="card-subtitle">
              PC 移行や万が一の備えとして、全データ（カテゴリ・項目・実績・上書き・設定）を JSON
              ファイルで保存・復元できます。
            </p>
          </div>
        </div>

        <div className="toolbar">
          <a className="btn btn-primary" href={api.getExportJsonUrl()} download>
            JSON バックアップをダウンロード
          </a>
          <label className="btn" style={{ cursor: 'pointer' }}>
            JSON ファイルから復元
            <input
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={(e) => void handleFileChange(e)}
            />
          </label>
        </div>

        {importError && (
          <p style={{ color: 'var(--danger)', fontSize: 13, marginTop: 10 }}>{importError}</p>
        )}

        {pendingImport && (
          <div
            style={{
              marginTop: 14,
              padding: 14,
              borderRadius: 10,
              background: 'var(--warn-soft)',
              border: '1px solid #fcd34d',
            }}
          >
            <strong>復元確認: {pendingImport.fileName}</strong>
            <p style={{ margin: '6px 0 10px', fontSize: 13 }}>
              カテゴリ {pendingImport.categoriesCount} 件 / 項目 {pendingImport.itemsCount} 件 /
              実績 {pendingImport.actualsCount} 件 / 手動上書き {pendingImport.overridesCount}{' '}
              件で現在のデータを上書き復元します。よろしいですか？
            </p>
            <div className="toolbar">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void confirmImport()}
              >
                この内容で復元する
              </button>
              <button type="button" className="btn btn-sm" onClick={() => setPendingImport(null)}>
                キャンセル
              </button>
            </div>
          </div>
        )}
      </section>

      {/* CSV エクスポート */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2>CSV エクスポート</h2>
            <p className="card-subtitle">
              指定期間の月別実績・予測一覧を Excel でも文字化けしない UTF-8 BOM 付き CSV
              で出力します。
            </p>
          </div>
        </div>

        <div className="toolbar">
          <div className="field">
            <label htmlFor="csv-start">開始年月</label>
            <input
              id="csv-start"
              type="month"
              value={csvStartMonth}
              onChange={(e) => setCsvStartMonth(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="csv-months">出力期間</label>
            <select
              id="csv-months"
              value={csvMonths}
              onChange={(e) => setCsvMonths(Number(e.target.value))}
            >
              <option value={12}>12か月（1年）</option>
              <option value={24}>24か月（2年）</option>
              <option value={36}>36か月（3年）</option>
              <option value={60}>60か月（5年）</option>
            </select>
          </div>
          <div style={{ alignSelf: 'flex-end' }}>
            <a
              className="btn btn-primary"
              href={api.getExportCsvUrl(csvStartMonth, csvMonths)}
              download
            >
              CSV をダウンロード
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
