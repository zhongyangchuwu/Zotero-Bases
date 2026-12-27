// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Row } from '../src/contracts';
import type { RowGroup } from '../src/grouping';
import {
  createReadingCards,
  type ReadingCardsModel,
  type ReadingCardsOptions,
} from '../src/reading-cards';
import { resolveTagColors } from '../src/tag-colors';

function article(id: number, overrides: Partial<Row> = {}): Row {
  return {
    id,
    title: `Paper ${id}`,
    creators: 'Ada Lovelace; Grace Hopper',
    year: '2025',
    source: 'Journal of Computation',
    type: 'Journal Article',
    itemType: 'journalArticle',
    tags: [],
    added: '2025-01-01',
    extra: '',
    writable: true,
    pdf: false,
    ...overrides,
  };
}

const CARD = '.zb-reading-card[data-item-id]';
const cardAction = (action: string) => `[data-reading-action="${action}"]`;
const frame = () => new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
const disposals: (() => void)[] = [];
afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose();
  vi.unstubAllGlobals();
});

function fixture(rows: readonly Row[], overrides: Partial<ReadingCardsOptions> = {}) {
  const root = document.createElement('div');
  root.className = 'zb-reading';
  document.body.append(root);
  let width = 640;
  let height = 320;
  Object.defineProperties(root, {
    clientWidth: { get: () => width },
    clientHeight: { get: () => height },
  });
  const selected = new Set<number>();
  let active = rows[0]?.id;
  const open = vi.fn();
  const rate = vi.fn();
  const menu = vi.fn();
  const toggleGroup = vi.fn();
  const controller = createReadingCards(root, {
    language: 'en',
    checkbox(row) {
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('aria-label', `Select ${row.title}`);
      return input;
    },
    selected,
    active: () => active,
    activate: (id) => {
      active = id;
    },
    open,
    rate,
    rating: () => 3,
    tagColor: resolveTagColors([{ kind: 'prefix', name: 'topic/', color: 'teal' }]),
    columnName: (column) => column.replace('property:', ''),
    menu,
    groupLabel: (group) => String(group.value),
    aggregate: (items) => `${items.filter((row) => row.pdf).length} PDFs`,
    toggleGroup,
    ...overrides,
  });
  const model: ReadingCardsModel = {
    view: {
      id: 'reading',
      name: 'Reading',
      scope: 'library',
      filters: [],
      sorts: [],
      columns: ['title'],
      layout: 'digest',
    },
    rows,
    folded: new Set(),
    properties: [],
    columns: ['title'],
    loading: false,
    resetScroll: false,
    revision: 0,
  };
  disposals.push(() => {
    controller.dispose();
    root.remove();
  });
  return {
    root,
    model,
    controller,
    selected,
    open,
    rate,
    menu,
    toggleGroup,
    resize(w: number, h = height) {
      width = w;
      height = h;
    },
    render(changes: Partial<ReadingCardsModel> = {}) {
      controller.render({ ...model, ...changes });
    },
    cards() {
      return root.querySelectorAll<HTMLElement>(CARD);
    },
    item(id: number) {
      return get(root, `${CARD}[data-item-id="${id}"]`);
    },
  };
}

function get<T extends HTMLElement = HTMLElement>(root: ParentNode, selector: string): T {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error(`Missing element: ${selector}`);
  return node;
}

function key(node: Element, name: string, modifiers: KeyboardEventInit = {}) {
  node.dispatchEvent(
    new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...modifiers }),
  );
}

