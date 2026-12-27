import { choiceTone, createBoardFieldRenderer } from './cell-renderers';
import {
  DEFAULT_COLUMNS,
  isNativeColumn,
  type Column,
  type GallerySize,
  type Property,
  type Row,
  type View,
} from './contracts';
import { readProperty } from './extra';
import { createFieldIcon } from './field-icons';
import type { RowGroup } from './grouping';
import type { Language } from './i18n';
import {
  adjacentReadingRow,
  packReadingBands,
  type ReadingBand,
  type ReadingRows,
} from './reading-layout';
import { createReadingProgressBar } from './reading-progress';
import { createAttachmentIcon } from './semantic-icons';
import type { resolveTagColors } from './tag-colors';
import { VirtualLayout } from './virtual-layout';

export interface ReadingCardsModel {
  view: View;
  rows: readonly Row[];
  groups?: readonly RowGroup[];
  folded: ReadonlySet<RowGroup['value']>;
  properties: readonly Property[];
  columns: readonly Column[];
  resetScroll: boolean;
  loading: boolean;
  emptyMessage?: string;
  revision: number;
}

export interface ReadingCardsOptions {
  language: Language;
  checkbox(row: Row): HTMLInputElement;
  selected: ReadonlySet<number>;
  active(): number | undefined;
  activate(id: number): void;
  open(row: Row): void;
  rate(row: Row, stars: number): void;
  rating(row: Row): number;
  tagColor: ReturnType<typeof resolveTagColors>;
  columnName(column: Column): string;
  menu(row: Row, anchor: HTMLElement, mode: 'collection' | 'more'): void;
  groupLabel(group: RowGroup): string;
  aggregate(rows: readonly Row[]): string;
  toggleGroup(group: RowGroup): void;
  thumbnail?(
    id: number,
    signal: AbortSignal,
  ): Promise<{ url: string; source: 'memory' | 'disk' | 'render' } | undefined>;
}

const XHTML = 'http://www.w3.org/1999/xhtml';
const CARD = '.zb-reading-card[data-item-id]';
const EDITABLE =
  'input, select, textarea, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"]';
const BASIC = new Set<Column>(DEFAULT_COLUMNS);
const SIZES: Record<GallerySize, { width: number; cover: number }> = {
  S: { width: 10.25, cover: 9.5 },
  M: { width: 13.25, cover: 13.5 },
  L: { width: 17.5, cover: 19 },
};
const words = {
  digest: ['Digest', '摘要'],
  gallery: ['Gallery', '画廊'],
  untitled: ['Untitled', '无标题'],
  loading: ['Loading items…', '正在载入条目…'],
  empty: ['No items in this view.', '此视图中没有条目。'],
  expandAbstract: ['Show abstract', '展开摘要'],
  collapseAbstract: ['Hide full abstract', '收起摘要'],
  openPDF: ['Open PDF', '打开 PDF'],
  noPDF: ['No PDF', '无 PDF'],
  collection: ['Collections', '分类'],
  more: ['More actions', '更多操作'],
  rating: ['Rating', '评分'],
  yes: ['Yes', '是'],
  no: ['No', '否'],
} as const;

type Mode = 'digest' | 'gallery';
type Field = { column: Column; property?: Property; label: string };
interface Cover {
  pdfID?: number;
  node: HTMLElement;
  design: HTMLElement;
  request?: AbortController;
}
interface Card {
  node: HTMLElement;
  row: Row;
  check: HTMLInputElement;
  paint: number;
  cover?: Cover;
}
interface BandNode {
  node: HTMLElement;
  group?: RowGroup;
  folded?: boolean;
  paint?: number;
}
interface Geometry {
  columns: number;
  width: number;
  height: number;
  cover: number;
  group: number;
  row: number;
}
interface Anchor {
  key: string;
  id?: number;
  distance: number;
}

