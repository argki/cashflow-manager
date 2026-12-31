/**
 * ストアデータおよび入力ペイロードのバリデーション
 * 不正データの混入や JSON インポート時の破損を防止する。
 */
import type {
  ActualUpsertInput,
  AppSettings,
  CashflowStore,
  Category,
  ExpenseItem,
  ForecastOverride,
  ForecastRule,
  OverrideUpsertInput,
} from '../types.js';
import { isValidYearMonth } from './yearMonth.js';

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

/** 0 以上の安全な整数であるか検証する */
export function isValidAmountYen(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    Number.isSafeInteger(value)
  );
}

/** HEX カラーコード（#RGB / #RRGGBB）であるか検証する */
export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value);
}

/** AppSettings の妥当性を検証する */
export function validateSettings(input: unknown): ValidationResult {
  const errors: string[] = [];
  if (!input || typeof input !== 'object') {
    return { valid: false, errors: ['settings はオブジェクトである必要があります。'] };
  }
  const s = input as Partial<AppSettings>;
  if (s.fiscalYearMode !== 'calendar' && s.fiscalYearMode !== 'fiscal_april') {
    errors.push('fiscalYearMode は calendar または fiscal_april を指定してください。');
  }
  if (![1, 2, 3, 4, 5].includes(Number(s.defaultForecastYears))) {
    errors.push('defaultForecastYears は 1〜5 の整数を指定してください。');
  }
  return { valid: errors.length === 0, errors };
}

/** ForecastRule の妥当性を検証する */
export function validateForecastRule(rule: unknown): ValidationResult {
  const errors: string[] = [];
  if (!rule || typeof rule !== 'object') {
    return { valid: false, errors: ['rule はオブジェクトである必要があります。'] };
  }
  const r = rule as Partial<ForecastRule>;
  switch (r.type) {
    case 'fixed_monthly':
      break;
    case 'seasonal_monthly': {
      const seasonal = r as {
        parity?: unknown;
        pricingMode?: unknown;
        unit?: unknown;
        basicFee?: unknown;
        unitPrice?: unknown;
        lookbackYears?: unknown;
      };
      if (seasonal.parity !== 'all' && seasonal.parity !== 'even' && seasonal.parity !== 'odd') {
        errors.push(
          'seasonal_monthly の parity は all / even / odd のいずれかを指定してください。',
        );
      }
      if (
        seasonal.pricingMode !== undefined &&
        seasonal.pricingMode !== 'amount_average' &&
        seasonal.pricingMode !== 'usage_x_rate'
      ) {
        errors.push(
          'seasonal_monthly の pricingMode は amount_average または usage_x_rate を指定してください。',
        );
      }
      if (
        seasonal.unit !== undefined &&
        (typeof seasonal.unit !== 'string' || seasonal.unit.length > 20)
      ) {
        errors.push('seasonal_monthly の unit は 20 文字以内の文字列で指定してください。');
      }
      if (seasonal.basicFee !== undefined && !isValidAmountYen(seasonal.basicFee)) {
        errors.push('seasonal_monthly の basicFee は 0 以上の整数で指定してください。');
      }
      if (
        seasonal.unitPrice !== undefined &&
        (typeof seasonal.unitPrice !== 'number' ||
          !Number.isFinite(seasonal.unitPrice) ||
          seasonal.unitPrice < 0)
      ) {
        errors.push('seasonal_monthly の unitPrice は 0 以上の数値で指定してください。');
      }
      if (
        seasonal.lookbackYears !== undefined &&
        seasonal.lookbackYears !== null &&
        (typeof seasonal.lookbackYears !== 'number' ||
          !Number.isInteger(seasonal.lookbackYears) ||
          seasonal.lookbackYears < 1 ||
          seasonal.lookbackYears > 30)
      ) {
        errors.push(
          'seasonal_monthly の lookbackYears は 1〜30 の整数または null を指定してください。',
        );
      }
      break;
    }
    case 'annual_scheduled': {
      const months = (r as { months?: unknown }).months;
      if (!Array.isArray(months) || months.length === 0) {
        errors.push('annual_scheduled の months は1件以上の月番号配列を指定してください。');
      } else {
        const unique = new Set<number>();
        for (const m of months) {
          if (typeof m !== 'number' || !Number.isInteger(m) || m < 1 || m > 12) {
            errors.push('annual_scheduled の months には 1〜12 の整数を指定してください。');
            break;
          }
          unique.add(m);
        }
        if (unique.size !== months.length) {
          errors.push('annual_scheduled の months に重複した月が含まれています。');
        }
      }
      break;
    }
    case 'multi_year_cycle': {
      const anchorMonth = (r as { anchorMonth?: unknown }).anchorMonth;
      const intervalMonths = (r as { intervalMonths?: unknown }).intervalMonths;
      if (typeof anchorMonth !== 'string' || !isValidYearMonth(anchorMonth)) {
        errors.push('multi_year_cycle の anchorMonth は YYYY-MM 形式で指定してください。');
      }
      if (
        typeof intervalMonths !== 'number' ||
        !Number.isInteger(intervalMonths) ||
        intervalMonths < 12 ||
        intervalMonths > 120
      ) {
        errors.push('multi_year_cycle の intervalMonths は 12〜120 の整数で指定してください。');
      }
      break;
    }
    default:
      errors.push('未知の予測ルール種別が指定されました。');
  }
  return { valid: errors.length === 0, errors };
}

