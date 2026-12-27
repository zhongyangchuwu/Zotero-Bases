// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Column, Row } from '../src/contracts';
import { createPopover } from '../src/popover';
import type { ReviewData } from '../src/review-export';
import { createReviewMenu } from '../src/review-menu';
import { createReviewStore, defaultReviewSettings } from '../src/review-preferences';
import { preferences } from './settings-fixture';

const row: Row = Object.freeze({
  id: 1,
  title: 'A | B',
  creators: 'Ana Smith',
  year: '2024',
  source: '',
  type: 'Article',
  writable: true,
  pdf: true,
  added: '',
  tags: [],
  readingProgress: '52',
  annotationsCount: '3',
  extra: 'Rating: 4\nCitation Key: foo_bar',
});
const pref = 'extensions.zotero-bases.export.v1';
const dispose: (() => void)[] = [];
afterEach(() => {
  for (const close of dispose.splice(0)) close();
  document.body.replaceChildren();
});

function openMenu(
  store = createReviewStore(preferences().prefs),
  view: Column[] = ['year', 'title'],
  rows = [row],
) {
  const surface = document.body.appendChild(document.createElement('main'));
  const popovers = createPopover(surface);
  dispose.push(popovers.dispose);
  const copy = vi.fn((_text: string) => true);
  const save = vi.fn(async () => true);
  const lookup = vi.fn((_id: number): string | undefined => undefined);
  const snapshot: ReviewData = {
    title: 'Methods',
    language: 'en',
    columns: view,
    sections: [{ rows }],
    properties: [{ key: 'Rating', type: 'rating' }],
    columnName: (column) => column.replace('property:', ''),
  };
  const menu = createReviewMenu(document, {
    language: 'en',
    popovers,
    copy,
    status: vi.fn(),
    review: { store, lookup, save, note: vi.fn() },
    snapshot: () => snapshot,
    selected: () => new Set(),
    destination: () => undefined,
  });
  surface.append(menu.trigger);
  menu.trigger.click();
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => {
    const node = surface.querySelector<T>(selector);
    if (!node) throw new Error(`Missing ${selector}`);
    return node;
  };
  const control = (name: string) => get<HTMLInputElement>(`[data-export="${name}"]`);
  const fill = (name: string, value: string) => {
    const node = control(name);
    node.value = value;
    node.dispatchEvent(
      new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }),
    );
  };
  const column = (name: Column, action?: 'up' | 'down') =>
    get(
      `.zb-review-column[data-column="${name}"] ${action ? `[data-export="${action}"]` : 'input'}`,
    );
  const preview = () => get('.zb-review-preview').textContent!;
  const feedback = () => get('.zb-review-feedback').textContent;
  const hint = () => get('.zb-review-hint').textContent;
  return {
    trigger: menu.trigger,
    popovers,
    copy,
    save,
    lookup,
    control,
    fill,
    column,
    preview,
    feedback,
    hint,
  };
}

