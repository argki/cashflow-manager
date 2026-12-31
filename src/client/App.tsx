/**
 * 収支予測マネージャー メインアプリケーションコンポーネント
 * 上部5タブ構成（ダッシュボード / 年間イベント / 実績入力 / 項目設定 / データ管理）を提供する。
 */
import { BarChart3, CalendarDays, Database, Settings2, Table2 } from 'lucide-react';
import { useState } from 'react';
import type { FiscalYearMode, ForecastYears } from '../shared/types.js';
import { ActualsTab } from './components/ActualsTab.js';
import { DashboardTab } from './components/DashboardTab.js';
import { DataTab } from './components/DataTab.js';
import { EventsTab } from './components/EventsTab.js';
import { ItemsTab } from './components/ItemsTab.js';
import { useCashflowStore } from './useCashflowStore.js';

type TabKey = 'dashboard' | 'events' | 'actuals' | 'items' | 'data';

export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('dashboard');
  const {
    store,
    loading,
    error,
    toast,
    dismissToast,
    reload,
    updateSettings,
    createCategory,
    updateCategory,
    deleteCategory,
    createItem,
    updateItem,
    deleteItem,
    upsertActuals,
    upsertOverride,
    deleteOverride,
    importJson,
  } = useCashflowStore();

  if (loading) {
    return (
      <main className="app-container">
        <section className="card">
          <p className="empty-note">データを読み込んでいます...</p>
        </section>
      </main>
    );
  }

  if (error || !store) {
    return (
      <main className="app-container">
        <section className="card">
          <h2>読み込みエラー</h2>
          <p>{error ?? 'ストアデータを取得できませんでした。'}</p>
          <button type="button" className="btn btn-primary" onClick={() => void reload()}>
            再試行
          </button>
        </section>
      </main>
    );
  }

  const { fiscalYearMode, defaultForecastYears } = store.settings;

  const handleChangeForecastYears = (years: ForecastYears) => {
    void updateSettings({ ...store.settings, defaultForecastYears: years });
  };

  const handleChangeFiscalMode = (mode: FiscalYearMode) => {
    void updateSettings({ ...store.settings, fiscalYearMode: mode });
  };

  return (
    <main className={`app-container${activeTab === 'actuals' ? ' viewport-lock' : ''}`}>
      {/* ヘッダー */}
      <header className="top-header">
        <div className="brand">
          <div className="brand-icon">
            <img
              src="/assets/icon.png"
              alt="収支予測マネージャー"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          </div>
          <div>
            <h1>収支予測マネージャー</h1>
            <p>固定費・光熱費・特別費の将来支出見積もり（完全ローカル保存）</p>
          </div>
        </div>

        <div className="header-controls">
          <div className="control-group">
            <label htmlFor="forecast-years-select">予測期間</label>
            <select
              id="forecast-years-select"
              value={defaultForecastYears}
              onChange={(e) => handleChangeForecastYears(Number(e.target.value) as ForecastYears)}
            >
              <option value={1}>1年先</option>
              <option value={2}>2年先</option>
              <option value={3}>3年先</option>
              <option value={4}>4年先</option>
              <option value={5}>5年先</option>
            </select>
          </div>

          <div className="control-group">
            <label>集計基準</label>
            <div className="segmented">
              <button
                type="button"
                className={fiscalYearMode === 'calendar' ? 'active' : ''}
                onClick={() => handleChangeFiscalMode('calendar')}
              >
                暦年 (1〜12月)
              </button>
              <button
                type="button"
                className={fiscalYearMode === 'fiscal_april' ? 'active' : ''}
                onClick={() => handleChangeFiscalMode('fiscal_april')}
              >
                年度 (4〜3月)
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* 上部5タブ */}
      <nav className="tab-bar" aria-label="メインメニュー">
        <button
          type="button"
          className={`tab-btn ${activeTab === 'dashboard' ? 'active' : ''}`}
          onClick={() => setActiveTab('dashboard')}
        >
          <BarChart3 size={16} /> ダッシュボード
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'actuals' ? 'active' : ''}`}
          onClick={() => setActiveTab('actuals')}
        >
          <Table2 size={16} /> 実績入力
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'events' ? 'active' : ''}`}
          onClick={() => setActiveTab('events')}
        >
          <CalendarDays size={16} /> 年間イベント
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'items' ? 'active' : ''}`}
          onClick={() => setActiveTab('items')}
        >
          <Settings2 size={16} /> 項目設定
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'data' ? 'active' : ''}`}
          onClick={() => setActiveTab('data')}
        >
          <Database size={16} /> データ管理
        </button>
      </nav>

      {/* タブコンテンツ */}
      {activeTab === 'dashboard' && (
        <DashboardTab
          store={store}
          forecastYears={defaultForecastYears}
          fiscalYearMode={fiscalYearMode}
          onNavigateEvents={() => setActiveTab('events')}
        />
      )}
      {activeTab === 'events' && (
        <EventsTab
          store={store}
          forecastYears={defaultForecastYears}
          fiscalYearMode={fiscalYearMode}
          onSaveOverride={upsertOverride}
          onDeleteOverride={deleteOverride}
        />
      )}
      {activeTab === 'actuals' && (
        <ActualsTab
          store={store}
          fiscalYearMode={fiscalYearMode}
          onUpsertActuals={upsertActuals}
          onUpdateItem={updateItem}
        />
      )}
      {activeTab === 'items' && (
        <ItemsTab
          store={store}
          onCreateCategory={createCategory}
          onUpdateCategory={updateCategory}
          onDeleteCategory={deleteCategory}
          onCreateItem={createItem}
          onUpdateItem={updateItem}
          onDeleteItem={deleteItem}
        />
      )}
      {activeTab === 'data' && <DataTab store={store} onImportJson={importJson} />}

      {/* トースト通知 */}
      {toast && (
        <div
          role="status"
          className={`toast toast-${toast.kind}`}
          onClick={dismissToast}
          style={{ cursor: 'pointer' }}
        >
          {toast.text}
        </div>
      )}
    </main>
  );
}
