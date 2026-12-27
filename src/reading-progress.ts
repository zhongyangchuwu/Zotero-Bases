import type { Row } from './contracts';
import type { Language } from './i18n';

export function formatReadingPercent(value: number, language: Language): string {
  return `${Math.round(value).toLocaleString(language)}%`;
}

export function readingProgressDetails(row: Row, language: Language, value = row.readingProgress) {
  if (!row.pdf) return;
  const zh = language === 'zh-CN';
  const { readingPage: page, readingPages: pages } = row;
  const percent = value ? Number(value) : undefined;
  const display = percent === undefined ? undefined : formatReadingPercent(percent, language);
  const location =
    page === undefined
      ? zh
        ? '未开始'
        : 'Not started'
      : pages === undefined
        ? zh
          ? `第 ${page} 页 · 总页数未知`
          : `Page ${page} · Total pages unknown`
        : zh
          ? `第 ${page}/${pages} 页`
          : `Page ${page}/${pages}`;
  return {
    percent,
    display,
    label: page !== undefined && display !== undefined ? `${location} · ${display}` : location,
  };
}

export function createReadingProgressBar(document: Document, row: Row, language: Language) {
  const details = readingProgressDetails(row, language);
  if (!details) return;
  const bar = document.createElementNS('http://www.w3.org/1999/xhtml', 'span');
  bar.className = 'zb-reading-progress';
  bar.title = details.label;
  bar.setAttribute('role', 'img');
  bar.setAttribute('aria-label', details.label);
  if (details.percent !== undefined && details.percent > 0) {
    bar.toggleAttribute('data-started', true);
    bar.style.setProperty('--zb-reading-percent', `${details.percent}%`);
  }
  return bar;
}
