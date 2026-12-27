import type { CollectionChange, LibraryScope, Row } from './contracts';
import type { Language } from './i18n';
import type { Popover } from './popover';

export interface ShellState {
  readonly leftOpen?: boolean;
  readonly rightOpen?: boolean;
  readonly leftWidth?: number;
  readonly rightWidth?: number;
}

interface ShellOptions {
  surface: HTMLElement;
  top: HTMLElement;
  panel: HTMLElement;
  language: Language;
  popovers: Popover;
  initial: ShellState;
  onChange: (state: ShellState) => void;
  navigate: (scope: string) => void;
  manage: (change: CollectionChange) => Promise<string>;
  dragRows: () => readonly Row[];
  drop: (target: LibraryScope, move: boolean) => void;
  error: () => void;
  visibility: () => void;
}

const labels = {
  en: {
    library: 'Library',
    inspector: 'Item details',
    filter: 'Filter collections',
    empty: 'No matching collections',
    actions: 'Collection actions',
    resizeLibrary: 'Resize library sidebar',
    resizeInspector: 'Resize item details sidebar',
    create: 'New Collection',
    subcollection: 'New Subcollection',
    rename: 'Rename Collection',
    delete: 'Delete Collection',
    name: 'Collection name',
    cancel: 'Cancel',
    save: 'Save',
    deletePrompt: (name: string) =>
      `Delete “${name}” and its subcollections? Items will remain in the library.`,
  },
  'zh-CN': {
    library: '文库',
    inspector: '条目详情',
    filter: '筛选分类',
    empty: '没有匹配的分类',
    actions: '分类操作',
    resizeLibrary: '调整文库侧栏宽度',
    resizeInspector: '调整条目详情侧栏宽度',
    create: '新建分类',
    subcollection: '新建子分类',
    rename: '重命名分类',
    delete: '删除分类',
    name: '分类名称',
    cancel: '取消',
    save: '保存',
    deletePrompt: (name: string) => `要删除「${name}」及其子分类吗？条目仍会保留在文库中。`,
  },
};

// At Zotero's minimum main-window width leave the whole table behind a drawer.
const DRAWER_THRESHOLD = 960;
const PANEL_MIN = 520;
const GRIP = 8;
const WIDTHS = {
  left: { min: 164, max: 400, default: 220 },
  right: { min: 240, max: 560, default: 320 },
};
type Side = keyof typeof WIDTHS;
type Layout = 'docked' | 'overlay' | 'closed';
type Command = 'create' | 'rename' | 'delete';

let nextShell = 0;

