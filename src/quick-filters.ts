import type { Catalog, Filter, Property, Row, View } from './contracts';
import { messages, type Language } from './i18n';
import type { Popover } from './popover';
import { queryCatalog } from './query';

const words = {
  quick: ['Quick filters', '快捷筛选'],
  pdf: ['Has PDF', '有 PDF'],
  unread: ['Unread', '未开始阅读'],
  reading: ['Reading', '阅读中'],
  notes: ['Has notes', '有笔记'],
  week: ['Added · 7 days', '近 7 天添加'],
  month: ['Added · 30 days', '近 30 天添加'],
  unfiled: ['Unfiled', '未归类'],
  high: ['Rating ≥ 4', '高分 ≥ 4'],
  pin: ['Pin a tag or single-select value', '固定标签或单选条件'],
  unpin: ['Unpin', '取消固定'],
  clear: ['Clear quick filters', '清空快捷筛选'],
  none: ['No matching tags or options', '没有匹配的标签或选项'],
  invalid: ['Unavailable', '不可用'],
} as const;
const presets = ['pdf', 'unread', 'reading', 'notes', 'week', 'month', 'unfiled', 'high'] as const;
const pinKey = (filter: Filter) => JSON.stringify([filter.column, filter.operator, filter.value]);
const pinLabel = (filter: Filter) =>
  filter.column === 'tags'
    ? `#${filter.value}`
    : `${filter.column.slice('property:'.length)}: ${filter.value}`;

export function validPin(filter: Filter, catalog: Catalog, properties: readonly Property[]) {
  if (filter.column === 'tags')
    return filter.operator === 'contains' && catalog.tags.has(filter.value);
  return (
    filter.operator === 'equals' &&
    properties.some(
      (field) =>
        field.type === 'single-select' &&
        `property:${field.key}` === filter.column &&
        field.options?.includes(filter.value),
    )
  );
}

interface QuickOptions {
  language: Language;
  view(): View;
  properties(): readonly Property[];
  catalog(): Catalog | undefined;
  rating(row: Row): number;
  change(): void;
  save(pins: readonly Filter[]): void;
  popovers: Popover;
}

/** Quick filters narrow the result *after* saved predicates; in particular, an
 * OR group cannot accidentally absorb a temporary constraint. Only pins persist. */