it.each(['digest', 'gallery'] as const)('keeps the full citation on hover in %s', (layout) => {
  const creators = [
    'Mira Rivera',
    ...Array.from({ length: 26 }, (_, i) => `Coauthor ${i + 1}`),
    'Adrian Ito',
  ].join('; ');
  const title = `跨尺度实地观察 ${'Field research observations '.repeat(12)} DOI:10.2468/results`;
  const f = fixture([article(1, { title, creators })]);
  f.render({ view: { ...f.model.view, layout } });
  const card = f.item(1);
  const byline = get(card, layout === 'gallery' ? '.zb-reading-about' : '.zb-reading-authors');
  expect(byline.textContent).toContain('Mira Rivera et al. (+27)');
  expect(byline.textContent).not.toContain('Adrian Ito');
  expect(byline.title).toContain(creators);
  expect(get(card, '.zb-reading-title').title).toBe(title);
});

it('distinguishes empty results from a loading or populated reading view', () => {
  const f = fixture([]);
  const emptyMessage = 'No matching papers.';
  f.render({ emptyMessage, loading: true });
  const message = get(f.root, '[role=status]');
  expect(message.textContent).toBe('Loading items…');
  f.render({ emptyMessage });
  expect(message.hidden).toBe(false);
  expect(message.textContent).toBe(emptyMessage);
  f.render({ rows: [article(1)], emptyMessage });
  expect(message.hidden).toBe(true);
  expect(message.textContent).toBe('');
});