export function createLibraryShell(options: ShellOptions) {
  const { surface, top, panel, language, popovers, initial } = options;
  const doc = surface.ownerDocument;
  const view = doc.defaultView;
  const t = labels[language];
  const counts = new Intl.NumberFormat(language);
  const id = `zb-library-shell-${++nextShell}`;
  const dragType = `application/x-zotero-bases-rows-${nextShell}`;
  let dragSequence = 0;
  let disposed = false;

  function element<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className?: string,
    text?: string,
  ) {
    const node = doc.createElementNS(
      'http://www.w3.org/1999/xhtml',
      tag,
    ) as HTMLElementTagNameMap[K];
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function button(label: string, action?: () => void, className?: string): HTMLButtonElement {
    const node = element('button', className, label);
    node.type = 'button';
    if (action) node.addEventListener('click', action);
    return node;
  }

  const shell = element('div', 'zb-shell');
  const center = panel;
  const library = element('nav', 'zb-library');
  library.id = `${id}-library`;
  library.setAttribute('aria-label', t.library);
  const inspector = element('aside', 'zb-inspector');
  inspector.id = `${id}-inspector`;
  inspector.setAttribute('aria-label', t.inspector);
  inspector.tabIndex = -1;
  const title = element('div', 'zb-tree-heading', t.library);
  const path = element('div', 'zb-tree-path');
  path.hidden = true;
  const filter = element('input', 'zb-tree-filter');
  filter.type = 'search';
  filter.placeholder = t.filter;
  filter.setAttribute('aria-label', t.filter);
  const tree = element('div', 'zb-library-tree');
  tree.setAttribute('role', 'tree');
  tree.setAttribute('aria-label', t.library);
  const empty = element('div', 'zb-tree-empty', t.empty);
  empty.hidden = true;
  library.append(title, path, filter, tree, empty);

  let leftOpen = initial.leftOpen ?? true;
  let mounted = false;
  let rightOpen = initial.rightOpen ?? false;
  let triageInspector: boolean | undefined;
  let leftDrawer = false;
  let available = 0;
  const widths = {
    left: normalizeWidth('left', initial.leftWidth),
    right: normalizeWidth('right', initial.rightWidth),
  };
  const modes: Record<Side, Layout> = { left: 'closed', right: 'closed' };
  const sides = {
    left: makeSide('left', library, t.library, t.resizeLibrary),
    right: makeSide('right', inspector, t.inspector, t.resizeInspector),
  };
  const resize = view?.ResizeObserver && new view.ResizeObserver(measure);
  let resizeDrag:
    | {
        side: Side;
        pointer: number;
        origin: number;
        width: number;
        initial: number;
        direction: number;
        limit: number;
      }
    | undefined;

  function normalizeWidth(side: Side, width?: number): number {
    const bounds = WIDTHS[side];
    return width !== undefined && Number.isFinite(width)
      ? Math.min(bounds.max, Math.max(bounds.min, Math.round(width)))
      : bounds.default;
  }

  function remember(): void {
    options.onChange({ leftOpen, rightOpen, leftWidth: widths.left, rightWidth: widths.right });
  }

  function makeSide(side: Side, content: HTMLElement, label: string, resizeLabel: string) {
    const wrapper = element('div', `zb-shell-side zb-shell-${side}`);
    const grip = element('div', `zb-shell-grip zb-${side}-grip`);
    grip.tabIndex = 0;
    grip.setAttribute('role', 'separator');
    grip.setAttribute('aria-orientation', 'vertical');
    grip.setAttribute('aria-label', resizeLabel);
    grip.setAttribute('aria-controls', content.id);
    wrapper.append(content, grip);
    const toggle = button(
      '',
      side === 'left'
        ? toggleLibrary
        : () => {
            toggleInspector();
            if (modes.right === 'overlay') inspector.focus({ preventScroll: true });
          },
      `zb-tool-icon zb-${side === 'left' ? 'library' : 'inspector'}-toggle`,
    );
    toggle.title = label;
    toggle.setAttribute('aria-label', label);
    toggle.setAttribute('aria-controls', content.id);
    const icon = element('span', 'zb-shell-toggle-icon');
    icon.setAttribute('aria-hidden', 'true');
    toggle.append(icon);
    if (side === 'left') top.prepend(toggle);
    else top.append(toggle);
    grip.addEventListener('keydown', (event) => resizeWithKey(side, event));
    grip.addEventListener('pointerdown', (event) => startResize(side, event));
    grip.addEventListener('pointermove', moveResize);
    grip.addEventListener('pointerup', endResize);
    grip.addEventListener('pointercancel', endResize);
    grip.addEventListener('lostpointercapture', endResize);
    return { wrapper, grip, toggle };
  }

  function leftFits(): boolean {
    return (
      !available ||
      available >=
        Math.max(
          DRAWER_THRESHOLD,
          PANEL_MIN + widths.left + GRIP + (rightOpen ? widths.right + GRIP : 0),
        )
    );
  }

  function rightFits(): boolean {
    return !available || available >= Math.max(DRAWER_THRESHOLD, PANEL_MIN + widths.right + GRIP);
  }

  function measure(): void {
    const width = shell.getBoundingClientRect().width;
    if (mounted && available === width) return;
    available = width;
    updateLayout();
  }

  function maxWidth(side: Side): number {
    const bounds = WIDTHS[side];
    if (!available) return bounds.max;
    const other = side === 'left' ? 'right' : 'left';
    const space =
      modes[side] === 'overlay'
        ? available - GRIP
        : available - PANEL_MIN - GRIP - (modes[other] === 'docked' ? widths[other] + GRIP : 0);
    return Math.max(bounds.min, Math.min(bounds.max, Math.floor(space)));
  }

  function updateLayout(): void {
    const wasOpen = inspectorOpen();
    if (leftFits() || (rightOpen && !rightFits())) leftDrawer = false;
    const next: Record<Side, Layout> = {
      left:
        triageInspector !== undefined
          ? 'closed'
          : leftDrawer
            ? 'overlay'
            : leftFits() && leftOpen
              ? 'docked'
              : 'closed',
      right: (triageInspector ?? rightOpen) ? (rightFits() ? 'docked' : 'overlay') : 'closed',
    };
    for (const side of ['left', 'right'] as const) {
      const { wrapper, toggle } = sides[side];
      const mode = next[side];
      const open = mode !== 'closed';
      if (!open && modes[side] !== 'closed') {
        const focused = doc.activeElement;
        const returnFocus =
          wrapper.contains(focused) || (side === 'left' && context?.pane.contains(focused));
        if (side === 'left') {
          closeContext(false);
          paintDrop();
        }
        if (returnFocus) toggle.focus({ preventScroll: true });
      }
      // Preserve overlay positioning through the exit transition.
      if (open) wrapper.dataset.position = mode;
      wrapper.dataset.open = String(open);
      wrapper.toggleAttribute('inert', !open);
      wrapper.setAttribute('aria-hidden', String(!open));
      toggle.setAttribute('aria-expanded', String(open));
      wrapper.style.setProperty('--zb-side-width', `${widths[side]}px`);
      modes[side] = mode;
    }
    for (const side of ['left', 'right'] as const) {
      const max = maxWidth(side);
      const value = Math.min(widths[side], max);
      sides[side].grip.setAttribute('aria-valuemin', String(WIDTHS[side].min));
      sides[side].grip.setAttribute('aria-valuemax', String(max));
      sides[side].grip.setAttribute('aria-valuenow', String(value));
    }
    if (mounted && wasOpen !== inspectorOpen()) options.visibility();
  }

  function toggleLibrary(): void {
    if (leftDrawer) {
      leftDrawer = false;
    } else if (leftFits()) {
      leftOpen = !leftOpen;
      remember();
    } else {
      // On the smallest windows only one overlay is open at a time.
      const closesInspector = rightOpen && !rightFits();
      const changesPreference = !leftOpen || closesInspector;
      if (closesInspector) rightOpen = false;
      leftOpen = true;
      leftDrawer = !leftFits();
      if (changesPreference) remember();
    }
    updateLayout();
    if (leftDrawer) filter.focus({ preventScroll: true });
  }

  function toggleInspector(open = !(triageInspector ?? rightOpen)): void {
    if ((triageInspector ?? rightOpen) === open) return;
    if (triageInspector !== undefined) triageInspector = open;
    else {
      rightOpen = open;
      remember();
    }
    updateLayout();
  }

  function inspectorOpen(): boolean {
    return modes.right !== 'closed';
  }

  function changeWidth(side: Side, width: number, limit = maxWidth(side)): boolean {
    const value = normalizeWidth(side, Math.min(width, limit));
    if (value === widths[side]) return false;
    widths[side] = value;
    updateLayout();
    return true;
  }

  function resizeDirection(side: Side): number {
    const rtl = view?.getComputedStyle(shell).direction === 'rtl';
    return (side === 'left') !== rtl ? 1 : -1;
  }

  function resizeWithKey(side: Side, event: KeyboardEvent): void {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const limit = maxWidth(side);
    const current = Math.min(widths[side], limit);
    const step = (event.shiftKey ? 32 : 8) * resizeDirection(side);
    let width: number;
    switch (event.key) {
      case 'ArrowLeft':
        width = current - step;
        break;
      case 'ArrowRight':
        width = current + step;
        break;
      case 'Home':
        width = WIDTHS[side].min;
        break;
      case 'End':
        width = limit;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (changeWidth(side, width, limit)) remember();
  }

  function startResize(side: Side, event: PointerEvent): void {
    if (event.button !== 0 || resizeDrag || modes[side] === 'closed') return;
    const { grip } = sides[side];
    const limit = maxWidth(side);
    event.preventDefault();
    grip.focus({ preventScroll: true });
    grip.setPointerCapture(event.pointerId);
    resizeDrag = {
      side,
      pointer: event.pointerId,
      origin: event.clientX,
      width: Math.min(widths[side], limit),
      initial: widths[side],
      direction: resizeDirection(side),
      limit,
    };
    shell.setAttribute('data-resizing', '');
  }

  function moveResize(event: PointerEvent): void {
    const drag = resizeDrag;
    if (
      !drag ||
      drag.pointer !== event.pointerId ||
      (event.clientX === drag.origin && widths[drag.side] === drag.initial)
    )
      return;
    changeWidth(drag.side, drag.width + (event.clientX - drag.origin) * drag.direction, drag.limit);
  }

  function endResize(event: PointerEvent): void {
    if (resizeDrag?.pointer !== event.pointerId) return;
    const { side, pointer, initial } = resizeDrag;
    resizeDrag = undefined;
    shell.removeAttribute('data-resizing');
    const { grip } = sides[side];
    if (grip.hasPointerCapture(pointer)) grip.releasePointerCapture(pointer);
    if (widths[side] !== initial) remember();
  }

  interface TreeNode {
    item: HTMLElement;
    line: HTMLElement;
    arrow: HTMLElement;
    icon: HTMLElement;
    name: HTMLElement;
    count: HTMLElement;
    group: HTMLElement;
  }
  const nodes = new Map<string, TreeNode>();
  const expansion = new Map<string, boolean>();
  const filterExpansion = new Map<string, boolean>();
  let navigation: readonly LibraryScope[] = [];
  let scopes = new Map<string, LibraryScope>();
  let children = new Map<string | undefined, LibraryScope[]>();
  let active = '';
  let shown: string[] = [];
  let tabStop: string | undefined;

  function mayManage(scope?: LibraryScope): scope is LibraryScope {
    return !!scope?.writable && (scope.kind === 'library' || scope.kind === 'collection');
  }

  function setText(el: HTMLElement, text: string): void {
    if (el.textContent !== text) el.textContent = text;
  }

  function treeNode(scope: LibraryScope): TreeNode {
    const existing = nodes.get(scope.id);
    if (existing) return existing;
    const item = element('div', 'zb-tree-item');
    item.dataset.scope = scope.id;
    item.setAttribute('role', 'treeitem');
    item.tabIndex = -1;
    const line = element('div', 'zb-tree-node');
    const arrow = element('span', 'zb-tree-arrow');
    const icon = element('span', 'zb-tree-icon');
    const name = element('span', 'zb-tree-name');
    const count = element('span', 'zb-tree-count');
    const group = element('div', 'zb-tree-children');
    group.setAttribute('role', 'group');
    for (const decoration of [arrow, icon, name, count])
      decoration.setAttribute('aria-hidden', 'true');
    line.append(arrow, icon, name, count);
    item.append(line, group);
    const node = { item, line, arrow, icon, name, count, group };
    nodes.set(scope.id, node);
    return node;
  }

  function arrange(parent: HTMLElement, ordered: HTMLElement[]): void {
    let next = parent.firstElementChild;
    for (const item of ordered) {
      if (item === next) next = next.nextElementSibling;
      else parent.insertBefore(item, next);
    }
    while (next) {
      const stale = next;
      next = next.nextElementSibling;
      stale.remove();
    }
  }

  function syncTree(focused = scopeAt(doc.activeElement), preferActive = false): void {
    paintDrop();
    const term = filter.value.trim().toLocaleLowerCase(language);
    let matches: Set<string> | undefined;
    if (term) {
      matches = new Set();
      for (const scope of navigation) {
        if (!scope.name.toLocaleLowerCase(language).includes(term)) continue;
        let ancestor: LibraryScope | undefined = scope;
        while (ancestor && !matches.has(ancestor.id)) {
          matches.add(ancestor.id);
          ancestor = ancestor.parent === undefined ? undefined : scopes.get(ancestor.parent);
        }
      }
    }
    shown = [];
    function renderBranch(parent: HTMLElement, parentID: string | undefined, level: number): void {
      const group = children.get(parentID) ?? [];
      const visible = matches ? group.filter(({ id }) => matches.has(id)) : group;
      const ordered: HTMLElement[] = [];
      for (const scope of visible) {
        const node = treeNode(scope);
        const descendants = children.get(scope.id);
        const branches = !!descendants?.some(({ id }) => !matches || matches.has(id));
        const expanded =
          branches &&
          (matches
            ? (filterExpansion.get(scope.id) ?? true)
            : (expansion.get(scope.id) ?? scope.kind === 'library'));
        const count = counts.format(scope.count);
        shown.push(scope.id);
        ordered.push(node.item);
        node.item.dataset.kind = scope.kind;
        node.item.dataset.writable = String(scope.writable);
        node.item.setAttribute('aria-level', String(level));
        node.item.setAttribute('aria-posinset', String(ordered.length));
        node.item.setAttribute('aria-setsize', String(visible.length));
        node.item.setAttribute('aria-selected', String(scope.id === active));
        node.item.setAttribute('aria-label', `${scope.name}, ${count}`);
        if (mayManage(scope)) node.item.setAttribute('aria-haspopup', 'dialog');
        else node.item.removeAttribute('aria-haspopup');
        if (branches) node.item.setAttribute('aria-expanded', String(expanded));
        else node.item.removeAttribute('aria-expanded');
        node.line.title = scope.label;
        node.arrow.toggleAttribute('data-branch', branches);
        setText(node.name, scope.name);
        setText(node.count, count);
        node.group.hidden = !expanded;
        if (expanded) renderBranch(node.group, scope.id, level + 1);
      }
      arrange(parent, ordered);
    }
    renderBranch(tree, undefined, 1);
    empty.hidden = shown.length !== 0;
    const activeStop = shown.includes(active) ? active : undefined;
    const availableStop = shown.includes(tabStop ?? '') ? tabStop : undefined;
    let parent = focused && (scopes.get(focused.id) ?? scopes.get(focused.parent ?? ''));
    while (parent && !shown.includes(parent.id)) parent = scopes.get(parent.parent ?? '');
    const nextStop =
      parent?.id ??
      (preferActive ? activeStop : undefined) ??
      availableStop ??
      activeStop ??
      shown[0];
    setTabStop(nextStop, !!focused);
    const open = context;
    if (open && popovers.isOpen(open.pane)) {
      if (shown.includes(open.id) && mayManage(scopes.get(open.id))) {
        popovers.reanchor(nodes.get(open.id)!.line, open.pane);
      } else closeContext(true);
    }
  }

  function render(nextNavigation: readonly LibraryScope[], scope: string): void {
    const selectBranch = active !== scope || !scopes.has(scope);
    const focused = scopeAt(doc.activeElement);
    navigation = nextNavigation;
    scopes = new Map(navigation.map((entry) => [entry.id, entry]));
    children = new Map();
    for (const entry of navigation) {
      const parent =
        entry.parent !== undefined && scopes.has(entry.parent) ? entry.parent : undefined;
      const siblings = children.get(parent);
      if (siblings) siblings.push(entry);
      else children.set(parent, [entry]);
    }
    for (const id of nodes.keys()) {
      if (!scopes.has(id)) {
        nodes.get(id)?.item.remove();
        nodes.delete(id);
        expansion.delete(id);
        filterExpansion.delete(id);
      }
    }
    if (selectBranch) {
      finishDrag();
      let parent = scopes.get(scope)?.parent;
      while (parent !== undefined) {
        expansion.set(parent, true);
        parent = scopes.get(parent)?.parent;
      }
    }
    active = scope;
    const selected = scopes.get(scope);
    const parentPath = selected && selected.label !== selected.name ? selected.label : '';
    path.hidden = !parentPath;
    path.title = parentPath;
    setText(path, parentPath);
    syncTree(focused, selectBranch);
  }

  function scopeAt(target: EventTarget | null): LibraryScope | undefined {
    const item = (target as Element | null)?.closest?.<HTMLElement>('.zb-tree-item[data-scope]');
    return item && tree.contains(item) ? scopes.get(item.dataset.scope ?? '') : undefined;
  }

  function setTabStop(id: string | undefined, focus = false): void {
    if (tabStop !== id) {
      const previous = tabStop === undefined ? undefined : nodes.get(tabStop);
      if (previous) previous.item.tabIndex = -1;
    }
    tabStop = id;
    const node = id === undefined ? undefined : nodes.get(id);
    if (node) {
      node.item.tabIndex = 0;
      if (focus && doc.activeElement !== node.item) node.item.focus();
    } else if (focus) filter.focus({ preventScroll: true });
  }

  function expand(id: string, open: boolean): void {
    const state = filter.value.trim() ? filterExpansion : expansion;
    state.set(id, open);
    syncTree();
  }

  function choose(scope: LibraryScope): void {
    if (modes.left === 'overlay') {
      leftDrawer = false;
      updateLayout();
    }
    options.navigate(scope.id);
  }

  filter.addEventListener('input', () => {
    filterExpansion.clear();
    syncTree();
  });
  filter.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' || event.isComposing || !shown.length) return;
    event.preventDefault();
    setTabStop(tabStop ?? shown[0], true);
  });
  tree.addEventListener('focusin', (event) => setTabStop(scopeAt(event.target)?.id));
  tree.addEventListener('click', (event) => {
    const scope = scopeAt(event.target);
    if (!scope) return;
    const node = nodes.get(scope.id)!;
    setTabStop(scope.id, true);
    if (node.arrow === event.target && node.item.hasAttribute('aria-expanded')) {
      expand(scope.id, node.item.getAttribute('aria-expanded') !== 'true');
    } else choose(scope);
  });
  tree.addEventListener('keydown', (event) => {
    const scope = scopeAt(event.target);
    if (
      !scope ||
      event.defaultPrevented ||
      event.isComposing ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    )
      return;
    const item = nodes.get(scope.id)!.item;
    const expanded = item.getAttribute('aria-expanded');
    const index = shown.indexOf(scope.id);
    let next: string | undefined;
    switch (event.key) {
      case 'ArrowUp':
        next = shown[index - 1];
        break;
      case 'ArrowDown':
        next = shown[index + 1];
        break;
      case 'Home':
        next = shown[0];
        break;
      case 'End':
        next = shown.at(-1);
        break;
      case 'ArrowLeft':
        if (expanded === 'true') expand(scope.id, false);
        else next = scope.parent;
        break;
      case 'ArrowRight':
        if (expanded === 'false') expand(scope.id, true);
        else if (expanded === 'true') next = shown[index + 1];
        break;
      case 'Enter':
      case ' ':
        if (!event.repeat) choose(scope);
        break;
      case 'ContextMenu':
      case 'F10':
        if ((event.key === 'F10' && !event.shiftKey) || !mayManage(scope)) return;
        openContext(scope);
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (next && shown.includes(next)) setTabStop(next, true);
  });
  tree.addEventListener('contextmenu', (event) => {
    const scope = scopeAt(event.target);
    if (!mayManage(scope)) return;
    event.preventDefault();
    event.stopPropagation();
    const point =
      event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : undefined;
    openContext(scope, point);
  });

  interface Context {
    id: string;
    pane: HTMLElement;
  }
  let context: Context | undefined;

  function closeContext(restore: boolean): void {
    if (context && popovers.isOpen(context.pane)) popovers.close(restore);
    context = undefined;
  }

  function openContext(scope: LibraryScope, point?: { x: number; y: number }): void {
    closeContext(false);
    setTabStop(scope.id, true);
    const pane = element('div', 'zb-pane zb-collection-menu');
    pane.setAttribute('aria-label', `${t.actions}: ${scope.label}`);
    const current = { id: scope.id, pane };
    const create = button(scope.kind === 'library' ? t.create : t.subcollection, () =>
      editCollection(current, 'create'),
    );
    pane.append(create);
    if (scope.kind === 'collection') {
      pane.append(
        button(t.rename, () => editCollection(current, 'rename')),
        button(t.delete, () => editCollection(current, 'delete'), 'zb-danger'),
      );
    }
    context = current;
    popovers.open(nodes.get(scope.id)!.line, pane, {
      ...(point ? { point } : {}),
      initialFocus: () => create,
      returnFocus: () => (shown.includes(scope.id) ? nodes.get(scope.id)!.item : filter),
    });
  }

  function editCollection(current: Context, command: Command): void {
    const { pane, id } = current;
    const scope = scopes.get(id);
    if (!mayManage(scope) || (command !== 'create' && scope.kind !== 'collection')) return;
    const form = element('form', 'zb-collection-editor');
    const actions = element('div', 'zb-collection-editor-actions');
    const submit = button(
      command === 'delete' ? t.delete : t.save,
      undefined,
      command === 'delete' ? 'zb-danger' : undefined,
    );
    submit.type = 'submit';
    const cancel = button(t.cancel, () => closeContext(true));
    const field = command === 'delete' ? undefined : element('input', 'zb-collection-name');
    if (field) {
      const label = element('label', 'zb-collection-field', t.name);
      field.required = true;
      field.value = command === 'rename' ? scope.name : '';
      label.append(field);
      form.append(label);
    } else form.append(element('div', 'zb-collection-confirm', t.deletePrompt(scope.name)));
    actions.append(cancel, submit);
    form.append(actions);
    pane.replaceChildren(form);
    popovers.reanchor(nodes.get(id)!.line, pane);
    if (field) {
      field.focus({ preventScroll: true });
      field.select();
    } else cancel.focus({ preventScroll: true });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (submit.disabled || !popovers.isOpen(pane)) return;
      const latest = scopes.get(id);
      if (!mayManage(latest) || (command !== 'create' && latest.kind !== 'collection')) return;
      const name = field?.value.trim() ?? '';
      if (field && !name) {
        field.focus({ preventScroll: true });
        return;
      }
      const change: CollectionChange =
        command === 'create'
          ? { kind: 'create', parent: id, name }
          : command === 'rename'
            ? { kind: 'rename', scope: id, name }
            : { kind: 'delete', scope: id };
      const original = active;
      let affected = false;
      if (command === 'delete') {
        let selected = scopes.get(original);
        while (selected) {
          if (selected.id === id) {
            affected = true;
            break;
          }
          selected = scopes.get(selected.parent ?? '');
        }
      }
      for (const control of [field, cancel, submit]) if (control) control.disabled = true;
      try {
        const destination = await options.manage(change);
        if (disposed) return;
        if (context === current) closeContext(true);
        if (command === 'create' || (affected && active === original))
          options.navigate(destination);
      } catch {
        if (disposed) return;
        options.error();
        if (!popovers.isOpen(pane)) return;
        for (const control of [field, cancel, submit]) if (control) control.disabled = false;
        (field ?? cancel).focus({ preventScroll: true });
      }
    });
  }

  let drag: { token: string; source: Node; ids: Set<number> } | undefined;
  let dropTarget: HTMLElement | undefined;

  function paintDrop(target?: HTMLElement, move = false): void {
    if (dropTarget !== target) dropTarget?.removeAttribute('data-drop-target');
    dropTarget = target;
    if (target) target.dataset.dropTarget = move ? 'move' : 'copy';
  }

  function finishDrag(): void {
    paintDrop();
    drag = undefined;
  }

  function startDrag(event: DragEvent): void {
    finishDrag();
    const source = event.target as Node;
    const transfer = event.dataTransfer;
    if (event.defaultPrevented || !transfer || !panel.contains(source)) return;
    const rows = options.dragRows();
    if (!rows.some((row) => row.writable && !row.deleted && row.libraryID !== undefined)) return;
    const token = String(++dragSequence);
    transfer.setData(dragType, token);
    transfer.effectAllowed = 'copyMove';
    drag = { token, source, ids: new Set(rows.map(({ id }) => id)) };
  }

  function dropOperation(
    event: DragEvent,
    target: LibraryScope | undefined,
  ): 'copy' | 'move' | undefined {
    const currentDrag = drag;
    if (
      !currentDrag ||
      !panel.contains(currentDrag.source) ||
      modes.left === 'closed' ||
      !target?.writable ||
      target.kind !== 'collection' ||
      target.libraryID === undefined ||
      target.id === active ||
      !event.dataTransfer?.types.includes(dragType)
    )
      return;
    const source = scopes.get(active);
    const move = event.shiftKey && source?.kind === 'collection';
    if (move && (!source.writable || source.libraryID !== target.libraryID)) return;
    const rows = options.dragRows();
    if (rows.length !== currentDrag.ids.size || rows.some(({ id }) => !currentDrag.ids.has(id)))
      return;
    const eligible = rows.some(
      (row) =>
        row.writable &&
        !row.deleted &&
        row.libraryID === target.libraryID &&
        (move
          ? source.collectionID === undefined ||
            row.collectionIDs?.includes(source.collectionID) !== false
          : target.collectionID === undefined || !row.collectionIDs?.includes(target.collectionID)),
    );
    return eligible ? (move ? 'move' : 'copy') : undefined;
  }

  function dragOver(event: DragEvent): void {
    const target = scopeAt(event.target);
    const op = dropOperation(event, target);
    if (target && op && event.dataTransfer) {
      event.preventDefault();
      event.dataTransfer.dropEffect = op;
      paintDrop(nodes.get(target.id)!.item, op === 'move');
    } else paintDrop();
  }

  tree.addEventListener('dragenter', dragOver);
  tree.addEventListener('dragover', dragOver);
  tree.addEventListener('dragleave', (event) => {
    if (scopeAt(event.relatedTarget)?.id !== dropTarget?.dataset.scope) paintDrop();
  });
  tree.addEventListener('drop', (event) => {
    const target = scopeAt(event.target);
    const op = dropOperation(event, target);
    const accepted = drag && event.dataTransfer?.getData(dragType) === drag.token;
    finishDrag();
    if (!target || !op || !accepted) return;
    event.preventDefault();
    options.drop(target, op === 'move');
  });

  function overlaySide(): Side | undefined {
    return modes.left === 'overlay' ? 'left' : modes.right === 'overlay' ? 'right' : undefined;
  }

  function closeDrawer(side: Side): void {
    if (side === 'left') {
      leftDrawer = false;
      updateLayout();
    } else toggleInspector(false);
  }

  function outside(event: Event): void {
    const side = overlaySide();
    if (!side) return;
    const { wrapper } = sides[side];
    const path = event.composedPath();
    if (
      path.includes(wrapper) ||
      path.includes(sides.left.toggle) ||
      path.includes(sides.right.toggle) ||
      path.some(
        (target) =>
          (target as Element).classList?.contains('zb-popover') && surface.contains(target as Node),
      )
    )
      return;
    closeDrawer(side);
  }

  function escape(event: KeyboardEvent): void {
    if (
      event.defaultPrevented ||
      event.key !== 'Escape' ||
      event.isComposing ||
      event.keyCode === 229 ||
      event.repeat ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      !event.composedPath().includes(surface)
    )
      return;
    if (context && popovers.isOpen(context.pane) && popovers.consumeEscape(event)) return;
    if (popovers.isOpen()) return;
    const side = overlaySide();
    if (
      (event.target !== filter || filter.value !== '') &&
      (event.target as Element | null)?.closest?.(
        'input, textarea, select, [contenteditable], .zb-editor',
      )
    )
      return;
    if (!side) return;
    event.preventDefault();
    event.stopPropagation();
    closeDrawer(side);
  }

  if (surface.contains(center)) center.before(shell);
  else surface.append(shell);
  shell.append(sides.left.wrapper, center, sides.right.wrapper);
  surface.addEventListener('dragstart', startDrag);
  doc.addEventListener('dragend', finishDrag, true);
  doc.addEventListener('drop', finishDrag);
  doc.addEventListener('pointerdown', outside, true);
  doc.addEventListener('keydown', escape, true);
  view?.addEventListener('resize', measure);
  resize?.observe(shell);
  measure();
  mounted = true;

  return {
    inspector,
    render,
    toggleInspector,
    inspectorOpen,
    triage(active: boolean) {
      leftDrawer = false;
      // A drawer would cover the paper on a narrow screen. Keep it one keystroke away.
      triageInspector = active ? rightFits() : undefined;
      updateLayout();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      closeContext(false);
      finishDrag();
      resize?.disconnect();
      view?.removeEventListener('resize', measure);
      doc.removeEventListener('keydown', escape, true);
      doc.removeEventListener('pointerdown', outside, true);
      doc.removeEventListener('drop', finishDrag);
      doc.removeEventListener('dragend', finishDrag, true);
      surface.removeEventListener('dragstart', startDrag);
      sides.left.toggle.remove();
      sides.right.toggle.remove();
      shell.replaceWith(center);
    },
  };
}
