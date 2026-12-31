/**
 * CSV エクスポート生成モジュール
 * Windows Excel でも文字化けしないよう UTF-8 BOM を先頭に付与する。
 */
import type { CashflowStore, Category, EntityId, YearMonth } from '../types.js';
import { buildForecastIndex, resolveCellValue } from './forecast.js';
import { generateMonthRange } from './yearMonth.js';

const SOURCE_LABELS: Record<string, string> = {
  actual: '実績',
  override: '手動上書き',
  forecast: '自動予測',
  none: '対象外',
};

/** CSV セルを RFC 4180 準拠でエスケープする */
function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** 指定期間の月別実績・予測一覧を UTF-8 BOM 付き CSV 文字列として生成する */
export function generateForecastCsv(
  store: CashflowStore,
  startMonth: YearMonth,
  monthCount: number,
): string {
  const index = buildForecastIndex(store);
  const categoryMap = new Map<EntityId, Category>(store.categories.map((c) => [c.id, c]));
  const months = generateMonthRange(startMonth, monthCount);

  const header = ['年月', 'カテゴリ', '支出項目', '金額(円)', '区分', 'メモ'];
  const lines: string[] = [header.map(escapeCsvCell).join(',')];

  for (const month of months) {
    for (const item of store.items) {
      const cell = resolveCellValue(item, month, index);
      if (cell.source === 'none') continue;
      const categoryName = categoryMap.get(item.categoryId)?.name ?? '未分類';
      const row = [
        month,
        categoryName,
        item.name,
        cell.amount,
        SOURCE_LABELS[cell.source] ?? cell.source,
        cell.memo ?? item.memo ?? '',
      ];
      lines.push(row.map(escapeCsvCell).join(','));
    }
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
