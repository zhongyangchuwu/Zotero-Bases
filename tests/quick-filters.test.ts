// @vitest-environment jsdom

import { expect, it } from 'vitest';
import type { Catalog, Row, View } from '../src/contracts';
import { createPopover } from '../src/popover';
import { createQuickFilters } from '../src/quick-filters';

function row(id: number, overrides: Partial<Row> = {}): Row {
  return {
    id,
    title: `Paper ${id}`,
    writable: true,
    creators: '',
    year: '',
    source: '',
    type: '',
    tags: [],
    pdf: true,
    added: '',
    extra: '',
    ...overrides,
  };
}

it.each([
  ['en', 'Unread', 'Reading'],
  ['zh-CN', '未开始阅读', '阅读中'],
] as const)(
  'filters unread and in-progress PDFs independently in %s',
  (language, unreadText, readingText) => {
    const catalog: Catalog = {
      rows: [
        row(1, { readingProgress: '0', notesCount: '1' }),
        row(2, { readingPage: 1, readingPages: 2, readingProgress: '50' }),
        row(3, { readingPage: 7, readingProgress: '', notesCount: '1' }),
        row(4, { readingPage: 3, readingPages: 3, readingProgress: '100', notesCount: '1' }),
        row(5, { pdf: false, attachment: 'epub', notesCount: '1' }),
        row(6, { readingPage: 999, readingPages: 1000, readingProgress: '99.9' }),
      ],
      tags: new Set(),
    };
    const view: View = {
      id: 'view',
      name: 'View',
      scope: 'current',
      columns: ['title'],
      filters: [],
      sorts: [],
    };
    const popovers = createPopover(document.createElement('div'));
    const quick = createQuickFilters(document, {
      language,
      view: () => view,
      catalog: () => catalog,
      properties: () => [],
      rating: () => 0,
      change() {
        quick.refresh();
      },
      save: () => {},
      popovers,
    });
    try {
      const unread = quick.root.querySelector<HTMLButtonElement>('[data-quick="unread"]')!;
      const reading = quick.root.querySelector<HTMLButtonElement>('[data-quick="reading"]')!;
      expect(unread.textContent).toBe(unreadText);
      expect(reading.textContent).toBe(readingText);

      unread.click();
      expect(quick.filter(catalog.rows).map(({ id }) => id)).toEqual([1]);
      reading.click();
      expect(unread.getAttribute('aria-pressed')).toBe('false');
      expect(reading.getAttribute('aria-pressed')).toBe('true');
      expect(quick.filter(catalog.rows).map(({ id }) => id)).toEqual([2, 3, 6]);

      quick.root.querySelector<HTMLButtonElement>('[data-quick="notes"]')!.click();
      expect(quick.filter(catalog.rows).map(({ id }) => id)).toEqual([3]);
      unread.click();
      expect(reading.getAttribute('aria-pressed')).toBe('false');
      expect(quick.filter(catalog.rows).map(({ id }) => id)).toEqual([1]);
      unread.click();
      expect(quick.filter(catalog.rows).map(({ id }) => id)).toEqual([1, 3, 4, 5]);
    } finally {
      popovers.dispose();
    }
  },
);
