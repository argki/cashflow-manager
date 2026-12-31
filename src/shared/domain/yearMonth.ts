/**
 * YearMonth（YYYY-MM）操作ユーティリティ
 * タイムゾーンの影響を受けない純粋な年月演算を提供する。
 */
import type { FiscalYearMode, YearMonth } from '../types.js';

const YEAR_MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** 文字列が妥当な YYYY-MM 形式かを判定する */
export function isValidYearMonth(value: string): value is YearMonth {
  return YEAR_MONTH_PATTERN.test(value);
}

/** YYYY-MM を { year, month }（month は 1〜12）に分解する */
export function parseYearMonth(ym: YearMonth): { year: number; month: number } {
  const match = YEAR_MONTH_PATTERN.exec(ym);
  if (!match || !match[1] || !match[2]) {
    throw new Error(`Invalid YearMonth format: ${ym}`);
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
  };
}

/** 年と月（1〜12）から YYYY-MM 文字列を生成する */
export function formatYearMonth(year: number, month: number): YearMonth {
  const paddedMonth = String(month).padStart(2, '0');
  return `${year}-${paddedMonth}`;
}

/** Date オブジェクトからローカル基準の YYYY-MM を取得する */
export function getCurrentYearMonth(now: Date = new Date()): YearMonth {
  return formatYearMonth(now.getFullYear(), now.getMonth() + 1);
}

/** 指定した月数だけ加算（負数で減算）した YYYY-MM を返す */
export function addMonths(ym: YearMonth, deltaMonths: number): YearMonth {
  const { year, month } = parseYearMonth(ym);
  const totalMonths = year * 12 + (month - 1) + deltaMonths;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = (((totalMonths % 12) + 12) % 12) + 1;
  return formatYearMonth(nextYear, nextMonth);
}

/** 2つの YYYY-MM の月数差（a - b）を返す */
export function diffMonths(a: YearMonth, b: YearMonth): number {
  const parsedA = parseYearMonth(a);
  const parsedB = parseYearMonth(b);
  return (parsedA.year - parsedB.year) * 12 + (parsedA.month - parsedB.month);
}

/** 開始年月から指定月数分の YYYY-MM 配列を生成する */
export function generateMonthRange(startMonth: YearMonth, count: number): YearMonth[] {
  const result: YearMonth[] = [];
  for (let i = 0; i < count; i += 1) {
    result.push(addMonths(startMonth, i));
  }
  return result;
}

/** 指定した年月が属する年（暦年または4月始まり年度）を返す */
export function getFiscalYearForMonth(ym: YearMonth, mode: FiscalYearMode): number {
  const { year, month } = parseYearMonth(ym);
  if (mode === 'fiscal_april' && month < 4) {
    return year - 1;
  }
  return year;
}

/** 指定した年（暦年または年度）の開始年月・終了年月・ラベルを返す */
export function getFiscalYearBounds(
  year: number,
  mode: FiscalYearMode,
): { startMonth: YearMonth; endMonth: YearMonth; label: string; months: YearMonth[] } {
  if (mode === 'fiscal_april') {
    const startMonth = formatYearMonth(year, 4);
    const endMonth = formatYearMonth(year + 1, 3);
    return {
      startMonth,
      endMonth,
      label: `${year}年度`,
      months: generateMonthRange(startMonth, 12),
    };
  }

  const startMonth = formatYearMonth(year, 1);
  const endMonth = formatYearMonth(year, 12);
  return {
    startMonth,
    endMonth,
    label: `${year}年`,
    months: generateMonthRange(startMonth, 12),
  };
}