/** カテゴリ作成・更新入力を検証する */
export function validateCategoryInput(input: unknown): ValidationResult {
  const errors: string[] = [];
  if (!input || typeof input !== 'object') {
    return { valid: false, errors: ['カテゴリ情報が不正です。'] };
  }
  const c = input as Partial<Category>;
  if (typeof c.name !== 'string' || c.name.trim().length === 0 || c.name.trim().length > 60) {
    errors.push('カテゴリ名は 1〜60 文字で入力してください。');
  }
  if (!isValidHexColor(c.color)) {
    errors.push('カテゴリ色は #RRGGBB 形式で指定してください。');
  }
  if (
    c.sortOrder !== undefined &&
    (typeof c.sortOrder !== 'number' || !Number.isFinite(c.sortOrder))
  ) {
    errors.push('sortOrder は数値で指定してください。');
  }
  return { valid: errors.length === 0, errors };
}

/** 支出項目作成・更新入力を検証する */
export function validateExpenseItemInput(
  input: unknown,
  validCategoryIds?: Set<string>,
): ValidationResult {
  const errors: string[] = [];
  if (!input || typeof input !== 'object') {
    return { valid: false, errors: ['支出項目情報が不正です。'] };
  }
  const item = input as Partial<ExpenseItem>;
  if (
    typeof item.name !== 'string' ||
    item.name.trim().length === 0 ||
    item.name.trim().length > 80
  ) {
    errors.push('項目名は 1〜80 文字で入力してください。');
  }
  if (typeof item.categoryId !== 'string' || item.categoryId.trim().length === 0) {
    errors.push('所属カテゴリを指定してください。');
  } else if (validCategoryIds && !validCategoryIds.has(item.categoryId)) {
    errors.push(`指定されたカテゴリ ID (${item.categoryId}) が存在しません。`);
  }
  const ruleCheck = validateForecastRule(item.rule);
  if (!ruleCheck.valid) {
    errors.push(...ruleCheck.errors);
  }
  if (!isValidAmountYen(item.baseAmount)) {
    errors.push('基準金額は 0 以上の整数で入力してください。');
  }
  if (
    item.amountSourceMode !== 'latest_actual_or_base' &&
    item.amountSourceMode !== 'always_base'
  ) {
    errors.push('amountSourceMode が不正です。');
  }
  if (item.startMonth !== null && item.startMonth !== undefined) {
    if (typeof item.startMonth !== 'string' || !isValidYearMonth(item.startMonth)) {
      errors.push('開始年月は YYYY-MM 形式で指定してください。');
    }
  }
  if (item.endMonth !== null && item.endMonth !== undefined) {
    if (typeof item.endMonth !== 'string' || !isValidYearMonth(item.endMonth)) {
      errors.push('終了年月は YYYY-MM 形式で指定してください。');
    }
  }
  if (
    typeof item.startMonth === 'string' &&
    typeof item.endMonth === 'string' &&
    isValidYearMonth(item.startMonth) &&
    isValidYearMonth(item.endMonth) &&
    item.startMonth > item.endMonth
  ) {
    errors.push('開始年月は終了年月以前を指定してください。');
  }
  if (item.memo !== undefined && (typeof item.memo !== 'string' || item.memo.length > 500)) {
    errors.push('メモは 500 文字以内で入力してください。');
  }
  return { valid: errors.length === 0, errors };
}

