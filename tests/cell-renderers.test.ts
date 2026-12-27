// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCellRenderers, type CellActions } from '../src/cell-renderers';
import { createFieldIcon } from '../src/field-icons';
import type { Property, Row } from '../src/contracts';

const row: Row = {
  id: 42,
  writable: true,
  title: 'A Paper',
  creators: 'Ada Lovelace; Grace Hopper; Katherine Johnson',
  year: '2024',
  source: 'Example Journal',
  type: 'Journal Article',
  tags: ['Topic A', 'Topic B', 'Long Topic C'],
  pdf: true,
  added: '2024-10-31 00:01:00',
  extra: '',
};

const labels = {
  yes: 'Yes',
  no: 'No',
  locate: 'Locate item',
  open: 'Open',
  openPDF: 'Open PDF',
  openAttachment: 'Open attachment',
  openLink: 'Open link',
  copyDOI: 'Copy DOI',
  readOnly: 'Read-only',
  edit: 'Edit',
  rating: 'Rating',
  clearRating: 'Clear rating',
  untitled: 'Untitled',
};

function fixture(
  doc = document,
  enableLinks = true,
  tagColor?: CellActions['tagColor'],
  progress?: Pick<CellActions, 'language' | 'showReadingProgress'>,
) {
  const open = vi.fn<CellActions['open']>();
  const edit = vi.fn<CellActions['edit']>();
  const toggle = vi.fn<CellActions['toggle']>();
  const rate = vi.fn<NonNullable<CellActions['rate']>>();
  const openLink = vi.fn<NonNullable<CellActions['linkActions']>['open']>();
  const copyDOI = vi.fn<NonNullable<CellActions['linkActions']>['copy']>();
  const renderers = createCellRenderers(doc, {
    open,
    linkActions: enableLinks ? { open: openLink, copy: copyDOI } : undefined,
    tagColor,
    edit,
    toggle,
    rate,
    columnName: (column) => column.replace('property:', ''),
    text: (key) => labels[key],
    ...progress,
  });
  return { ...renderers, open, edit, toggle, rate, openLink, copyDOI };
}

function get<T extends HTMLElement>(root: ParentNode, selector: string): T {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error(`Missing ${selector}`);
  return node;
}

