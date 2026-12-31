/**
 * 画面表示用フォーマッタ（金額・年月・予測ルール説明）
 */
import type { CellValueSource, ForecastRule, YearMonth } from '../shared/types.js';

const yenFormatter = new Intl.NumberFormat('ja-JP');

/** 日本円表記（例: ¥123,456） */
export function formatYen(amount: number): string {
  return `¥${yenFormatter.format(amount)}`;
}

/** 符号付き差額表記（例: +¥12,000 / -¥5,000） */
export function formatSignedYen(diff: number): string {
  if (diff === 0) return '±¥0';
  const sign = diff > 0 ? '+' : '-';
  return `${sign}¥${yenFormatter.format(Math.abs(diff))}`;
}

/** YYYY-MM を日本語表記（2026年5月）に変換する */
export function formatYearMonthJa(ym: YearMonth): string {
  const [y, m] = ym.split('-');
  return `${y}年${Number(m)}月`;
}

/** YYYY-MM をグラフ軸用短縮表記（26/05）に変換する */
export function formatShortMonth(ym: YearMonth): string {
  return `${ym.slice(2, 4)}/${ym.slice(5, 7)}`;
}

/** 予測ルールの日本語要約 */
export function formatRuleSummary(rule: ForecastRule): string {
  switch (rule.type) {
    case 'fixed_monthly':
      return '毎月固定';
    case 'seasonal_monthly': {
      const parityText =
        rule.parity === 'even' ? '偶数月' : rule.parity === 'odd' ? '奇数月' : '毎月';
      if (rule.pricingMode === 'usage_x_rate') {
        const unit = rule.unit || '単位';
        const rateText =
          rule.unitPrice && rule.unitPrice > 0 ? `${rule.unitPrice}円/${unit}` : '単価自動推定';
        const basicText = rule.basicFee ? `基本料${formatYen(rule.basicFee)}+` : '';
        const yearsText = rule.lookbackYears ? `・直近${rule.lookbackYears}年` : '';
        return `季節変動（${parityText}・使用量: ${basicText}${rateText}${yearsText}）`;
      }
      return `季節変動（${parityText}）`;
    }
    case 'annual_scheduled':
      return `年${rule.months.length}回（${rule.months.join('・')}月）`;
    case 'multi_year_cycle': {
      const years = rule.intervalMonths / 12;
      const cycle = Number.isInteger(years) ? `${years}年ごと` : `${rule.intervalMonths}か月ごと`;
      return `${cycle}（基準: ${rule.anchorMonth}）`;
    }
  }
}

/** 値由来バッジの日本語ラベル */
export function formatSourceLabel(source: CellValueSource): string {
  switch (source) {
    case 'actual':
      return '実績';
    case 'override':
      return '手動上書き';
    case 'forecast':
      return '自動予測';
    case 'none':
      return '対象外';
  }
}