/** 実績バッチ更新入力を検証する */
export function validateActualUpsert(input: unknown, validItemIds?: Set<string>): ValidationResult {
  const errors: string[] = [];
  if (!input || typeof input !== 'object') {
    return { valid: false, errors: ['実績データが不正です。'] };
  }
  const a = input as Partial<ActualUpsertInput>;
  if (typeof a.itemId !== 'string' || a.itemId.length === 0) {
    errors.push('itemId を指定してください。');
  } else if (validItemIds && !validItemIds.has(a.itemId)) {
    errors.push(`指定された項目 ID (${a.itemId}) が存在しません。`);
  }
  if (typeof a.month !== 'string' || !isValidYearMonth(a.month)) {
    errors.push('month は YYYY-MM 形式で指定してください。');
  }
  if (a.amount !== null && !isValidAmountYen(a.amount)) {
    errors.push('amount は 0 以上の整数または null（削除）を指定してください。');
  }
  if (
    a.usage !== undefined &&
    a.usage !== null &&
    (typeof a.usage !== 'number' || !Number.isFinite(a.usage) || a.usage < 0)
  ) {
    errors.push('usage は 0 以上の数値または null を指定してください。');
  }
  if (a.memo !== undefined && (typeof a.memo !== 'string' || a.memo.length > 300)) {
    errors.push('メモは 300 文字以内で入力してください。');
  }
  return { valid: errors.length === 0, errors };
}

/** 予測手動上書き入力を検証する */
export function validateOverrideUpsert(
  input: unknown,
  validItemIds?: Set<string>,
): ValidationResult {
  const errors: string[] = [];
  if (!input || typeof input !== 'object') {
    return { valid: false, errors: ['上書きデータが不正です。'] };
  }
  const o = input as Partial<OverrideUpsertInput>;
  if (typeof o.itemId !== 'string' || o.itemId.length === 0) {
    errors.push('itemId を指定してください。');
  } else if (validItemIds && !validItemIds.has(o.itemId)) {
    errors.push(`指定された項目 ID (${o.itemId}) が存在しません。`);
  }
  if (typeof o.month !== 'string' || !isValidYearMonth(o.month)) {
    errors.push('month は YYYY-MM 形式で指定してください。');
  }
  if (!isValidAmountYen(o.amount)) {
    errors.push('amount は 0 以上の整数を指定してください。');
  }
  if (o.memo !== undefined && (typeof o.memo !== 'string' || o.memo.length > 300)) {
    errors.push('メモは 300 文字以内で入力してください。');
  }
  return { valid: errors.length === 0, errors };
}

/** ストア全体（JSON インポート時など）の整合性を検証する */
export function validateStore(input: unknown): ValidationResult {
  const errors: string[] = [];
  if (!input || typeof input !== 'object') {
    return { valid: false, errors: ['ストア JSON はオブジェクトである必要があります。'] };
  }
  const s = input as Partial<CashflowStore>;
  if (
    typeof s.schemaVersion !== 'number' ||
    !Number.isInteger(s.schemaVersion) ||
    s.schemaVersion < 1
  ) {
    errors.push('schemaVersion が不正です。');
  }
  const settingsResult = validateSettings(s.settings);
  if (!settingsResult.valid) {
    errors.push(...settingsResult.errors);
  }
  if (!Array.isArray(s.categories)) {
    errors.push('categories は配列である必要があります。');
  }
  if (!Array.isArray(s.items)) {
    errors.push('items は配列である必要があります。');
  }
  if (!Array.isArray(s.actuals)) {
    errors.push('actuals は配列である必要があります。');
  }
  if (!Array.isArray(s.overrides)) {
    errors.push('overrides は配列である必要があります。');
  }
  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const categoryIds = new Set<string>();
  for (const cat of s.categories ?? []) {
    if (!cat || typeof cat.id !== 'string' || cat.id.length === 0) {
      errors.push('カテゴリ ID が欠落しています。');
      continue;
    }
    if (categoryIds.has(cat.id)) {
      errors.push(`重複したカテゴリ ID (${cat.id}) が含まれています。`);
    }
    categoryIds.add(cat.id);
    const catCheck = validateCategoryInput(cat);
    if (!catCheck.valid) {
      errors.push(...catCheck.errors.map((e) => `カテゴリ(${cat.id}): ${e}`));
    }
  }

  const itemIds = new Set<string>();
  for (const item of s.items ?? []) {
    if (!item || typeof item.id !== 'string' || item.id.length === 0) {
      errors.push('項目 ID が欠落しています。');
      continue;
    }
    if (itemIds.has(item.id)) {
      errors.push(`重複した項目 ID (${item.id}) が含まれています。`);
    }
    itemIds.add(item.id);
    const itemCheck = validateExpenseItemInput(item, categoryIds);
    if (!itemCheck.valid) {
      errors.push(...itemCheck.errors.map((e) => `項目(${item.id}): ${e}`));
    }
  }

  for (const actual of s.actuals ?? []) {
    const check = validateActualUpsert(actual, itemIds);
    if (!check.valid) {
      errors.push(...check.errors.map((e) => `実績: ${e}`));
    }
  }

  for (const ov of (s.overrides ?? []) as ForecastOverride[]) {
    const check = validateOverrideUpsert(ov, itemIds);
    if (!check.valid) {
      errors.push(...check.errors.map((e) => `上書き: ${e}`));
    }
  }

  return { valid: errors.length === 0, errors };
}