export function createQuickFilters(doc: Document, options: QuickOptions) {
  const t = messages(words, options.language);
  const active = new Set<string>();
  const controls = new Map<string, HTMLButtonElement>();
  function node<K extends keyof HTMLElementTagNameMap>(tag: K, className: string) {
    const element = doc.createElementNS(
      'http://www.w3.org/1999/xhtml',
      tag,
    ) as HTMLElementTagNameMap[K];
    element.className = className;
    return element;
  }
  function button(key: string, label: string, run: () => void) {
    const control = node('button', 'zb-quick-chip');
    control.type = 'button';
    control.textContent = label;
    control.dataset.quick = key;
    control.addEventListener('click', run);
    return control;
  }
  const root = node('div', 'zb-quick');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', t('quick'));
  const chips = node('div', 'zb-quick-chips');
  const pins = node('div', 'zb-quick-pins');
  const toggle = button('toggle', '', () => {
    chips.hidden = !chips.hidden;
    refresh();
  });
  toggle.className = 'zb-quick-toggle';
  toggle.setAttribute('aria-label', t('quick'));
  const clear = button('clear', t('clear'), () => {
    active.clear();
    options.change();
  });
  const add = button('pin', '+', choosePin);
  add.title = t('pin');
  add.setAttribute('aria-label', add.title);
  function chip(key: string, label: string) {
    const control = button(key, label, () => {
      if (!active.delete(key)) {
        if (key === 'week') active.delete('month');
        if (key === 'month') active.delete('week');
        if (key === 'unread') active.delete('reading');
        if (key === 'reading') active.delete('unread');
        active.add(key);
      }
      options.change();
    });
    controls.set(key, control);
    return control;
  }
  for (const key of presets) chips.append(chip(key, t(key)));
  chips.append(pins, add);
  root.append(toggle, chips, clear);

  function isPinned(filter: Filter) {
    return options.view().quickFilters?.some((pin) => pinKey(pin) === pinKey(filter)) ?? false;
  }
  function togglePin(filter: Filter) {
    const saved = options.view().quickFilters ?? [];
    if (!isPinned(filter)) {
      chips.hidden = false;
      options.save([...saved, filter]);
    } else options.save(saved.filter((pin) => pinKey(pin) !== pinKey(filter)));
  }
  function choosePin() {
    const catalog = options.catalog();
    if (!catalog) return;
    const pane = node('div', 'zb-pane zb-pin-picker');
    const field = node('input', 'zb-pin-search');
    field.type = 'search';
    field.placeholder = t('pin');
    field.setAttribute('aria-label', t('pin'));
    const list = node('div', 'zb-view-action-list zb-pane-list');
    const values: Filter[] = [];
    for (const property of options.properties()) {
      if (property.type !== 'single-select') continue;
      for (const value of property.options ?? [])
        values.push({ column: `property:${property.key}`, operator: 'equals', value });
    }
    for (const value of catalog.tags) values.push({ column: 'tags', operator: 'contains', value });
    function search() {
      list.replaceChildren();
      const query = field.value.trim().toLocaleLowerCase(options.language);
      for (const filter of values) {
        const label = pinLabel(filter);
        if (query && !label.toLocaleLowerCase(options.language).includes(query)) continue;
        const choice = button('choice', label, () => {
          options.popovers.close();
          togglePin(filter);
        });
        choice.setAttribute('aria-pressed', String(isPinned(filter)));
        list.append(choice);
        if (list.childElementCount === 80) break;
      }
      if (!list.childElementCount) list.textContent = t('none');
    }
    field.addEventListener('input', search);
    field.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) list.querySelector('button')?.click();
    });
    search();
    pane.append(field, list);
    options.popovers.open(add, pane, { initialFocus: () => field });
  }

  let lastPins = '';
  function refresh() {
    const saved = options.view().quickFilters ?? [];
    const catalog = options.catalog();
    const properties = options.properties();
    const state = JSON.stringify(
      saved.map((filter) => [pinKey(filter), !!catalog && validPin(filter, catalog, properties)]),
    );
    if (state !== lastPins) {
      lastPins = state;
      pins.replaceChildren();
      for (const key of controls.keys()) if (key.startsWith('[')) controls.delete(key);
      for (const filter of saved) {
        const label = pinLabel(filter);
        const group = node('span', 'zb-quick-pin');
        const pin = chip(pinKey(filter), label);
        pin.disabled = !catalog || !validPin(filter, catalog, properties);
        pin.title = pin.disabled ? `${label} · ${t('invalid')}` : label;
        const remove = button('unpin', '×', () => togglePin(filter));
        remove.setAttribute('aria-label', `${t('unpin')} · ${label}`);
        group.append(pin, remove);
        pins.append(group);
      }
      for (const key of active)
        if (!controls.has(key) || (catalog && controls.get(key)?.disabled)) active.delete(key);
    }
    for (const [key, control] of controls)
      control.setAttribute('aria-pressed', String(active.has(key)));
    toggle.textContent = `${chips.hidden ? '▸' : '▾'} ${t('quick')}${active.size ? ` · ${active.size}` : ''}`;
    toggle.setAttribute('aria-expanded', String(!chips.hidden));
    add.disabled = !catalog;
    clear.hidden = !active.size;
  }
  function filter(rows: readonly Row[]) {
    if (!active.size) return rows;
    const catalog = options.catalog()!;
    const view = options.view();
    const filters = (view.quickFilters ?? []).filter((filter) => active.has(pinKey(filter)));
    if (active.has('week') || active.has('month'))
      filters.push({
        column: 'added',
        operator: 'withinDays',
        value: active.has('week') ? '7' : '30',
      });
    if (active.has('pdf')) filters.push({ column: 'pdf', operator: 'equals', value: 'true' });
    if (active.has('notes')) filters.push({ column: 'notesCount', operator: 'gte', value: '1' });
    if (filters.length)
      rows = queryCatalog(
        { ...catalog, rows },
        { ...view, filters, filterLogic: 'and', filterGroups: undefined, sorts: [] },
        options.properties(),
        options.language,
      ).rows;
    const unfiled = active.has('unfiled');
    const high = active.has('high');
    const unread = active.has('unread');
    const reading = active.has('reading');
    if (!unfiled && !high && !unread && !reading) return rows;
    return rows.filter(
      (row) =>
        (!unfiled ||
          (!row.deleted &&
            !row.inPublications &&
            !(row.collectionIDs ?? row.collections)?.length)) &&
        (!high || options.rating(row) >= 4) &&
        (!unread || (row.pdf && row.readingPage === undefined)) &&
        (!reading ||
          (row.pdf &&
            row.readingPage !== undefined &&
            (row.readingPages === undefined || row.readingPage < row.readingPages))),
    );
  }
  return {
    root,
    refresh,
    filter,
    isPinned,
    togglePin,
    reset: () => active.clear(),
    enabled: () => active.size > 0,
  };
}