function expectIcon(icon: HTMLElement | SVGElement, light: string, dark?: string): void {
  const url = (path: string) => `url("chrome://zotero/skin/${path}.svg")`;
  expect(icon.getAttribute('aria-hidden')).toBe('true');
  expect(icon.style.getPropertyValue('--zb-icon-light')).toBe(url(light));
  expect(icon.style.getPropertyValue('--zb-icon-dark')).toBe(dark ? url(dark) : '');
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('cell renderers', () => {
  it.each([
    ['', ''],
    ['Ada Lovelace', 'Ada Lovelace'],
    ['Ada Lovelace; Grace Hopper', 'Ada Lovelace; Grace Hopper'],
    [row.creators, 'Ada Lovelace et al. (+2)'],
  ])('shows concise author names but retains %j as the tooltip', (creators, display) => {
    const { render } = fixture();
    const cell = render({ ...row, creators }, 'creators', undefined, creators);
    expect(cell.textContent).toBe(display);
    expect(cell.title).toBe(creators);
  });

  it('summarizes a deep author list without losing the complete cell tooltip', () => {
    const creators = [
      'Mira Rivera',
      ...Array.from({ length: 26 }, (_, i) => `Coauthor ${i + 1}`),
      'Adrian Ito',
    ].join('; ');
    const { render } = fixture();
    const cell = render({ ...row, creators }, 'creators', undefined, creators);
    expect(cell.textContent).toBe('Mira Rivera et al. (+27)');
    expect(cell.title).toBe(creators);
  });

  it.each([
    [row.added, '2024-10-31'],
    ['2024-10-31T00:01:00+03:00', '2024-10-31'],
    ['2024-10-31', '2024-10-31'],
    ['October 2024', 'October 2024'],
    ['', ''],
  ])('shows %j as a calendar date without converting the time zone', (added, display) => {
    const { render } = fixture();
    const cell = render({ ...row, added }, 'added', undefined, added);
    expect(cell.textContent).toBe(display);
    expect(cell.title).toBe(added);
  });

  it.each([
    ['dateModified', '2024-10-31 00:01:00', '2024-10-31'],
    ['lastRead', '2024-02-29T05:12:34.000Z', '2024-02-29'],
    ['accessDate', '2024-10-31T00:01:00+03:00', '2024-10-31'],
    ['accessDate', '2024-10', '2024-10'],
    ['date', '2024-03-00 March 2024', 'March 2024'],
    ['date', '2024-00-00 2024', '2024'],
    ['date', '2024-00-00 Spring 2024', 'Spring 2024'],
    ['date', '0000-00-00 in press', 'in press'],
    ['date', '2024-11-05 November 5, 2024', 'November 5, 2024'],
    ['date', '2024-10-31 00:01:00', '2024-10-31 00:01:00'],
  ] as const)('displays %s (%s) without losing the original date', (column, value, display) => {
    const { render } = fixture();
    const cell = render(row, column, undefined, value);
    expect(cell.textContent).toBe(display);
    expect(cell.title).toBe(value);
  });

  it('hides only zero attachment and note counts and renders citation keys as fixed-width text', () => {
    const { render } = fixture();
    for (const column of ['notesCount', 'attachmentsCount'] as const) {
      const zero = render(row, column, undefined, '0');
      expect(zero.textContent).toBe('');
      expect(zero.classList.contains('zb-cell-number')).toBe(true);
      const positive = render(row, column, undefined, '12');
      expect(positive.textContent).toBe('12');
      expect(positive.title).toBe('12');
      expect(positive.classList.contains('zb-cell-number')).toBe(true);
    }
    expect(render(row, 'year', undefined, '0').textContent).toBe('0');
    const rating: Property = { key: 'Rating', type: 'number' };
    expect(render(row, 'property:Rating', rating, '0').textContent).toBe('0');
    const citation = render(row, 'citationKey', undefined, 'lovelace1843notes');
    expect(citation.classList.contains('zb-cell-monospace')).toBe(true);
    expect(citation.textContent).toBe('lovelace1843notes');
  });

  it.each([
    ['  DOI: 10.1234/Abc#β?  ', '10.1234/Abc#β?', 'https://doi.org/10.1234/Abc%23%CE%B2%3F'],
    [
      'http://dx.doi.org/10.1234/ABC%23tag?x=1#fragment',
      '10.1234/ABC#tag',
      'https://doi.org/10.1234/ABC%23tag',
    ],
  ])('opens and copies a %s DOI through separate explicit controls', (value, doi, url) => {
    const { render, openLink, copyDOI, open } = fixture();
    const table = document.createElement('table');
    const line = table.insertRow();
    const cell = render({ ...row, writable: false }, 'doi', undefined, value);
    line.append(cell);
    const rowDoubleClick = vi.fn();
    line.addEventListener('dblclick', rowDoubleClick);
    const openButton = get<HTMLButtonElement>(cell, '.zb-link-open');
    const copyButton = get<HTMLButtonElement>(cell, '.zb-link-copy');

    expect(openButton.textContent).toBe(doi);
    expect(openButton.getAttribute('aria-label')).toBe(`Open link · ${doi}`);
    expect(copyButton.getAttribute('aria-label')).toBe(`Copy DOI · ${doi}`);
    expect(cell.querySelectorAll('button.zb-link-control[type=button]')).toHaveLength(2);
    cell.click();
    expect(openLink).not.toHaveBeenCalled();
    expect(copyDOI).not.toHaveBeenCalled();
    copyButton.click();
    expect(copyDOI.mock.calls).toEqual([[doi]]);
    expect(openLink).not.toHaveBeenCalled();
    openButton.click();
    expect(openLink.mock.calls).toEqual([[url]]);
    for (const button of [openButton, copyButton])
      button.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(rowDoubleClick).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it.each([
    [
      'HTTP://Example.test/path?cite=@author#section',
      'http://example.test/path?cite=@author#section',
    ],
    ['https://example.test/articles/123', 'https://example.test/articles/123'],
  ])('opens a validated %s URL only from its distinct button', (value, url) => {
    const { render, openLink, copyDOI } = fixture();
    const cell = render(row, 'url', undefined, value);
    cell.click();
    expect(openLink).not.toHaveBeenCalled();
    expect(cell.querySelectorAll('button')).toHaveLength(1);
    const openButton = get<HTMLButtonElement>(cell, '.zb-link-control');
    expect(openButton.textContent).toBe(value);
    openButton.click();
    expect(openLink.mock.calls).toEqual([[url]]);
    expect(copyDOI).not.toHaveBeenCalled();
  });

  it.each([
    ['url', 'javascript:alert(1)'],
    ['url', 'data:text/plain,unused'],
    ['url', 'file:///tmp/article'],
    ['url', '//example.test/article'],
    ['url', 'https:///example.test/article'],
    ['url', 'https://example.test:invalid/'],
    ['url', 'https://reader:password@example.test/article'],
    ['url', 'https://@example.test/article'],
    ['doi', 'https://reader@doi.org/10.1234/abc'],
    ['doi', 'https://example.test/10.1234/abc'],
    ['doi', 'https://doi.org/10.1234/%ZZ'],
    ['doi', '10.1234/'],
  ] as const)('renders unsupported %s (%s) as inert text', (column, value) => {
    const { render, openLink, copyDOI } = fixture();
    const cell = render(row, column, undefined, value);
    expect(cell.textContent).toBe(value);
    expect(cell.title).toBe(value);
    expect(cell.querySelector('a, button')).toBeNull();
    cell.click();
    expect(openLink).not.toHaveBeenCalled();
    expect(copyDOI).not.toHaveBeenCalled();
  });

  it('retains links as inert text when no host supplies link actions', () => {
    const { render } = fixture(document, false);
    const cell = render(row, 'doi', undefined, '10.1234/abc');
    expect(cell.textContent).toBe('10.1234/abc');
    expect(cell.querySelector('a, button')).toBeNull();
  });

  it('rates and clears the same star without waiting for a row refresh', () => {
    const { render, rate, edit } = fixture();
    const rating: Property = { key: 'Importance', type: 'rating' };
    const cell = render(row, 'property:Importance', rating, null);
    const group = get(cell, '.zb-rating');
    const stars = Array.from(group.querySelectorAll('button'));
    const five = stars[4]!;
    expect(group.hasAttribute('data-empty')).toBe(true);
    expect(stars).toHaveLength(5);
    expect(five.getAttribute('aria-label')).toBe('Rating · 5/5');

    five.click();
    expect(rate.mock.calls).toEqual([[row, rating, '5']]);
    expect(group.hasAttribute('data-empty')).toBe(false);
    expect(group.querySelectorAll('[data-filled]')).toHaveLength(5);
    expect(five.getAttribute('aria-pressed')).toBe('true');
    expect(five.title).toBe('Clear rating');

    five.click();
    expect(group.hasAttribute('data-empty')).toBe(true);
    expect(group.querySelector('[aria-pressed=true]')).toBeNull();
    stars[1]!.click();
    expect(rate.mock.calls).toEqual([
      [row, rating, '5'],
      [row, rating, null],
      [row, rating, '2'],
    ]);
    expect(group.querySelectorAll('[data-filled]')).toHaveLength(2);
    expect(group.querySelector('[aria-pressed=true]')).toBe(stars[1]);
    expect(edit).not.toHaveBeenCalled();
  });

  it('shows saved ratings without exposing write controls on read-only rows', () => {
    const { render, rate } = fixture();
    const rating: Property = { key: 'Importance', type: 'rating' };
    const editable = render(row, 'property:Importance', rating, '3');
    get(editable, 'button[aria-pressed=true]').click();
    expect(rate.mock.calls).toEqual([[row, rating, null]]);

    const cell = render({ ...row, writable: false }, 'property:Importance', rating, '3');
    expect(cell.querySelector('button')).toBeNull();
    expect(cell.querySelectorAll('[data-filled]')).toHaveLength(3);
    expect(get(cell, '[role=img]').getAttribute('aria-label')).toContain('3/5');
    get(cell, '[data-filled]').click();
    expect(rate).toHaveBeenCalledTimes(1);
  });

  it('separates compact URL display and external opening from property editing', () => {
    const { render, openLink, edit } = fixture();
    const property: Property = { key: 'Homepage', type: 'url' };
    const value = 'HTTPS://Example.test:8443/index?mode=full#details';
    const cell = render(row, 'property:Homepage', property, value);
    const link = get(cell, '.zb-link-control');
    const editButton = get(cell, 'button:not(.zb-link-control)');
    expect(link.textContent).toBe('example.test:8443/index');
    expect(link.getAttribute('aria-label')).toBe(`Open link · ${value}`);

    cell.click();
    expect(openLink).not.toHaveBeenCalled();
    expect(edit).not.toHaveBeenCalled();
    link.click();
    expect(openLink.mock.calls).toEqual([['https://example.test:8443/index?mode=full#details']]);
    expect(edit).not.toHaveBeenCalled();
    editButton.click();
    expect(edit.mock.calls).toEqual([
      [row, 'property:Homepage', property, value, cell, editButton],
    ]);
    expect(openLink).toHaveBeenCalledTimes(1);

    const readOnly = render({ ...row, writable: false }, 'property:Homepage', property, value);
    expect(readOnly.querySelector('button:not(.zb-link-control)')).toBeNull();
    get(readOnly, '.zb-link-control').click();
    expect(openLink).toHaveBeenCalledTimes(2);
  });

  it('leaves unsafe URLs inert and empty URLs visually blank with a named edit action', () => {
    const { render, openLink, edit } = fixture();
    const property: Property = { key: 'Homepage', type: 'url' };
    const unsafe = render(row, 'property:Homepage', property, 'javascript:alert(1)');
    expect(unsafe.querySelector('.zb-link-control')).toBeNull();
    get(unsafe, '.zb-url-value').click();
    expect(openLink).not.toHaveBeenCalled();
    expect(edit).not.toHaveBeenCalled();

    const blank = render(row, 'property:Homepage', property, null);
    const editButton = get(blank, '.zb-url-edit');
    expect(blank.textContent).toBe('');
    expect(editButton.getAttribute('aria-label')).toBe('Edit · Homepage · A Paper');
    blank.click();
    expect(edit).not.toHaveBeenCalled();
    editButton.click();
    expect(edit.mock.calls).toEqual([
      [row, 'property:Homepage', property, null, blank, editButton],
    ]);
  });

  it('renders custom dates as strict ISO days and opens the scalar editor', () => {
    const { render, edit } = fixture();
    const property: Property = { key: 'Submitted', type: 'date' };
    const value = '2024-02-29';
    const cell = render(row, 'property:Submitted', property, value);
    expect(cell.classList.contains('zb-cell-monospace')).toBe(true);
    expect(cell.textContent).toBe(value);
    const opener = get(cell, 'button');
    opener.click();
    expect(edit.mock.calls).toEqual([[row, 'property:Submitted', property, value, cell, opener]]);
    expect(render(row, 'property:Submitted', property, '2024-02-30').textContent).toBe('');
  });

  it('locates titles and opens available PDFs via distinct native XHTML buttons', () => {
    const xhtml = 'http://www.w3.org/1999/xhtml';
    const xul = 'http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul';
    const doc = document.implementation.createDocument(xul, 'window');
    const { render, open } = fixture(doc);
    const readOnly = { ...row, writable: false };
    const title = render(readOnly, 'title', undefined, readOnly.title);
    const pdf = render(readOnly, 'pdf', undefined, readOnly.pdf);
    const locate = get<HTMLButtonElement>(title, 'button.zb-cell-button');
    const attachment = get<HTMLButtonElement>(pdf, 'button.zb-cell-button');
    expect(title.dataset.column).toBe('title');
    expect(pdf.dataset.column).toBe('pdf');
    expect(pdf.namespaceURI).toBe(xhtml);
    expect(attachment.namespaceURI).toBe(xhtml);
    expect(attachment.ownerDocument).toBe(doc);
    expect(attachment.type).toBe('button');
    expect(attachment.dataset.column).toBe('pdf');
    expect(attachment.dataset.focus).toBe('cell:42:pdf');
    expect(attachment.getAttribute('aria-label')).toBe('Open PDF · A Paper');
    expect(attachment.textContent).toBe('');
    expectIcon(
      get(attachment, '.zb-native-icon'),
      'item-type/12/light/attachment-pdf',
      'item-type/12/dark/attachment-pdf',
    );
    expect(locate.dataset.focus).toBe('cell:42:title');
    expect(locate.title).toContain(row.title);
    expect(locate.title).toContain('Locate item');
    expect(locate.textContent).toBe(row.title);
    locate.click();
    attachment.click();
    expect(open.mock.calls).toEqual([
      [readOnly, false],
      [readOnly, true],
    ]);

    const missing = render({ ...row, pdf: false }, 'pdf', undefined, false);
    expect(missing.childNodes).toHaveLength(0);
  });

  it.each(['pdf', 'epub', 'snapshot', 'file'] as const)(
    'opens the preferred %s through the attachment target and renders both native theme assets',
    (attachment) => {
      const { render, open } = fixture();
      const item = { ...row, attachment, pdf: attachment === 'pdf' };
      const cell = render(item, 'pdf', undefined, item.pdf);
      const button = get<HTMLButtonElement>(cell, '.zb-attachment-button');
      expect(button.dataset.attachment).toBe(attachment);
      const label = attachment === 'pdf' ? labels.openPDF : labels.openAttachment;
      expect(button.getAttribute('aria-label')).toBe(`${label} · ${row.title}`);
      expectIcon(
        get(button, '.zb-native-icon'),
        `item-type/12/light/attachment-${attachment}`,
        `item-type/12/dark/attachment-${attachment}`,
      );
      button.click();
      expect(open.mock.calls).toEqual([[item, 'attachment']]);
    },
  );

  it('keeps blank editable cells visually empty and accessible', () => {
    const { render, edit } = fixture();
    const properties: Property[] = [
      { key: 'Memo', type: 'text' },
      { key: 'Status', type: 'single-select' },
      { key: 'Topics', type: 'multi-select' },
    ];
    for (const property of properties) {
      const value = property.type === 'multi-select' ? [] : null;
      const column = `property:${property.key}` as const;
      const cell = render(row, column, property, value);
      const button = get<HTMLButtonElement>(cell, 'button');
      expect(cell.textContent).toBe('');
      expect(button.getAttribute('aria-label')).toBe(`Edit · ${property.key} · A Paper`);
      button.click();
      expect(edit).toHaveBeenLastCalledWith(row, column, property, value, cell, button);
      expect(render({ ...row, writable: false }, column, property, value).textContent).toBe('');
    }
    expect(render(row, 'tags', undefined, []).textContent).toBe('');
    expect(render(row, 'year', undefined, '').textContent).toBe('');
    expect(render(row, 'type', undefined, '').textContent).toBe('');
  });

  it('provides independently focusable localized title actions without replacing locate', () => {
    const { render, open } = fixture();
    const cell = render(row, 'title', undefined, row.title);
    document.body.append(cell);
    const locate = get<HTMLButtonElement>(cell, '.zb-item-title');
    const controls = Array.from(cell.querySelectorAll<HTMLButtonElement>('.zb-title-action'));
    expect(controls.map((button) => button.textContent)).toEqual(['Open', 'Open PDF']);
    expect(controls.every((button) => button.querySelector('[aria-hidden=true]'))).toBe(true);
    expect(controls.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Open · A Paper',
      'Open PDF · A Paper',
    ]);
    controls[0]!.focus();
    expect(document.activeElement).toBe(controls[0]);
    locate.click();
    controls[0]!.click();
    controls[1]!.click();
    expect(open.mock.calls).toEqual([
      [row, false],
      [row, false],
      [row, true],
    ]);
    const noPdf = render({ ...row, pdf: false }, 'title', undefined, row.title);
    expect(noPdf.querySelectorAll('.zb-title-action')).toHaveLength(1);
  });

  it('adds PDF progress to the title only while the display setting is on', () => {
    let shown = true;
    const { render } = fixture(document, true, undefined, {
      language: 'zh-CN',
      showReadingProgress: () => shown,
    });
    const reading = { ...row, readingPage: 9, readingPages: 14, readingProgress: '64.285714' };
    const selector = '.zb-reading-progress';
    const title = render(reading, 'title', undefined, reading.title);
    const bar = get(title, selector);
    expect(bar.title).toBe('第 9/14 页 · 64%');
    expect(bar.getAttribute('aria-label')).toBe(bar.title);
    expect(bar.style.getPropertyValue('--zb-reading-percent')).toBe('64.285714%');
    expect(
      render({ ...reading, pdf: false }, 'title', undefined, reading.title).querySelector(selector),
    ).toBeNull();
    shown = false;
    expect(render(reading, 'title', undefined, reading.title).querySelector(selector)).toBeNull();
    shown = true;
    for (const [percent, page, label] of [
      [0, undefined, '未开始'],
      [1, 1, '第 1/100 页 · 1%'],
      [100, 100, '第 100/100 页 · 100%'],
    ] as const) {
      const item = {
        ...row,
        readingProgress: String(percent),
        readingPage: page,
        readingPages: 100,
      };
      const progress = get(render(item, 'title', undefined, item.title), selector);
      expect(progress.title).toBe(label);
      expect(progress.hasAttribute('data-started')).toBe(percent > 0);
      expect(progress.style.getPropertyValue('--zb-reading-percent')).toBe(
        percent ? `${percent}%` : '',
      );
    }
  });

  it('formats numeric progress and distinguishes unknown totals from unread PDFs', () => {
    const { render } = fixture();
    const progress = (item: Row) =>
      render(item, 'readingProgress', undefined, item.readingProgress ?? null);
    const known = progress({
      ...row,
      readingPage: 9,
      readingPages: 14,
      readingProgress: '64.285714',
    });
    expect(known.textContent).toBe('64%');
    expect(known.title).toBe('Page 9/14 · 64%');
    const unknown = progress({ ...row, readingPage: 9, readingProgress: '' });
    expect(unknown.textContent).toBe('—');
    expect(unknown.title).toBe('Page 9 · Total pages unknown');
    const unread = progress({ ...row, readingProgress: '0' });
    expect(unread.textContent).toBe('0%');
    expect(unread.title).toBe('Not started');
    const noPDF = progress({ ...row, pdf: false });
    expect(noPDF.textContent).toBe('');
    expect(noPDF.title).toBe('');
  });

  it('creates decorative field icons in the supplied document', () => {
    const doc = document.implementation.createDocument(
      'http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul',
      'window',
    );
    const native = createFieldIcon(doc, 'title');
    const custom = createFieldIcon(doc, 'property:Rating', 'number');
    expect(native.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(custom.ownerDocument).toBe(doc);
    expect(custom.getAttribute('width')).toBe('13');
    expect(custom.getAttribute('aria-hidden')).toBe('true');
    expect(custom.querySelector('path')?.getAttribute('d')).not.toBe(
      native.querySelector('path')?.getAttribute('d'),
    );
    const icon = (column: Parameters<typeof createFieldIcon>[1]) => createFieldIcon(doc, column);
    expect(icon('dateModified').querySelector('path')?.getAttribute('d')).toBe(
      icon('accessDate').querySelector('path')?.getAttribute('d'),
    );
    const customDate = createFieldIcon(doc, 'property:Submitted', 'date');
    expect(customDate.querySelector('path')?.getAttribute('d')).toBe(
      icon('dateModified').querySelector('path')?.getAttribute('d'),
    );
    expect(icon('citationKey').querySelector('path')?.getAttribute('d')).not.toBe(
      icon('collections').querySelector('path')?.getAttribute('d'),
    );
    const pdf = icon('pdf');
    expect(pdf.ownerDocument).toBe(doc);
    expect(pdf.namespaceURI).toBe('http://www.w3.org/1999/xhtml');
    expect(pdf.classList.contains('zb-field-icon')).toBe(true);
    expectIcon(pdf, 'item-type/12/light/attachment-pdf', 'item-type/12/dark/attachment-pdf');
    expectIcon(icon('notesCount'), '16/universal/note');
    expectIcon(icon('attachmentsCount'), '16/universal/attachment');
    expectIcon(icon('tags'), '16/universal/tag');
    expectIcon(icon('doi'), '16/universal/link');
    expectIcon(icon('url'), '16/universal/link');
  });

  it('marks numeric cells, badges item types, and passes the original edit value', () => {
    const { render, edit } = fixture();
    const score: Property = { key: 'Score', type: 'number' };
    const number = render(row, 'property:Score', score, '0.25');
    const year = render(row, 'year', undefined, row.year);
    const type = render(row, 'type', undefined, row.type);
    const opener = get<HTMLButtonElement>(number, 'button.zb-cell-button');
    expect(number.classList.contains('zb-cell-number')).toBe(true);
    expect(year.classList.contains('zb-cell-number')).toBe(true);
    expect(type.classList.contains('zb-cell-number')).toBe(false);
    expect(get(type, '.zb-type-badge').textContent).toBe(row.type);
    expect(opener.dataset.column).toBe('property:Score');
    expect(opener.dataset.focus).toBe('cell:42:property:Score');
    expect(opener.getAttribute('aria-label')).toBe('Edit · Score · A Paper: 0.25');
    opener.click();
    expect(edit).toHaveBeenCalledWith(row, 'property:Score', score, '0.25', number, opener);
  });

  it.each([
    ['journalArticle', '期刊文章', 'journal-article'],
    ['bookSection', '图书章节', 'book-section'],
    ['tvBroadcast', '电视广播', 'tv-broadcast'],
    ['constructor', 'Custom type', 'document'],
  ])(
    'maps stable item type %s without interpreting its translated label',
    (itemType, type, asset) => {
      const { render } = fixture();
      const cell = render({ ...row, itemType, type }, 'type', undefined, type);
      const badge = get(cell, '.zb-type-badge');
      expect(badge.dataset.itemType).toBe(itemType);
      expect(get(badge, '.zb-type-label').textContent).toBe(type);
      expect(cell.title).toBe(type);
      expectIcon(
        get(badge, '.zb-native-icon'),
        `item-type/16/light/${asset}`,
        `item-type/16/dark/${asset}`,
      );
    },
  );

  it('shows consistent reading-state colors in single and multi-select cells', () => {
    const { render } = fixture();
    const options = ['Unread', 'In review', 'Done', 'Simulation'];
    const property: Property = { key: 'Reading State', type: 'single-select', options };
    const single = options.map((value) =>
      get(render(row, 'property:Reading State', property, value), '.zb-cell-pill'),
    );
    expect(single.slice(0, 3).map((node) => node.dataset.tone)).toEqual([
      'neutral',
      'amber',
      'green',
    ]);
    const reversed = [...options].reverse();
    const multiple = render(
      { ...row, writable: false },
      'property:Reading State',
      { ...property, type: 'multi-select', options: reversed },
      reversed,
    );
    for (const [index, node] of Array.from(
      multiple.querySelectorAll<HTMLElement>('.zb-cell-pill:not(.zb-cell-pill-more)'),
    ).entries()) {
      expect(node.textContent).toBe(reversed[index]);
      expect(node.dataset.tone).toBe(single[options.length - 1 - index]?.dataset.tone);
    }
    expect(
      get(render(row, 'tags', undefined, ['Done']), '.zb-cell-pill').dataset.tone,
    ).toBeUndefined();
  });

  it('paints only trusted tag hex or palette tones and resets existing pills in place', () => {
    const color = '--zb-native-tag-color';
    const tagColor = vi.fn<NonNullable<CellActions['tagColor']>>((_, name) => {
      if (name === 'Topic A') return { native: '#F1a2b3', tone: 'orange' };
      if (name === 'Topic B') return { tone: 'teal' };
      if (name === 'Long Topic C') return { native: '#ffcc99; color: red', tone: 'rose' };
      return undefined;
    });
    const { render, paintColors } = fixture(document, true, tagColor);
    const cell = render(row, 'tags', undefined, [...row.tags, 'Neutral']);
    const [native, palette, invalid, neutral, more] =
      cell.querySelectorAll<HTMLElement>('.zb-cell-pill');
    expect(tagColor).toHaveBeenCalledWith(row, 'Topic A');
    expect(native!.style.getPropertyValue(color)).toBe('#F1a2b3');
    expect(native!.dataset.tone).toBeUndefined();
    expect(palette!.dataset.tone).toBe('teal');
    expect(invalid!.style.getPropertyValue(color)).toBe('');
    expect(invalid!.dataset.tone).toBe('rose');
    expect(neutral!.style.getPropertyValue(color)).toBe('');
    expect(neutral!.dataset.tone).toBeUndefined();

    more!.textContent = '+1';
    tagColor
      .mockClear()
      .mockImplementation((_, name) => (name === 'Topic A' ? { tone: 'green' } : undefined));
    paintColors(row, 'tags', undefined, cell);
    expect(tagColor).not.toHaveBeenCalledWith(row, '+1');
    expect(native!.style.getPropertyValue(color)).toBe('');
    expect(native!.dataset.tone).toBe('green');
    expect(palette!.dataset.tone).toBeUndefined();
    expect(palette!.textContent).toBe('Topic B');

    tagColor.mockImplementation((_, name) =>
      name === 'Topic A' ? { native: '#123456' } : undefined,
    );
    paintColors(row, 'tags', undefined, cell);
    expect(native!.style.getPropertyValue(color)).toBe('#123456');
    expect(native!.dataset.tone).toBeUndefined();
  });

  it('repaints existing option pills with an override and restores the auto tone when reset', () => {
    const { render, paintColors } = fixture();
    const column = 'property:Status';
    const property: Property = { key: 'Status', type: 'single-select' };
    const cell = render(row, column, property, 'Done');
    const pill = get(cell, '.zb-cell-pill');
    expect(pill.dataset.tone).toBe('green');
    paintColors(row, column, { ...property, optionColors: { Done: 'sky' } }, cell);
    expect(pill.dataset.tone).toBe('sky');
    paintColors(row, column, property, cell);
    expect(pill.dataset.tone).toBe('green');
  });

  it('uses own manual option colors and falls back for missing or inherited entries', () => {
    const { render } = fixture();
    const colors = Object.assign(Object.create({ Done: 'rose' }), { Unread: 'violet' });
    Object.defineProperty(colors, '__proto__', { value: 'teal', enumerable: true });
    const property: Property = { key: 'Status', type: 'single-select', optionColors: colors };
    const tone = (value: string) =>
      get(render(row, 'property:Status', property, value), '.zb-cell-pill').dataset.tone;
    expect(tone('Unread')).toBe('violet');
    expect(tone('Done')).toBe('green');
    expect(tone('__proto__')).toBe('teal');
    const fallback = tone('Simulation');
    expect(fallback).toBeDefined();
    const multi = render(row, 'property:Status', { ...property, type: 'multi-select' }, [
      'Unread',
      'Done',
      'Simulation',
    ]);
    expect(
      Array.from(
        multi.querySelectorAll<HTMLElement>('.zb-cell-pill:not(.zb-cell-pill-more)'),
        (pill) => pill.dataset.tone,
      ),
    ).toEqual(['violet', 'green', fallback]);
  });

  it('keeps read-only values non-interactive and toggles editable checkboxes on Enter', () => {
    const { render, edit, toggle } = fixture();
    const reviewed: Property = { key: 'Reviewed', type: 'checkbox' };
    const memo: Property = { key: 'Memo', type: 'text' };
    const readOnly = { ...row, writable: false };
    const locked = render(readOnly, 'property:Reviewed', reviewed, true);
    const note = render(readOnly, 'property:Memo', memo, 'Keep this text');
    expect(locked.textContent).toBe('Yes');
    expect(locked.title).toBe('Read-only');
    expect(locked.querySelector('input')).toBeNull();
    expect(note.textContent).toBe('Keep this text');
    expect(note.title).toBe('Read-only');
    expect(note.querySelector('button')).toBeNull();

    const cell = render(row, 'property:Reviewed', reviewed, null);
    const table = document.createElement('table');
    table.insertRow().append(cell);
    document.body.append(table);
    const checkbox = get<HTMLInputElement>(cell, 'input[type="checkbox"]');
    expect(checkbox.checked).toBe(false);
    expect(checkbox.dataset.column).toBe('property:Reviewed');
    expect(checkbox.dataset.focus).toBe('cell:42:property:Reviewed');
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    checkbox.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(checkbox.checked).toBe(true);
    checkbox.click();
    expect(toggle.mock.calls).toEqual([
      [row, reviewed, true],
      [row, reviewed, false],
    ]);
    expect(edit).not.toHaveBeenCalled();
  });

  it('keeps the full list in the edit label and fits the largest prefix plus exact overflow', () => {
    const { render, fitPills, edit } = fixture();
    const workspace = document.createElement('div');
    workspace.className = 'zb-workspace';
    const table = document.createElement('table');
    const cell = render(row, 'tags', undefined, row.tags);
    table.insertRow().append(cell);
    workspace.append(table);
    document.body.append(workspace);
    const opener = get<HTMLButtonElement>(cell, 'button');
    const strip = get(opener, '.zb-cell-pills');
    const pills = Array.from(strip.querySelectorAll<HTMLElement>('.zb-cell-pill'));
    const more = get(strip, '.zb-cell-pill-more');
    const widths = [44, 40, 36];
    let available = 120;
    strip.style.columnGap = '6px';
    vi.spyOn(strip, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, 0, available, 0),
    );
    pills.forEach((pill, index) => {
      vi.spyOn(pill, 'getBoundingClientRect').mockImplementation(() => {
        const width = widths[index] ?? (pill.textContent === '+2' ? 58 : 24);
        return new DOMRect(0, 0, pill.hidden ? 0 : width, 0);
      });
    });
    const visible = () => pills.filter((pill) => !pill.hidden).map((pill) => pill.textContent);

    fitPills(table);
    expect(visible()).toEqual(['Topic A', 'Topic B', '+1']);
    expect(more.title).toBe(row.tags.join('; '));
    expect(opener.getAttribute('aria-label')).toBe(
      'Edit · tags · A Paper: Topic A; Topic B; Long Topic C',
    );
    opener.click();
    expect(edit).toHaveBeenCalledWith(row, 'tags', undefined, row.tags, cell, opener);

    available = 119;
    fitPills(table);
    expect(visible()).toEqual(['Topic A', '+2']);
    available = 98;
    fitPills(table);
    expect(visible()).toEqual(['+3']);
    workspace.dataset.density = 'wrap';
    fitPills(table);
    expect(visible()).toEqual(['+3']);
    workspace.dataset.density = 'dense';
    available = 132;
    fitPills(table);
    expect(visible()).toEqual(row.tags);
  });

  it('keeps collection pills read-only with the full names available after clipping', () => {
    const { render, fitPills } = fixture();
    const values = ['Algorithms and Systems', 'Special Topics'];
    const table = document.createElement('table');
    const cell = render(row, 'collections', undefined, values);
    table.insertRow().append(cell);
    document.body.append(table);
    expect(cell.querySelector('button')).toBeNull();
    const strip = get(cell, '.zb-cell-pills');
    const pills = Array.from(strip.querySelectorAll<HTMLElement>('.zb-cell-pill'));
    strip.style.columnGap = '3px';
    vi.spyOn(strip, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 68, 0));
    pills.forEach((pill, index) => {
      vi.spyOn(pill, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(0, 0, index === 2 ? 21 : 40, 0),
      );
    });
    fitPills(table);
    expect(pills.filter((pill) => !pill.hidden).map((pill) => pill.textContent)).toEqual([
      values[0],
      '+1',
    ]);
    expect(pills.map((pill) => pill.title)).toEqual([...values, values.join('; ')]);
    expect(strip.title).toBe(values.join('; '));
    expect(render(row, 'collections', undefined, []).childNodes).toHaveLength(0);
  });

  it('renders both kinds of select values as exact pills, including in read-only rows', () => {
    const { render } = fixture();
    const status: Property = { key: 'Status', type: 'single-select' };
    const methods: Property = { key: 'Methods', type: 'multi-select' };
    const single = render(row, 'property:Status', status, 'In progress');
    expect(get(single, '.zb-cell-pill').textContent).toBe('In progress');
    const values = ['Case study', 'Simulation'];
    const multi = render({ ...row, writable: false }, 'property:Methods', methods, values);
    expect(multi.title).toBe('Read-only');
    expect(multi.querySelector('button')).toBeNull();
    expect(get(multi, '.zb-cell-pills').title).toContain('Case study; Simulation');
    expect(
      Array.from(multi.querySelectorAll('.zb-cell-pill:not([hidden])'), (pill) => pill.textContent),
    ).toEqual(values);
  });
});
