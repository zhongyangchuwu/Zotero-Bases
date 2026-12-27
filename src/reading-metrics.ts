import {
  isNativeColumn,
  NATIVE_COLUMN_BY_KEY,
  type Column,
  type Property,
  type Row,
} from './contracts';
import { readProperty } from './extra';
import type { Language } from './i18n';
import { cellValue } from './query';
import { formatReadingPercent } from './reading-progress';

export const STAR_TAG = /^★{1,5}$/u;

export function readingRating(row: Row, field?: Property): number {
  if (field) return Number(readProperty(row.extra, field)) || 0;
  let stars = 0;
  for (const tag of row.tags) if (STAR_TAG.test(tag)) stars = Math.max(stars, tag.length);
  return stars;
}

export function metricColumns(
  columns: readonly Column[],
  properties: readonly Property[],
): Column[] {
  return columns.filter((column) => {
    if (isNativeColumn(column)) return NATIVE_COLUMN_BY_KEY[column].valueType === 'number';
    const field = properties.find(({ key }) => column === `property:${key}`);
    return field?.type === 'rating' || field?.type === 'number';
  });
}

export interface Metric {
  column: Column;
  operation: 'mean' | 'sum';
}

export function summarize(
  rows: readonly Row[],
  properties: readonly Property[],
  language: Language,
  metric?: Metric,
) {
  let pdfs = 0;
  let total = 0;
  let values = 0;
  const column = metric?.column;
  const property =
    column && !isNativeColumn(column)
      ? properties.find(({ key }) => `property:${key}` === column)
      : undefined;
  for (const row of rows) {
    if (row.pdf) pdfs++;
    if (!column) continue;
    const raw = property ? readProperty(row.extra, property) : cellValue(row, column, properties);
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    total += value;
    values++;
  }
  const pdf = `PDF ${rows.length ? Math.round((pdfs / rows.length) * 100) : 0}%`;
  if (!metric) return pdf;
  const mean = metric.operation === 'mean';
  const label = language === 'zh-CN' ? (mean ? '平均' : '总和') : mean ? 'Avg' : 'Sum';
  const amount = mean ? total / values : total;
  const value = !values
    ? '—'
    : column === 'readingProgress'
      ? formatReadingPercent(amount, language)
      : amount.toLocaleString(language, { maximumFractionDigits: 3 });
  const name = isNativeColumn(metric.column)
    ? NATIVE_COLUMN_BY_KEY[metric.column].labels[language === 'zh-CN' ? 1 : 0]
    : property?.key;
  return `${pdf} · ${name} ${label} ${value}`;
}
