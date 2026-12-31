/**
 * 収支予測マネージャー（cashflow-manager）共通型定義
 * フロントエンド・バックエンド・ドメインロジックで共有するデータ構造を定義する。
 */

/** 年月を表す文字列型（例: "2026-05"） */
export type YearMonth = string;

/** 金額（日本円、0以上の整数） */
export type AmountYen = number;

/** エンティティ識別子 */
export type EntityId = string;

/** ヘルスチェック応答 */
export interface HealthResponse {
  ok: true;
  timestamp: string;
  startedAt: string;
}

/** 年間集計の基準（暦年: 1〜12月 / 年度: 4〜翌3月） */
export type FiscalYearMode = 'calendar' | 'fiscal_april';

/** 予測表示年数（1〜5年） */
export type ForecastYears = 1 | 2 | 3 | 4 | 5;

/** アプリ全体設定 */
export interface AppSettings {
  fiscalYearMode: FiscalYearMode;
  defaultForecastYears: ForecastYears;
}

/** 支出カテゴリ（大分類） */
export interface Category {
  id: EntityId;
  name: string;
  color: string;
  sortOrder: number;
  archived: boolean;
}

/** 隔月請求のパターン */
export type SeasonalParity = 'all' | 'even' | 'odd';

/** 季節変動項目の予測計算方式 */
export type SeasonalPricingMode = 'amount_average' | 'usage_x_rate';

/** 支出項目の予測ルール（判別共用体） */
export type ForecastRule =
  | {
      type: 'fixed_monthly';
    }
  | {
      type: 'seasonal_monthly';
      parity: SeasonalParity;
      /** 予測計算方式（未指定時は amount_average） */
      pricingMode?: SeasonalPricingMode;
      /** 使用量単位ラベル（例: 'kWh', '㎥'） */
      unit?: string;
      /** 1請求あたり基本料金（円） */
      basicFee?: AmountYen;
      /** 従量単価（円/単位、小数可。未設定または0のときは直近実績から自動推定） */
      unitPrice?: number;
      /** 同月平均に参照する直近年数（null または未指定は全期間） */
      lookbackYears?: number | null;
    }
  | {
      type: 'annual_scheduled';
      /** 発生月（1〜12 の昇順・重複なし） */
      months: number[];
    }
  | {
      type: 'multi_year_cycle';
      /** 基準年月（前回実施月または次回予定月） */
      anchorMonth: YearMonth;
      /** 周期（月数、12〜120 の整数。例: 車検=24、タイヤ交換=48） */
      intervalMonths: number;
    };

/** 自動予測時の金額参照モード */
export type AmountSourceMode = 'latest_actual_or_base' | 'always_base';

/** 支出項目（個別項目） */
export interface ExpenseItem {
  id: EntityId;
  categoryId: EntityId;
  name: string;
  rule: ForecastRule;
  /** 見積もり基準金額（円） */
  baseAmount: AmountYen;
  amountSourceMode: AmountSourceMode;
  /** 発生開始年月（null は制限なし） */
  startMonth: YearMonth | null;
  /** 発生終了年月・完済月（null は制限なし、指定月を含む） */
  endMonth: YearMonth | null;
  /** 契約更新月や支払メモ等の任意メモ */
  memo: string;
  sortOrder: number;
  archived: boolean;
}

/** 月次実績レコード（一意キー: itemId + month） */
export interface MonthlyActual {
  itemId: EntityId;
  month: YearMonth;
  amount: AmountYen;
  /** 任意の使用量（光熱費の kWh / ㎥ など、0以上の数値） */
  usage?: number;
  memo?: string;
}

/** 特定将来月の予測値手動上書きレコード（一意キー: itemId + month） */
export interface ForecastOverride {
  itemId: EntityId;
  month: YearMonth;
  amount: AmountYen;
  memo?: string;
}

/** ローカル JSON 永続化のルートストア構造 */
export interface CashflowStore {
  schemaVersion: number;
  updatedAt: string;
  settings: AppSettings;
  categories: Category[];
  items: ExpenseItem[];
  actuals: MonthlyActual[];
  overrides: ForecastOverride[];
}

/** 月次セルの値由来 */
export type CellValueSource = 'actual' | 'override' | 'forecast' | 'none';

/** 項目×対象月の算出結果 */
export interface ResolvedCellValue {
  itemId: EntityId;
  categoryId: EntityId;
  month: YearMonth;
  amount: AmountYen;
  source: CellValueSource;
  /** 実績または上書きのメモ（存在する場合） */
  memo?: string;
}

/** 月別集計行 */
export interface MonthlySummary {
  month: YearMonth;
  totalAmount: AmountYen;
  actualAmount: AmountYen;
  forecastAmount: AmountYen;
  /** その月に1件でも実績が存在するか（将来月の純粋予測と視覚区別するため） */
  hasActual: boolean;
  byCategory: Record<EntityId, AmountYen>;
  actualByCategory: Record<EntityId, AmountYen>;
  forecastByCategory: Record<EntityId, AmountYen>;
}

/** 年別（暦年または年度）比較サマリー */
export interface YearlySummary {
  year: number;
  label: string;
  startMonth: YearMonth;
  endMonth: YearMonth;
  totalAmount: AmountYen;
  actualAmount: AmountYen;
  forecastAmount: AmountYen;
  byCategory: Record<EntityId, AmountYen>;
  actualByCategory: Record<EntityId, AmountYen>;
  forecastByCategory: Record<EntityId, AmountYen>;
  diffFromPreviousYear: number | null;
  diffRatePercent: number | null;
}

/** 年間イベント（年次・数年周期の大きな出費・手動上書き） */
export interface ExpenseEvent {
  month: YearMonth;
  itemId: EntityId;
  itemName: string;
  categoryId: EntityId;
  categoryName: string;
  categoryColor: string;
  amount: AmountYen;
  source: Exclude<CellValueSource, 'none'>;
  memo: string;
  ruleType: ForecastRule['type'];
}

/** API エラー応答形式 */
export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: string[];
  };
}

/** 実績バッチ更新リクエストの1要素（amount: null で削除） */
export interface ActualUpsertInput {
  itemId: EntityId;
  month: YearMonth;
  amount: AmountYen | null;
  usage?: number | null;
  memo?: string;
}

/** 予測手動上書き入力 */
export interface OverrideUpsertInput {
  itemId: EntityId;
  month: YearMonth;
  amount: AmountYen;
  memo?: string;
}