describe('digest cards', () => {
  it('keeps the digest progress overlay current as cards are reused or hidden', () => {
    const reading = article(1, {
      pdf: true,
      readingPage: 9,
      readingPages: 14,
      readingProgress: '64.285714',
    });
    const textOnly = article(2);
    const f = fixture([reading, textOnly]);
    const selector = '.zb-reading-progress';
    const columns = ['title', 'readingProgress'] as const;
    f.render({ columns });
    const card = f.item(1);
    expect(get(card, selector).title).toBe('Page 9/14 · 64%');
    expect(f.item(2).querySelector(selector)).toBeNull();
    expect(get(card, selector).hasAttribute('data-started')).toBe(true);

    f.render({ columns, view: { ...f.model.view, hideReadingProgress: true } });
    expect(card.querySelector(selector)).toBeNull();
    f.render({ columns });
    expect(get(card, selector).title).toBe('Page 9/14 · 64%');

    const unknown = article(1, { pdf: true, readingPage: 10, readingProgress: '' });
    f.render({ rows: [unknown, textOnly], columns });
    const bar = get(card, selector);
    expect(bar.title).toBe('Page 10 · Total pages unknown');
    expect(bar.hasAttribute('data-started')).toBe(false);
    expect(bar.style.getPropertyValue('--zb-reading-percent')).toBe('');
    const field = get(card, '[data-column="readingProgress"]');
    expect(field.title).toContain('Page 10 · Total pages unknown');
    expect(field.textContent).toContain('—');

    f.render({ rows: [article(1), textOnly], columns });
    expect(card.querySelector(selector)).toBeNull();
    f.render({ view: { ...f.model.view, layout: 'gallery' } });
    expect(f.item(1).querySelector(selector)).toBeNull();
  });

  it('shows citation details, safe expandable abstracts, colored tags and visible fields', () => {
    const abstract =
      '<img src=x onerror=alert(1)> A literal abstract.\n' +
      'Another paragraph.\n'.repeat(30).trim();
    const row = article(1, {
      abstract,
      tags: ['Native', 'topic/calculation'],
      nativeTagColors: new Map([['Native', '#406c9b']]),
      extra: 'Status: Reading\nPrivate: Unlisted',
      pdf: true,
      pdfID: 101,
    });
    const f = fixture([row]);
    const properties = [
      { key: 'Status', type: 'single-select' },
      { key: 'Private', type: 'text' },
    ] as const;
    const columns = ['title', 'property:Status'] as const;
    f.render({ properties, columns });
    const card = f.item(1);
    expect(card.textContent).toContain('Ada Lovelace; Grace Hopper');
    expect(card.textContent).toContain('2025 · Journal of Computation');
    expect(card.textContent).toContain('Journal Article');
    const abstractButton = get<HTMLButtonElement>(card, cardAction('abstract'));
    expect(abstractButton.getAttribute('aria-expanded')).toBe('false');
    expect(get(card, '.zb-reading-abstract').textContent).toBe(abstract);
    expect(get(card, '.zb-reading-abstract').title).toBe(abstract);
    expect(card.querySelector('img')).toBeNull();
    abstractButton.focus();
    abstractButton.click();
    expect(abstractButton.getAttribute('aria-expanded')).toBe('true');
    expect(get(card, '.zb-reading-abstract-expanded').textContent).toBe(abstract);
    expect(document.activeElement).toBe(abstractButton);
    abstractButton.click();
    expect(abstractButton.getAttribute('aria-expanded')).toBe('false');
    const tags = get(card, '[data-column="tags"]');
    expect(get(tags, '.zb-cell-pill').style.getPropertyValue('--zb-native-tag-color')).toBe(
      '#406c9b',
    );
    expect(get(tags, '[data-tone="teal"]').textContent).toBe('topic/calculation');
    expect(get(card, '[data-column="property:Status"]').textContent).toContain('Reading');
    expect(card.textContent).not.toContain('Unlisted');

    f.render({ properties, columns, view: { ...f.model.view, hideAbstracts: true } });
    expect(card.querySelector(cardAction('abstract'))).toBeNull();
    expect(card.textContent).not.toContain('A literal abstract');
  });

  it('keeps a large digest tag list reachable from an exact overflow count', () => {
    const tags = Array.from({ length: 15 }, (_, i) => `Long tag · 标签 ${i + 1}`);
    const f = fixture([article(1, { tags })]);
    f.render();
    const strip = get(f.item(1), '[data-column=tags] .zb-cell-pills');
    const overflow = get(strip, '.zb-cell-pill-more');
    expect(overflow.hidden).toBe(false);
    expect(overflow.textContent).toBe('+13');
    expect(overflow.title).toBe(tags.join('; '));
  });

  it('calls row actions without swallowing inspector keys or typing on controls', () => {
    const writable = article(1, { pdf: true });
    const readonly = article(2, { writable: false });
    const f = fixture([writable, readonly]);
    f.render();
    const card = f.item(1);
    const collection = get<HTMLButtonElement>(card, cardAction('collection'));
    const more = get<HTMLButtonElement>(card, cardAction('more'));
    expect(card.draggable).toBe(true);
    expect(f.item(2).draggable).toBe(false);
    collection.click();
    more.click();
    expect(f.menu.mock.calls).toEqual([
      [writable, collection, 'collection'],
      [writable, more, 'more'],
    ]);
    get<HTMLButtonElement>(card, cardAction('open')).click();
    key(card, 'O');
    key(card, 'o', { ctrlKey: true });
    key(f.item(2), 'o');
    expect(f.open.mock.calls).toEqual([[writable], [writable]]);
    get<HTMLButtonElement>(card, cardAction('rate-2')).click();
    key(card, '5');
    key(card, '4', { repeat: true });
    key(get(card, 'input'), '4');
    key(f.item(2), '3');
    expect(f.rate.mock.calls).toEqual([
      [writable, 2],
      [writable, 5],
    ]);
    expect(get<HTMLButtonElement>(f.item(2), cardAction('rate-1')).disabled).toBe(true);
    f.selected.add(1);
    f.controller.syncSelection();
    expect(get<HTMLInputElement>(card, 'input').checked).toBe(true);
    expect(card.dataset.selected).toBe('true');
    card.focus();
    key(card, 'ArrowDown');
    expect(document.activeElement).toBe(f.item(2));
    expect(f.item(2).hasAttribute('data-current')).toBe(true);
    const bubble = vi.fn();
    document.body.addEventListener('keydown', bubble, { once: true });
    key(f.item(2), ' ');
    expect(bubble).toHaveBeenCalledOnce();
  });

  it('keeps the first visible citation and focused control after a notifier inserts a row above it', async () => {
    const rows = Array.from({ length: 80 }, (_, i) => article(i + 1));
    const f = fixture(rows);
    f.render();
    f.root.scrollTop = 1750;
    f.root.dispatchEvent(new Event('scroll'));
    await frame();
    const first = [...f.cards()]
      .reverse()
      .find((card) => Number.parseFloat(card.parentElement!.style.top) <= f.root.scrollTop)!;
    const itemID = Number(first.dataset.itemId);
    const offset = Number.parseFloat(first.parentElement!.style.top) - f.root.scrollTop;
    get<HTMLButtonElement>(first, cardAction('more')).focus();
    f.render({ rows: [article(1000), ...rows.map((row) => ({ ...row }))], revision: 1 });
    const after = f.item(itemID);
    expect(Number.parseFloat(after.parentElement!.style.top) - f.root.scrollTop).toBe(offset);
    expect(document.activeElement).toBe(get(after, cardAction('more')));
    expect(f.cards().length).toBeLessThan(20);
  });
});