describe('review column selection and local settings', () => {
  it('keeps checked columns and order through preset edits, replacement, deletion and a fresh store', () => {
    const { prefs, values } = preferences();
    const initial: Column[] = ['year', 'property:Rating', 'title'];
    const m = openMenu(createReviewStore(prefs), initial);
    expect(m.preview()).toContain('| 2024 | 4/5 | A \\| B |');
    m.column('title', 'up').click();
    expect(document.activeElement).toBe(m.column('title', 'up'));
    m.column('year').click();
    m.column('readingProgress').click();
    m.column('annotationsCount').click();
    m.column('citationKey').click();
    expect(m.preview()).toContain('| A \\| B | 4/5 | 52% | 3 | [@foo_bar] |');
    m.fill('name', '  Related Work 精简表  ');
    m.control('save-preset').click();
    expect(document.activeElement).toBe(m.control('preset'));
    expect(m.control('name').value).toBe('');
    const before = m.preview();
    m.control('reset').click();
    expect(m.preview()).toContain('| year | Rating | title |');
    m.fill('name', '方法对比矩阵');
    m.control('save-preset').click();
    m.column('year', 'down').click();
    expect(m.control('name').value).toBe('方法对比矩阵');
    m.control('save-preset').click();
    m.fill('preset', 'Related Work 精简表');
    expect(m.preview()).toBe(before);
    m.fill('preset', '方法对比矩阵');
    expect(m.preview()).toContain('| Rating | year | title |');
    m.control('delete-preset').click();
    expect(document.activeElement).toBe(m.control('preset'));
    m.fill('preset', 'Related Work 精简表');
    m.control('pandoc').click();
    expect(m.preview()).toContain('| foo_bar |');
    m.fill('format', 'latex');
    m.fill('command', 'citet');
    m.fill('citation', 'inline');
    m.fill('placeholder', '–');
    m.control('wrap').click();
    m.control('skeleton').click();
    m.control('header').click();
    const latex = m.preview();
    expect(latex).toContain(String.raw`A \textbar{} B \citet{foo_bar}`);
    expect(latex).not.toContain('\\midrule');
    expect(m.lookup).toHaveBeenCalledTimes(1);
    expect(initial).toEqual(['year', 'property:Rating', 'title']);
    m.control('close').click();
    expect(document.activeElement).toBe(m.trigger);
    const saved = JSON.parse(values.get(pref) as string);
    const columns = [
      'title',
      'property:Rating',
      'readingProgress',
      'annotationsCount',
      'citationKey',
    ];
    expect(saved).toMatchObject({
      version: 1,
      columns,
      format: 'latex',
      citation: 'inline',
      command: 'citet',
      placeholder: '–',
      header: false,
      skeleton: true,
      wrap: true,
      pandoc: false,
      presets: [{ name: 'Related Work 精简表', columns }],
    });
    expect([...values.keys()]).toEqual([pref]);
    expect(values.get(pref)).not.toContain('foo_bar');
    const next = openMenu(createReviewStore(prefs), initial);
    expect(next.preview()).toBe(latex);
    expect(next.control('preset').value).toBe('Related Work 精简表');
    expect(next.control('format').value).toBe('latex');
    expect(next.control('placeholder').value).toBe('–');
  });

  it('skips renamed or removed custom fields without shifting cells or destroying the named preset', () => {
    const { prefs } = preferences();
    const store = createReviewStore(prefs);
    const stale: Column[] = ['year', 'property:Old', 'title'];
    store.write({
      ...defaultReviewSettings(stale),
      presets: [
        { name: 'One', columns: stale },
        { name: 'Gone', columns: ['property:Old'] },
      ],
      preset: 'One',
    });
    const m = openMenu(store, ['title', 'property:Rating']);
    expect(m.hint()).toMatch(/Skipped 1/);
    expect(m.preview()).toBe('| year | title |\n| ---: | :--- |\n| 2024 | A \\| B |\n');
    m.fill('preset', 'Gone');
    expect(m.preview()).toBe('');
    expect(m.control('copy-markdown').disabled).toBe(true);
    expect(m.control('save-markdown').disabled).toBe(true);
    expect(m.hint()).toContain('Select a column');
    m.control('reset').click();
    expect(m.hint()).toBe('');
    expect(m.preview()).toContain('| A \\| B | 4/5 |');
    expect(store.read([]).presets[0]!.columns).toEqual(stale);
  });

  it('copies and saves the exact preview, handles cancelled and failed writes, and keeps keyboard focus', async () => {
    const m = openMenu(undefined, ['source', 'citationKey']);
    m.fill('placeholder', '');
    m.fill('format', 'typst');
    expect(m.preview()).toContain('[], [@foo_bar]');
    const copy = m.control('copy-typst');
    const save = m.control('save-typst');
    copy.focus();
    copy.click();
    expect(m.copy).toHaveBeenCalledWith(m.preview());
    expect(m.feedback()).toContain('Copied Typst');
    expect(document.activeElement).toBe(copy);
    save.focus();
    save.click();
    await Promise.resolve();
    expect(m.save).toHaveBeenCalledWith(
      expect.objectContaining({ columns: ['source', 'citationKey'] }),
      'typst',
      m.preview(),
    );
    expect(m.feedback()).toContain('Saved Typst');
    expect(document.activeElement).toBe(save);
    m.save.mockResolvedValueOnce(false);
    save.click();
    await Promise.resolve();
    expect(m.feedback()).not.toContain('Saved');
    m.save.mockRejectedValueOnce(new Error('disk full'));
    save.click();
    await Promise.resolve();
    expect(m.feedback()).toContain('Could not export');
    m.copy.mockReturnValueOnce(false);
    copy.click();
    expect(m.feedback()).toContain('Could not export');
    save.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
    );
    expect(document.activeElement).toBe(m.control('scope'));
    m.control('scope').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }),
    );
    expect(document.activeElement).toBe(save);
    m.popovers.consumeEscape(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.activeElement).toBe(m.trigger);
  });

  it('blocks empty results or zero selected columns without turning either into a full export', () => {
    const empty = openMenu(undefined, ['title'], []);
    expect(empty.control('copy-markdown').disabled).toBe(true);
    expect(empty.preview()).toBe('');
    const m = openMenu(undefined, ['title']);
    m.column('title').click();
    expect(m.preview()).toBe('');
    m.control('copy-markdown').click();
    expect(m.copy).not.toHaveBeenCalled();
    m.column('year').click();
    expect(m.preview()).toBe('| year |\n| ---: |\n| 2024 |\n');
  });

  it('isolates damaged, future and inaccessible preferences and never interpolates arbitrary commands', () => {
    const { prefs, values } = preferences();
    const store = createReviewStore(prefs);
    for (const raw of ['{', 'null', '[]', '{"version":2,"columns":["year"]}']) {
      values.set(pref, raw);
      expect(store.read(['title']).columns).toEqual(['title']);
    }
    values.set(
      pref,
      JSON.stringify({
        version: 1,
        format: 'latex',
        columns: ['title', 'title'],
        command: 'input{file}',
        placeholder: 'x\ny',
        header: 'no',
        presets: [null, { name: 'x', columns: [42] }],
      }),
    );
    const settings = store.read(['citationKey']);
    expect(settings).toMatchObject({
      columns: ['citationKey'],
      command: 'cite',
      header: true,
      presets: [],
    });
    expect(settings.placeholder).not.toContain('\n');
    expect(openMenu(store, ['citationKey']).preview()).toContain('\\cite{foo_bar}');
    const fail = () => {
      throw new Error('preferences unavailable');
    };
    const m = openMenu(createReviewStore({ get: fail, set: fail }));
    m.fill('format', 'typst');
    expect(m.feedback()).toContain('Could not remember');
    m.control('copy-typst').click();
    expect(m.copy).toHaveBeenCalledWith(expect.stringContaining('#table('));
  });
});