export function createReadingCards(root: HTMLElement, options: ReadingCardsOptions) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const zh = options.language === 'zh-CN';
  const text = (key: keyof typeof words) => words[key][zh ? 1 : 0];
  const track = element('div', 'zb-reading-track');
  const message = element('p', 'zb-reading-message');
  message.setAttribute('role', 'status');
  const probe = element('span', 'zb-reading-probe');
  probe.setAttribute('aria-hidden', 'true');
  const layout = new VirtualLayout();
  layout.setDensity('wrap');
  const cards = new Map<number, Card>();
  const mounted = new Map<string, BandNode>();
  const expanded = new Set<number>();
  const drawField = createBoardFieldRenderer(doc, {
    language: options.language,
    tagColor: options.tagColor,
    columnName: options.columnName,
    text: (key) => (Object.hasOwn(words, key) ? text(key as keyof typeof words) : ''),
  });
  let model: ReadingCardsModel | undefined;
  let packed: ReadingRows = { bands: [], positions: new Map() };
  let geometry: Geometry | undefined;
  let mode: Mode = 'digest';
  let fields: Field[] = [];
  let paint = 0;
  let frame: number | undefined;
  let disposed = false;

  const observer =
    win?.ResizeObserver &&
    new win.ResizeObserver((changes) => {
      if (!model || root.hidden) return;
      const anchor = scrollAnchor();
      let changed = false;
      if (
        changes.some(
          ({ target }) =>
            target === root ||
            target === probe ||
            (target === track && track.clientWidth !== geometry?.width),
        )
      ) {
        const next = dimensions(model.view);
        const repack =
          next.columns !== geometry?.columns ||
          next.width !== geometry.width ||
          next.row !== geometry.row;
        changed = repack || next.height !== geometry?.height;
        geometry = next;
        if (repack) {
          layout.clearMeasurements();
          rebuild();
          // A width change can invalidate cached heights even for observed bands
          // that happen to retain exactly the same physical height.
          measureMounted();
        }
      }
      for (const { target } of changes) {
        if (mode === 'digest') {
          const key = (target as HTMLElement).dataset.readingBand;
          if (key && mounted.get(key)?.node === target) {
            const preview = target.querySelector<HTMLElement>(
              '.zb-reading-abstract:not(.zb-reading-abstract-expanded)',
            );
            const toggle = preview?.nextElementSibling as HTMLElement | null;
            if (preview && toggle && preview.clientHeight) {
              toggle.hidden = preview.scrollHeight <= preview.clientHeight;
            }
            changed =
              layout.measure(layout.indexOf(key), target.getBoundingClientRect().height) || changed;
          }
        }
      }
      if (changed || (!mounted.size && packed.bands.length)) paintWindow(anchoredTop(anchor));
    });

  function element<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className: string,
    label?: string,
  ): HTMLElementTagNameMap[K] {
    const node = doc.createElementNS(XHTML, tag) as HTMLElementTagNameMap[K];
    node.className = className;
    if (label) node.textContent = label;
    return node;
  }

  function button(
    action: string,
    label: string,
    handler: (button: HTMLButtonElement) => void,
    glyph?: string,
  ): HTMLButtonElement {
    const node = element('button', 'zb-reading-action', glyph);
    node.type = 'button';
    node.dataset.readingAction = action;
    node.title = label;
    node.setAttribute('aria-label', label);
    node.addEventListener('click', () => handler(node));
    return node;
  }

  function updateFields(next: ReadingCardsModel) {
    const properties = new Map(next.properties.map((property) => [property.key, property]));
    fields = [];
    for (const column of next.columns) {
      if (BASIC.has(column)) continue;
      const property = isNativeColumn(column)
        ? undefined
        : properties.get(column.slice('property:'.length));
      if (property || isNativeColumn(column))
        fields.push({ column, property, label: options.columnName(column) });
    }
  }

  function metadata(row: Row, title: string): HTMLElement {
    const about = element('div', 'zb-reading-about');
    const authors = row.creators ? element('div', 'zb-reading-authors') : undefined;
    if (authors) drawField(authors, row, 'creators', undefined, row.creators);
    if (mode === 'gallery') {
      const year = row.year && `${row.year}${authors ? ' · ' : ''}`;
      if (year) about.append(element('span', 'zb-reading-year', year));
      if (authors) about.append(authors);
      about.title = `${year}${row.creators}`;
    } else {
      if (authors) about.append(authors);
      const citation = element('div', 'zb-reading-citation');
      const label = [row.year, row.source].filter(Boolean).join(' · ');
      if (label) {
        const venue = element('span', 'zb-reading-venue', label);
        venue.title = label;
        citation.append(venue);
      }
      if (row.type) {
        const type = element('span', 'zb-reading-type');
        drawField(type, row, 'type', undefined, row.type);
        citation.append(type);
      }
      if (citation.childElementCount) about.append(citation);
    }
    const header = element('header', 'zb-reading-header');
    const heading = element('h3', 'zb-reading-title', title);
    heading.title = title;
    header.append(heading, about);
    return header;
  }

  function abstract(row: Row, value: string): HTMLElement {
    const section = element('div', 'zb-reading-summary');
    const paragraph = element('p', 'zb-reading-abstract', value);
    paragraph.title = value;
    const toggle = button('abstract', text('expandAbstract'), () => {
      if (!expanded.delete(row.id)) expanded.add(row.id);
      sync();
    });
    function sync() {
      const open = expanded.has(row.id);
      const label = text(open ? 'collapseAbstract' : 'expandAbstract');
      paragraph.classList.toggle('zb-reading-abstract-expanded', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', label);
      toggle.title = label;
      toggle.textContent = label;
    }
    sync();
    section.append(paragraph, toggle);
    return section;
  }

  function badges(row: Row): HTMLElement {
    const list = element('div', 'zb-reading-badges');
    if (row.tags.length) {
      const tags = element('span', 'zb-reading-tags');
      tags.dataset.column = 'tags';
      drawField(tags, row, 'tags', undefined, row.tags);
      list.append(tags);
    }
    for (const { column, property, label } of fields) {
      if (column === 'readingProgress' && !row.pdf) continue;
      const value = property
        ? readProperty(row.extra, property)
        : isNativeColumn(column)
          ? (row[column] ?? null)
          : null;
      if (
        column !== 'readingProgress' &&
        (value === null || value === '' || (Array.isArray(value) && value.length === 0))
      )
        continue;
      const badge = element('span', 'zb-reading-field');
      badge.dataset.column = column;
      const body = element('span', 'zb-reading-field-value');
      if (property?.type === 'rating') body.textContent = `${value}/5`;
      else drawField(body, row, column, property, value);
      if (!body.childElementCount && !body.textContent) continue;
      badge.append(element('span', 'zb-reading-field-name', label), body);
      badge.title = `${label}: ${body.title || body.textContent}`;
      list.append(badge);
    }
    return list;
  }

  function quickActions(row: Row): HTMLElement {
    const actions = element('div', 'zb-reading-actions');
    if (row.pdf) {
      const pdf = button('open', text('openPDF'), () => options.open(row));
      pdf.append(createAttachmentIcon(doc, 'pdf'));
      actions.append(pdf);
    }
    const rating = element('div', 'zb-reading-rating');
    rating.setAttribute('role', 'group');
    rating.setAttribute('aria-label', text('rating'));
    const current = options.rating(row);
    for (let stars = 1; stars <= 5; stars++) {
      const label = zh ? `${stars} 星` : `${stars} ${stars === 1 ? 'star' : 'stars'}`;
      const rate = button(`rate-${stars}`, label, () => options.rate(row, stars));
      const star = createFieldIcon(doc, 'property:rating', 'rating');
      star.classList.add('zb-reading-star');
      rate.append(star);
      rate.disabled = !row.writable;
      rate.setAttribute('aria-pressed', String(stars === current));
      rate.toggleAttribute('data-filled', stars <= current);
      rating.append(rate);
    }
    actions.append(rating);
    if (mode === 'digest') {
      const collection = button('collection', text('collection'), (node) =>
        options.menu(row, node, 'collection'),
      );
      collection.append(createFieldIcon(doc, 'collections'));
      const more = button('more', text('more'), (node) => options.menu(row, node, 'more'), '⋯');
      actions.append(collection, more);
    }
    return actions;
  }

  function makeCover(row: Row, title: string, reuse: Cover | undefined): Cover {
    const cover = reuse ?? {
      pdfID: row.pdfID,
      node: element('div', 'zb-reading-cover'),
      design: element('div', 'zb-reading-cover-design'),
    };
    cover.node.setAttribute('aria-hidden', 'true');
    cover.node.dataset.tone = choiceTone(row.source || row.year || row.type);
    cover.node.title = title;
    const kicker = [row.type, row.year].filter(Boolean).join(' · ');
    const heading = element('span', 'zb-reading-cover-title', title);
    cover.design.replaceChildren(heading);
    if (kicker) cover.design.prepend(element('span', 'zb-reading-cover-kicker', kicker));
    if (row.source) {
      const venue = element('span', 'zb-reading-cover-venue', row.source);
      venue.title = row.source;
      cover.design.append(venue);
    }
    if (!row.pdf) cover.design.append(element('span', 'zb-reading-cover-status', text('noPDF')));
    if (!reuse) cover.node.append(cover.design);
    return cover;
  }

  function loadCover(card: Card) {
    const { cover } = card;
    const load = options.thumbnail;
    if (!load || !cover || cover.pdfID === undefined || cover.request || !card.node.isConnected)
      return;
    const controller = new win!.AbortController();
    cover.request = controller;
    const { signal } = controller;
    const isLive = () => !signal.aborted && cover.node.isConnected;
    const id = cover.pdfID;
    void (async () => {
      try {
        const result = await load(id, signal);
        if (!result || !isLive()) return;
        const image = element('img', 'zb-reading-thumbnail');
        image.alt = '';
        image.draggable = false;
        image.decoding = 'async';
        image.dataset.source = result.source;
        image.addEventListener(
          'load',
          () => {
            if (isLive()) cover.node.dataset.ready = '';
          },
          { once: true },
        );
        image.addEventListener('error', () => image.remove(), { once: true });
        cover.node.append(image);
        image.src = result.url;
      } catch {
        // The citation cover remains usable if the attachment cannot be rendered.
      }
    })();
  }

  function renderCard(row: Row): Card {
    const previous = cards.get(row.id);
    if (previous?.row === row && previous.paint === paint) return previous;
    const node = previous?.node ?? element('article', 'zb-reading-card');
    const title = row.title || text('untitled');
    node.setAttribute('aria-label', title);
    node.dataset.itemId = String(row.id);
    node.draggable = row.writable;
    const check = previous?.row === row ? previous.check : options.checkbox(row);
    check.classList.add('zb-reading-select');
    check.tabIndex = 0;
    check.dataset.readingAction = 'select';
    const body = element('div', 'zb-reading-body');
    body.append(metadata(row, title));
    const footer = element('footer', 'zb-reading-footer');
    const actions = quickActions(row);
    let cover: Cover | undefined;
    if (mode === 'gallery') {
      const reuse = previous?.cover?.pdfID === row.pdfID ? previous?.cover : undefined;
      cover = makeCover(row, title, reuse);
      if (!reuse) previous?.cover?.request?.abort();
      footer.append(actions);
      body.append(footer);
      node.replaceChildren(cover.node, body, check);
    } else {
      previous?.cover?.request?.abort();
      const value = model?.view.hideAbstracts ? undefined : row.abstract?.trim();
      if (value) body.append(abstract(row, value));
      const tags = badges(row);
      if (tags.childElementCount) footer.append(tags);
      footer.append(actions);
      body.append(footer);
      node.replaceChildren(body, check);
      if (!model?.view.hideReadingProgress) {
        const progress = createReadingProgressBar(doc, row, options.language);
        if (progress) node.prepend(progress);
      }
    }
    const card = { node, row, check, paint, cover };
    cards.set(row.id, card);
    return card;
  }

  function groupButton(entry: Extract<ReadingBand, { kind: 'group' }>) {
    const { group, folded } = entry;
    const label = options.groupLabel(group);
    const toggle = element('button', 'zb-reading-group');
    toggle.type = 'button';
    toggle.title = label;
    toggle.setAttribute('aria-expanded', String(!folded));
    const chevron = element('span', 'zb-reading-chevron', folded ? '▸' : '▾');
    chevron.setAttribute('aria-hidden', 'true');
    toggle.append(
      chevron,
      element('span', 'zb-reading-group-name', label),
      element('span', 'zb-reading-group-count', String(group.rows.length)),
    );
    const aggregate = options.aggregate(group.rows);
    if (aggregate) toggle.append(element('span', 'zb-reading-group-aggregate', aggregate));
    toggle.addEventListener('click', () => options.toggleGroup(group));
    return toggle;
  }

  function dimensions(view: View): Geometry {
    const em = Number.parseFloat(win?.getComputedStyle(root).fontSize ?? '') || 16;
    const width = track.clientWidth || root.clientWidth || 64 * em;
    const height = root.clientHeight || 32 * em;
    const size = SIZES[view.gallerySize ?? 'M'];
    const columns =
      mode === 'gallery' ? Math.max(1, Math.floor((width / em - 0.85) / (size.width + 0.65))) : 1;
    return {
      columns,
      width,
      height,
      cover: size.cover * em,
      group: 3 * em,
      row: (mode === 'gallery' ? size.cover + 7.1 : 11) * em,
    };
  }

  function rebuild() {
    if (!model || !geometry) return;
    packed = model.loading
      ? { bands: [], positions: new Map() }
      : packReadingBands(model.rows, model.groups, model.folded, geometry.columns);
    layout.setRowHeight(geometry.row);
    layout.replace(packed.bands);
    for (let index = 0; index < packed.bands.length; index++) {
      if (packed.bands[index]?.kind === 'group') layout.measure(index, geometry.group);
    }
    track.style.setProperty('--zb-reading-columns', String(geometry.columns));
    track.style.setProperty('--zb-reading-cover-height', `${geometry.cover}px`);
  }

  function measureMounted(): boolean {
    if (mode !== 'digest') return false;
    let changed = false;
    for (const [key, { node }] of mounted) {
      const index = layout.indexOf(key);
      if (packed.bands[index]?.kind === 'item') {
        changed = layout.measure(index, node.getBoundingClientRect().height) || changed;
      }
    }
    return changed;
  }

  function scrollAnchor(): Anchor | undefined {
    const index = layout.indexAt(root.scrollTop);
    const entry = packed.bands[index];
    if (!entry) return;
    return {
      key: entry.key,
      id: entry.kind === 'item' ? entry.row.id : undefined,
      distance: root.scrollTop - layout.offset(index),
    };
  }

  function anchoredTop(anchor: Anchor | undefined): number {
    if (!anchor) return root.scrollTop;
    const index =
      anchor.id === undefined
        ? layout.indexOf(anchor.key)
        : (packed.positions.get(anchor.id)?.band ?? -1);
    if (index < 0) return root.scrollTop;
    const top = layout.offset(index);
    const height = layout.offset(index + 1) - top;
    return top + Math.min(anchor.distance, Math.max(0, height - 1));
  }

  function syncSelection(tabID?: number) {
    const current = options.active();
    let tab = tabID ?? current;
    if (tab === undefined || !cards.has(tab)) {
      const index = layout.indexAt(root.scrollTop);
      tab = undefined;
      for (let band = Math.max(0, index); band < packed.bands.length; band++) {
        const entry = packed.bands[band]!;
        if (!mounted.has(entry.key)) break;
        if (entry.kind !== 'item') continue;
        tab = entry.row.id;
        break;
      }
    }
    root.tabIndex = tab === undefined ? 0 : -1;
    for (const [id, { check, node }] of cards) {
      check.checked = options.selected.has(id);
      node.dataset.selected = String(check.checked);
      node.toggleAttribute('data-current', id === current);
      node.tabIndex = id === tab ? 0 : -1;
    }
  }

  function paintWindow(requestedTop = root.scrollTop, pin?: number) {
    if (!model || !geometry || root.hidden) return;
    const top = Math.max(0, Math.min(requestedTop, layout.totalHeight - geometry.height));
    const trackHeight = `${layout.totalHeight}px`;
    if (track.style.height !== trackHeight) track.style.height = trackHeight;
    if (root.scrollTop !== top) root.scrollTop = top;
    const activeElement = doc.activeElement as HTMLElement | null;
    const focusedBand = activeElement?.closest<HTMLElement>('[data-reading-band]');
    const focusedCard = activeElement?.closest<HTMLElement>(CARD);
    const ownsFocus = !!focusedBand && track.contains(focusedBand);
    const focusID = ownsFocus && focusedCard ? Number(focusedCard.dataset.itemId) : undefined;
    const focusKey = ownsFocus ? focusedBand.dataset.readingBand : undefined;
    const action = ownsFocus ? activeElement?.dataset.readingAction : undefined;
    const focusIndex =
      focusID !== undefined
        ? packed.positions.get(focusID)?.band
        : focusKey
          ? layout.indexOf(focusKey)
          : undefined;
    const pinIndex = pin === undefined ? undefined : packed.positions.get(pin)?.band;
    const { start, end } = layout.window(top, geometry.height, geometry.height * 0.4);
    const indices: number[] = [];
    for (let index = start; index < end; index++) indices.push(index);
    for (const index of [focusIndex, pinIndex]) {
      if (
        index !== undefined &&
        index >= 0 &&
        (index < start || index >= end) &&
        !indices.includes(index)
      )
        indices.push(index);
    }
    if (indices.length > end - start) indices.sort((a, b) => a - b);
    const keepBands = new Set(indices.map((index) => packed.bands[index]!.key));
    for (const [key, { node }] of mounted) {
      if (keepBands.has(key)) continue;
      observer?.unobserve(node);
      node.remove();
      mounted.delete(key);
    }
    const keepCards = new Set<number>();
    let cursor = track.firstChild;
    for (const index of indices) {
      const entry = packed.bands[index]!;
      let item = mounted.get(entry.key);
      if (!item) {
        const node = element('div', 'zb-reading-band');
        node.dataset.readingBand = entry.key;
        item = { node };
        mounted.set(entry.key, item);
      }
      const { node } = item;
      const start = layout.offset(index);
      const fixed = entry.kind === 'group' || mode === 'gallery';
      node.style.top = `${start}px`;
      node.style.height = fixed ? `${layout.offset(index + 1) - start}px` : '';
      node.classList.toggle('zb-reading-band-items', entry.kind === 'item');
      if (entry.kind === 'group') {
        if (item.group !== entry.group || item.folded !== entry.folded || item.paint !== paint) {
          node.replaceChildren(groupButton(entry));
          item.group = entry.group;
          item.folded = entry.folded;
          item.paint = paint;
        }
      } else {
        let child = node.firstChild;
        function place(row: Row) {
          const card = renderCard(row);
          keepCards.add(row.id);
          if (card.node !== child) node.insertBefore(card.node, child);
          child = card.node.nextSibling;
        }
        place(entry.row);
        if (entry.rest) for (const row of entry.rest) place(row);
        while (child) {
          const next = child.nextSibling;
          node.removeChild(child);
          child = next;
        }
        if (fixed) observer?.unobserve(node);
        else observer?.observe(node);
      }
      if (node !== cursor) track.insertBefore(node, cursor);
      cursor = node.nextSibling;
    }
    for (const [id, card] of cards) {
      if (keepCards.has(id)) loadCover(card);
      else {
        card.cover?.request?.abort();
        cards.delete(id);
      }
    }
    syncSelection(pin);
    if (ownsFocus && activeElement !== doc.activeElement) {
      const card = focusID === undefined ? undefined : cards.get(focusID)?.node;
      const control =
        card && action
          ? card.querySelector<HTMLElement>(`[data-reading-action="${action}"]:not(:disabled)`)
          : undefined;
      const group =
        focusKey && !focusedCard ? mounted.get(focusKey)?.node.firstElementChild : undefined;
      const fallback = track.querySelector<HTMLElement>(`${CARD}[tabindex="0"]`);
      (control ?? card ?? (group as HTMLElement | undefined) ?? fallback ?? root).focus({
        preventScroll: true,
      });
    }
  }

  function schedule() {
    if (!model || !win) return;
    if (frame !== undefined) return;
    frame = win.requestAnimationFrame(() => {
      frame = undefined;
      paintWindow();
    });
  }

  function focusItem(id: number): boolean {
    const position = packed.positions.get(id);
    if (!position || !geometry || root.hidden) return false;
    const { band } = position;
    const { height } = geometry;
    const top = root.scrollTop;
    function revealTop() {
      const start = layout.offset(band);
      const end = layout.offset(band + 1);
      // An expanded abstract can be taller than the viewport. Keep its title visible.
      return start < top || end - start > height ? start : Math.max(top, end - height);
    }
    const next = revealTop();
    if (Math.abs(next - top) > 0.5 || !cards.has(id)) {
      // Position and mount in the same turn. Queuing smooth scroll here loses
      // consecutive key presses when the compositor is still on the old band.
      paintWindow(next, id);
      if (measureMounted()) paintWindow(revealTop(), id);
    }
    options.activate(id);
    syncSelection(id);
    cards.get(id)!.node.focus({ preventScroll: true });
    return true;
  }

  function key(event: KeyboardEvent) {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.keyCode === 229 ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.shiftKey
    )
      return;
    const target = event.target as Element | null;
    if (!target?.closest || target.closest(EDITABLE) || root.hidden) return;
    const node = target.closest<HTMLElement>(CARD);
    if (!node) return;
    const id = Number(node.dataset.itemId);
    const row = cards.get(id)?.row;
    if (!row) return;
    const direction = event.key === 'j' ? 'ArrowDown' : event.key === 'k' ? 'ArrowUp' : event.key;
    if (direction !== event.key && root.closest('[data-triage]')) return;
    const next = adjacentReadingRow(packed, id, direction, mode === 'gallery');
    if (next) focusItem(next.id);
    else if (!event.repeat && event.key.toLowerCase() === 'o' && row.pdf) options.open(row);
    else if (!event.repeat && row.writable && /^[1-5]$/.test(event.key))
      options.rate(row, Number(event.key));
    else if (
      !['ArrowUp', 'ArrowDown'].includes(direction) &&
      !(mode === 'gallery' && ['ArrowLeft', 'ArrowRight'].includes(direction))
    )
      return;
    event.preventDefault();
    event.stopPropagation();
  }

  root.addEventListener('scroll', schedule, { passive: true });
  root.addEventListener('focusin', schedule);
  root.addEventListener('focusout', schedule);
  root.addEventListener('keydown', key);

  function render(next: ReadingCardsModel) {
    if (disposed) return;
    const previous = model;
    const nextMode = next.view.layout === 'gallery' ? 'gallery' : 'digest';
    const changedView = previous?.view.id !== next.view.id || mode !== nextMode;
    const reset = next.resetScroll || changedView;
    const anchor = reset ? undefined : scrollAnchor();
    const columnsChanged =
      !previous ||
      previous.columns.length !== next.columns.length ||
      next.columns.some((column, index) => column !== previous.columns[index]);
    const fieldsChanged = columnsChanged || previous?.properties !== next.properties;
    const abstractsChanged =
      Boolean(previous?.view.hideAbstracts) !== Boolean(next.view.hideAbstracts);
    const progressChanged =
      Boolean(previous?.view.hideReadingProgress) !== Boolean(next.view.hideReadingProgress);
    if (changedView) expanded.clear();
    if (fieldsChanged) updateFields(next);
    if (
      changedView ||
      fieldsChanged ||
      abstractsChanged ||
      progressChanged ||
      previous?.revision !== next.revision
    )
      paint++;
    if (!previous) {
      root.replaceChildren(message, track, probe);
      observer?.observe(root);
      observer?.observe(track);
      observer?.observe(probe);
    }
    model = next;
    mode = nextMode;
    root.dataset.layout = mode;
    if (mode === 'gallery') root.dataset.gallerySize = next.view.gallerySize ?? 'M';
    else delete root.dataset.gallerySize;
    root.setAttribute('aria-label', text(mode));
    root.setAttribute('aria-busy', String(next.loading));
    message.hidden = !next.loading && (next.groups ? next.groups.length > 0 : next.rows.length > 0);
    message.textContent = message.hidden
      ? ''
      : next.loading
        ? text('loading')
        : (next.emptyMessage ?? text('empty'));
    track.hidden = next.loading;
    const size = dimensions(next.view);
    if (changedView || size.width !== geometry?.width || fieldsChanged || abstractsChanged)
      layout.clearMeasurements();
    geometry = size;
    rebuild();
    paintWindow(reset ? 0 : anchoredTop(anchor));
    if (measureMounted()) paintWindow(reset ? 0 : anchoredTop(anchor));
  }

  function clear() {
    if (frame !== undefined) win?.cancelAnimationFrame(frame);
    frame = undefined;
    model = undefined;
    geometry = undefined;
    observer?.disconnect();
    for (const { cover } of cards.values()) cover?.request?.abort();
    cards.clear();
    mounted.clear();
    expanded.clear();
    fields = [];
    packed = { bands: [], positions: new Map() };
    layout.replace(packed.bands);
    layout.clearMeasurements();
    track.replaceChildren();
    root.replaceChildren();
    root.scrollTop = 0;
    root.removeAttribute('tabindex');
    root.removeAttribute('aria-busy');
    root.removeAttribute('aria-label');
    delete root.dataset.layout;
    delete root.dataset.gallerySize;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    clear();
    root.removeEventListener('scroll', schedule);
    root.removeEventListener('focusin', schedule);
    root.removeEventListener('focusout', schedule);
    root.removeEventListener('keydown', key);
  }

  return {
    render,
    focusItem,
    syncSelection: () => {
      if (model) syncSelection();
    },
    clear,
    dispose,
  };
}