describe('gallery cards', () => {
  it('reflows by size and keyboard moves horizontally and vertically with the active citation', () => {
    const rows = Array.from({ length: 30 }, (_, i) => article(i + 1));
    const f = fixture(rows, { language: 'zh-CN' });
    f.resize(720);
    const view = { ...f.model.view, layout: 'gallery' as const };
    f.render({ view: { ...view, gallerySize: 'S' } });
    const small = f.item(1).parentElement!;
    const smallColumns = small.childElementCount;
    expect(f.root.dataset.layout).toBe('gallery');
    expect(f.root.getAttribute('aria-label')).toBe('画廊');
    expect(get(f.item(1), '.zb-reading-about').title).toBe('2025 · Ada Lovelace; Grace Hopper');
    expect(get(f.item(1), '.zb-reading-cover-title').textContent).toBe('Paper 1');
    f.render({ view: { ...view, gallerySize: 'M' } });
    const mediumColumns = f.item(1).parentElement!.childElementCount;
    f.render({ view: { ...view, gallerySize: 'L' } });
    const largeColumns = f.item(1).parentElement!.childElementCount;
    expect(smallColumns).toBeGreaterThan(mediumColumns);
    expect(mediumColumns).toBeGreaterThan(largeColumns);
    f.item(1).focus();
    key(f.item(1), 'ArrowRight');
    expect(document.activeElement).toBe(f.item(2));
    key(f.item(2), 'ArrowDown');
    expect(document.activeElement).toBe(f.item(2 + largeColumns));
    expect(f.item(2 + largeColumns).hasAttribute('data-current')).toBe(true);
  });

  it('starts only mounted PDF requests, aborts offscreen work and ignores late results', async () => {
    const rows = Array.from({ length: 1050 }, (_, i) =>
      article(i + 1, { pdf: true, pdfID: i + 501 }),
    );
    const requests = new Map<
      number,
      { signal: AbortSignal; complete: (value: { url: string; source: 'disk' }) => void }
    >();
    const thumbnail: ReadingCardsOptions['thumbnail'] = (id, signal) =>
      new Promise((complete) => {
        requests.set(id, { signal, complete });
      });
    const f = fixture(rows, { thumbnail });
    f.render({ view: { ...f.model.view, layout: 'gallery' } });
    const first = requests.get(501)!;
    expect(first.signal.aborted).toBe(false);
    expect(requests.size).toBe(f.cards().length);
    expect(f.cards().length).toBeLessThan(45);
    f.root.scrollTop = 40000;
    f.root.dispatchEvent(new Event('scroll'));
    await frame();
    expect(first.signal.aborted).toBe(true);
    expect(f.root.querySelector(`${CARD}[data-item-id="1"]`)).toBeNull();
    first.complete({ url: 'data:image/png;base64,stale', source: 'disk' });
    await Promise.resolve();
    expect(f.root.querySelector('img')).toBeNull();
    const current = f.cards()[0]!;
    const next = requests.get(Number(current.dataset.itemId) + 500)!;
    next.complete({ url: 'data:image/png;base64,thumbnail', source: 'disk' });
    await Promise.resolve();
    expect(get(current, 'img').dataset.source).toBe('disk');
    expect(f.cards().length).toBeLessThan(45);
    f.controller.clear();
    expect(next.signal.aborted).toBe(true);
    expect(f.root.childElementCount).toBe(0);
  });

  it('keeps a text cover for rejected pages and avoids requesting non-PDF items', async () => {
    const thumbnail = vi.fn(async () => {
      throw new Error('PDF unavailable');
    });
    const f = fixture(
      [article(1, { pdf: true, pdfID: 101 }), article(2, { creators: '', year: '' })],
      { thumbnail, language: 'zh-CN' },
    );
    f.render({ view: { ...f.model.view, layout: 'gallery' } });
    await Promise.resolve();
    expect(thumbnail.mock.calls).toHaveLength(1);
    expect(f.root.querySelector('img')).toBeNull();
    expect(get(f.item(1), '.zb-reading-cover-title').textContent).toBe('Paper 1');
    expect(f.item(1).querySelector('.zb-reading-cover-status')).toBeNull();
    expect(f.item(2).querySelector(cardAction('open'))).toBeNull();
    expect(get(f.item(2), '.zb-reading-cover-title').textContent).toBe('Paper 2');
    expect(get(f.item(2), '.zb-reading-cover-status').textContent).toBe('无 PDF');
    expect(get(f.item(2), '.zb-reading-about').textContent).toBe('');
  });

  it('keeps a visible citation during a resize that repacks grid rows', async () => {
    let notify: (target: Element) => void = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          notify = (target) => callback([{ target } as ResizeObserverEntry], this);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const rows = Array.from({ length: 100 }, (_, i) => article(i + 1));
    const f = fixture(rows);
    const view = { ...f.model.view, layout: 'gallery' as const };
    f.render({ view });
    f.root.scrollTop = 1500;
    f.root.dispatchEvent(new Event('scroll'));
    await frame();
    const first = [...f.cards()].find((card) => {
      const band = card.parentElement!;
      const top = Number.parseFloat(band.style.top);
      return (
        top <= f.root.scrollTop && top + Number.parseFloat(band.style.height) > f.root.scrollTop
      );
    })!;
    const id = Number(first.dataset.itemId);
    const offset = Number.parseFloat(first.parentElement!.style.top) - f.root.scrollTop;
    f.resize(420);
    notify(f.root);
    expect(Number.parseFloat(f.item(id).parentElement!.style.top) - f.root.scrollTop).toBeCloseTo(
      offset,
    );
    expect(f.item(id).parentElement!.childElementCount).toBe(1);
  });
});

it('shows group counts and aggregates and keeps group focus when folding', () => {
  const rows = [article(1, { pdf: true }), article(2), article(3)];
  const groups: readonly RowGroup[] = [
    { value: 'Open', rows: rows.slice(0, 2) },
    { value: 'Later', rows: rows.slice(2) },
  ];
  const folded = new Set<RowGroup['value']>(['Later']);
  const f = fixture(rows, {
    toggleGroup(group) {
      if (!folded.delete(group.value)) folded.add(group.value);
      f.render({ groups, folded });
    },
  });
  f.render({ groups, folded });
  const toggle = get<HTMLButtonElement>(f.root, '.zb-reading-group');
  expect(toggle.textContent).toMatch(/Open2.*1 PDFs/);
  expect(f.root.querySelector(`${CARD}[data-item-id="3"]`)).toBeNull();
  toggle.focus();
  toggle.click();
  const closed = get(f.root, '.zb-reading-group');
  expect(closed.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(closed);
  expect(f.cards().length).toBe(0);
});
