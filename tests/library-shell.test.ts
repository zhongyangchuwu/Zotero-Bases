// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CollectionChange, LibraryScope, Row } from '../src/contracts';
import type { Language } from '../src/i18n';
import { createLibraryShell, type ShellState } from '../src/library-shell';
import { createPopover } from '../src/popover';

const inbox = 'user/INBOX';
const study = 'user/STUDY';
const archive = 'user/ARCHIVE';
const shared = 'group:2/SHARED';
const external = 'group:3/EXTERNAL';
const navigation: readonly LibraryScope[] = [
  {
    id: 'all',
    kind: 'all',
    name: 'All items',
    label: 'All items',
    writable: false,
    filesWritable: false,
    count: 27,
  },
  {
    id: 'user',
    kind: 'library',
    name: 'My Library',
    label: 'My Library',
    libraryID: 1,
    writable: true,
    filesWritable: true,
    count: 12,
  },
  {
    id: inbox,
    kind: 'collection',
    name: 'Inbox',
    label: 'My Library / Inbox',
    parent: 'user',
    libraryID: 1,
    collectionID: 1,
    writable: true,
    filesWritable: true,
    count: 3,
  },
  {
    id: study,
    kind: 'collection',
    name: 'Study notes',
    label: 'My Library / Inbox / Study notes',
    parent: inbox,
    libraryID: 1,
    collectionID: 2,
    writable: true,
    filesWritable: true,
    count: 1,
  },
  {
    id: archive,
    kind: 'collection',
    name: 'Archive',
    label: 'My Library / Archive',
    parent: 'user',
    libraryID: 1,
    collectionID: 3,
    writable: true,
    filesWritable: true,
    count: 0,
  },
  {
    id: 'user/@unfiled',
    kind: 'unfiled',
    name: 'Unfiled',
    label: 'My Library / Unfiled',
    parent: 'user',
    libraryID: 1,
    writable: true,
    filesWritable: true,
    count: 9,
  },
  {
    id: 'user/@trash',
    kind: 'trash',
    name: 'Trash',
    label: 'My Library / Trash',
    parent: 'user',
    libraryID: 1,
    writable: true,
    filesWritable: true,
    count: 4,
  },
  {
    id: 'group:2',
    kind: 'library',
    name: 'Shared Library',
    label: 'Shared Library',
    libraryID: 2,
    writable: false,
    filesWritable: false,
    count: 5,
  },
  {
    id: shared,
    kind: 'collection',
    name: 'Shared Reports',
    label: 'Shared Library / Shared Reports',
    parent: 'group:2',
    libraryID: 2,
    collectionID: 4,
    writable: false,
    filesWritable: false,
    count: 5,
  },
  {
    id: 'group:3',
    kind: 'library',
    name: 'Other Library',
    label: 'Other Library',
    libraryID: 3,
    writable: true,
    filesWritable: false,
    count: 10,
  },
  {
    id: external,
    kind: 'collection',
    name: 'Other Reports',
    label: 'Other Library / Other Reports',
    parent: 'group:3',
    libraryID: 3,
    collectionID: 5,
    writable: true,
    filesWritable: false,
    count: 10,
  },
];
const row: Row = {
  id: 10,
  libraryID: 1,
  collectionIDs: [1],
  writable: true,
  title: 'Report',
  creators: '',
  year: '',
  source: '',
  type: 'journalArticle',
  tags: [],
  pdf: false,
  added: '',
  extra: '',
};

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  document.body.replaceChildren();
});

function fixture(initial: ShellState = {}, language: Language = 'en') {
  const surface = document.createElement('section');
  surface.className = 'zb-workspace';
  const top = document.createElement('div');
  top.className = 'zb-top';
  top.append(document.createElement('button'));
  const panel = document.createElement('div');
  panel.className = 'zb-panel';
  const source = document.createElement('div');
  source.draggable = true;
  panel.append(source);
  surface.append(top, panel);
  document.body.append(surface);
  let rows: readonly Row[] = [row];
  const navigate = vi.fn<(scope: string) => void>();
  const manage = vi.fn(async (change: CollectionChange) =>
    change.kind === 'delete'
      ? 'user'
      : change.kind === 'rename'
        ? change.scope
        : `${change.parent}/NEW`,
  );
  const drop = vi.fn<(target: LibraryScope, move: boolean) => void>();
  const onChange = vi.fn<(state: ShellState) => void>();
  const error = vi.fn();
  const visibility = vi.fn();
  const popovers = createPopover(surface);
  const shell = createLibraryShell({
    surface,
    top,
    panel,
    language,
    popovers,
    initial,
    onChange,
    navigate,
    manage,
    dragRows: () => rows,
    drop,
    error,
    visibility,
  });
  cleanups.push(() => {
    shell.dispose();
    popovers.dispose();
  });
  shell.render(navigation, 'all');
  const get = <T extends HTMLElement = HTMLElement>(selector: string) =>
    surface.querySelector<T>(selector)!;
  const node = (id: string) => get(`[data-scope="${id}"]`);
  const setWidth = (width: number) => {
    const bounds = get('.zb-shell');
    bounds.getBoundingClientRect = () => new DOMRect(0, 0, width, 600);
    window.dispatchEvent(new Event('resize'));
  };
  const filter = get<HTMLInputElement>('.zb-tree-filter');
  const setFilter = (text: string) => {
    filter.value = text;
    filter.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const action = (name: string) =>
    Array.from(surface.querySelectorAll<HTMLButtonElement>('.zb-collection-menu button')).find(
      (button) => button.textContent === name,
    )!;
  return {
    shell,
    top,
    panel,
    source,
    get,
    node,
    setWidth,
    filter,
    setFilter,
    action,
    navigate,
    manage,
    drop,
    onChange,
    error,
    visibility,
    popovers,
    setRows(next: readonly Row[]) {
      rows = next;
    },
  };
}

function key(target: HTMLElement, key: string, shiftKey = false): boolean {
  return !target.dispatchEvent(
    new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }),
  );
}

function context(target: HTMLElement): void {
  target.dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }),
  );
}

function transfer() {
  const data = new Map<string, string>();
  return {
    get types() {
      return [...data.keys()];
    },
    dropEffect: 'none',
    effectAllowed: 'all',
    getData: (format: string) => data.get(format) ?? '',
    setData: (format: string, value: string) => data.set(format, value),
  };
}

function drag(
  target: HTMLElement,
  type: string,
  data: ReturnType<typeof transfer>,
  shiftKey = false,
  relatedTarget?: HTMLElement,
): boolean {
  const event = new MouseEvent(type, { shiftKey, relatedTarget, bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: data });
  return !target.dispatchEvent(event);
}

function resizePointer(target: HTMLElement, type: string, clientX: number): void {
  const event = new MouseEvent(type, { clientX, bubbles: true, cancelable: true });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  target.dispatchEvent(event);
}

function visible(element: HTMLElement | null): boolean {
  return !!element && !element.closest('[hidden], [inert]');
}

function count(target: HTMLElement): string | null | undefined {
  return target.querySelector('.zb-tree-count')?.textContent;
}

describe('library shell', () => {
  it('keeps the top bar outside the shell, resizes either sidebar, and restores the panel on disposal', () => {
    const f = fixture({ leftWidth: 205, rightWidth: 290 });
    const left = f.get<HTMLButtonElement>('.zb-library-toggle');
    const right = f.get<HTMLButtonElement>('.zb-inspector-toggle');
    expect(f.top.firstElementChild).toBe(left);
    expect(f.top.lastElementChild).toBe(right);
    expect(f.get('.zb-shell').previousElementSibling).toBe(f.top);
    expect(f.panel.parentElement).toBe(f.get('.zb-shell'));
    expect(left.getAttribute('aria-expanded')).toBe('true');
    right.click();
    expect(f.shell.inspectorOpen()).toBe(true);
    const leftGrip = f.get('.zb-left-grip');
    const rightGrip = f.get('.zb-right-grip');
    expect(leftGrip.getAttribute('aria-controls')).toBe(f.get('.zb-library').id);
    expect(rightGrip.getAttribute('aria-controls')).toBe(f.shell.inspector.id);
    key(leftGrip, 'ArrowRight');
    key(rightGrip, 'ArrowLeft', true);
    expect(f.onChange).toHaveBeenLastCalledWith({
      leftOpen: true,
      leftWidth: 213,
      rightOpen: true,
      rightWidth: 322,
    });
    Object.assign(rightGrip, {
      setPointerCapture() {},
      hasPointerCapture: () => true,
      releasePointerCapture() {},
    });
    f.onChange.mockClear();
    resizePointer(rightGrip, 'pointerdown', 900);
    resizePointer(rightGrip, 'pointermove', 880);
    expect(rightGrip.getAttribute('aria-valuenow')).toBe('342');
    expect(f.onChange).not.toHaveBeenCalled();
    resizePointer(rightGrip, 'pointerup', 880);
    left.click();
    expect(f.onChange).toHaveBeenLastCalledWith({
      leftOpen: false,
      leftWidth: 213,
      rightOpen: true,
      rightWidth: 342,
    });
    expect(f.visibility).toHaveBeenCalledTimes(1);
    f.shell.dispose();
    expect(f.top.nextElementSibling).toBe(f.panel);
    expect(f.top.contains(left)).toBe(false);
    expect(f.top.contains(right)).toBe(false);
  });

  it('restores the docked tree on wider windows without persisting an automatic collapse', () => {
    const f = fixture({ rightOpen: true });
    const left = f.get<HTMLButtonElement>('.zb-library-toggle');
    f.setWidth(1100);
    expect(left.getAttribute('aria-expanded')).toBe('true');
    f.setWidth(1000);
    expect(left.getAttribute('aria-expanded')).toBe('false');
    expect(f.onChange).not.toHaveBeenCalled();
    left.click();
    expect(f.get('.zb-shell-left').dataset.position).toBe('overlay');
    expect(f.get('.zb-shell-right').dataset.position).toBe('docked');
    expect(document.activeElement).toBe(f.filter);
    expect(key(f.filter, 'Escape')).toBe(true);
    expect(left.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(left);
    f.setWidth(1100);
    expect(left.getAttribute('aria-expanded')).toBe('true');
    expect(f.get('.zb-shell-left').dataset.position).toBe('docked');
    expect(f.onChange).not.toHaveBeenCalled();
    f.setWidth(927);
    expect(f.get('.zb-shell-left').dataset.open).toBe('false');
    expect(f.get('.zb-shell-right').dataset.position).toBe('overlay');
    f.setWidth(530);
    expect(f.get('.zb-shell-right').dataset.position).toBe('overlay');
    f.source.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(f.shell.inspectorOpen()).toBe(false);
    expect(f.visibility).toHaveBeenCalledOnce();
    left.click();
    expect(f.get('.zb-shell-left').dataset.position).toBe('overlay');
    f.node('user/@unfiled').click();
    expect(f.navigate).toHaveBeenCalledWith('user/@unfiled');
    expect(f.get('.zb-shell-left').hasAttribute('inert')).toBe(true);
  });

  it('navigates nested scopes with a roving focus and filters names without losing collapse state', () => {
    const f = fixture();
    expect(visible(f.node(study))).toBe(false);
    f.node(inbox).focus();
    key(f.node(inbox), 'ArrowRight');
    key(f.node(inbox), 'ArrowRight');
    expect(document.activeElement).toBe(f.node(study));
    key(f.node(study), 'Enter');
    expect(f.navigate).toHaveBeenLastCalledWith(study);
    f.shell.render(navigation, study);
    expect(f.node(study).getAttribute('aria-selected')).toBe('true');
    expect(f.get('.zb-tree-path').textContent).toBe('My Library / Inbox / Study notes');
    key(f.node(study), 'ArrowLeft');
    key(f.node(inbox), 'ArrowLeft');
    expect(visible(f.node(study))).toBe(false);
    expect(f.node(study)?.tabIndex).toBe(-1);
    f.filter.focus();
    f.setFilter(' STUDY ');
    expect(visible(f.node(study))).toBe(true);
    expect(visible(f.node(inbox))).toBe(true);
    expect(visible(f.node(archive))).toBe(false);
    expect(visible(f.node(shared))).toBe(false);
    f.shell.render(
      navigation.map((scope) => (scope.id === study ? { ...scope, count: 8 } : scope)),
      study,
    );
    expect(f.filter.value).toBe(' STUDY ');
    expect(document.activeElement).toBe(f.filter);
    expect(count(f.node(study))).toBe('8');
    f.setFilter('unmatched');
    expect(visible(f.get('.zb-tree-empty'))).toBe(true);
    f.setFilter('');
    expect(visible(f.node(study))).toBe(false);
    expect(
      ['all', 'user', inbox, archive, 'user/@unfiled', 'user/@trash'].map((id) =>
        count(f.node(id)),
      ),
    ).toEqual(['27', '12', '3', '0', '9', '4']);
  });

  it('exposes only writable collection actions and preserves a focused rename through refresh and retry', async () => {
    const f = fixture();
    for (const id of ['all', 'group:2', shared, 'user/@unfiled', 'user/@trash']) {
      context(f.node(id));
      expect(f.popovers.isOpen()).toBe(false);
    }
    context(f.node('user'));
    expect(f.get('.zb-collection-menu').textContent).toBe('New Collection');
    expect(key(f.action('New Collection'), 'Escape')).toBe(true);
    expect(document.activeElement).toBe(f.node('user'));
    f.setFilter('inbox');
    f.node(inbox).focus();
    key(f.node(inbox), 'F10', true);
    expect(f.get('.zb-collection-menu').textContent).toBe(
      'New SubcollectionRename CollectionDelete Collection',
    );
    f.action('Rename Collection').click();
    const field = f.get<HTMLInputElement>('.zb-collection-name');
    expect(field.value).toBe('Inbox');
    field.value = '  Incoming  ';
    field.setSelectionRange(3, 6);
    f.shell.render(
      navigation.map((scope) => (scope.id === inbox ? { ...scope, count: 4 } : scope)),
      'all',
    );
    expect(document.activeElement).toBe(field);
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(['  Incoming  ', 3, 6]);
    f.manage.mockRejectedValueOnce(new Error('Collection cannot be changed'));
    f.action('Save').click();
    await Promise.resolve();
    expect(f.error).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(field);
    f.action('Save').click();
    await Promise.resolve();
    expect(f.manage).toHaveBeenLastCalledWith({ kind: 'rename', scope: inbox, name: 'Incoming' });
    expect(f.navigate).not.toHaveBeenCalled();
    expect(f.filter.value).toBe('inbox');
    expect(f.popovers.isOpen()).toBe(false);
  });

  it('navigates to a new collection and confirms deletion without redirecting an unrelated scope', async () => {
    const f = fixture({}, 'zh-CN');
    context(f.node(inbox));
    f.action('新建子分类').click();
    f.get<HTMLInputElement>('.zb-collection-name').value = '  数据  ';
    f.action('保存').click();
    await Promise.resolve();
    expect(f.manage).toHaveBeenLastCalledWith({ kind: 'create', parent: inbox, name: '数据' });
    expect(f.navigate).toHaveBeenLastCalledWith(`${inbox}/NEW`);
    f.navigate.mockClear();
    f.manage.mockClear();
    context(f.node(inbox));
    f.action('删除分类').click();
    expect(f.get('.zb-collection-confirm').textContent).toContain('条目仍会保留在文库中');
    expect(document.activeElement).toBe(f.action('取消'));
    expect(f.manage).not.toHaveBeenCalled();
    f.action('删除分类').click();
    await Promise.resolve();
    expect(f.manage).toHaveBeenCalledWith({ kind: 'delete', scope: inbox });
    expect(f.navigate).not.toHaveBeenCalled();
    f.shell.render(navigation, study);
    context(f.node(inbox));
    f.action('删除分类').click();
    f.action('删除分类').click();
    await Promise.resolve();
    expect(f.navigate).toHaveBeenCalledWith('user');
  });

  it('accepts local copy and Shift move only where the live selection can change the target', () => {
    const f = fixture();
    f.shell.render(navigation, inbox);
    f.setRows([row, { ...row, id: 11, libraryID: 2, writable: false }]);
    const data = transfer();
    drag(f.source, 'dragstart', data);
    expect(drag(f.node(inbox), 'dragover', data)).toBe(false);
    expect(drag(f.node(shared), 'dragover', data)).toBe(false);
    expect(drag(f.node(external), 'dragover', data)).toBe(false);
    expect(drag(f.node('user/@trash'), 'dragover', data)).toBe(false);
    expect(drag(f.node(archive), 'dragover', data)).toBe(true);
    expect(f.node(archive).dataset.dropTarget).toBe('copy');
    expect(data.dropEffect).toBe('copy');
    drag(f.node(archive), 'dragleave', data, false, f.node(inbox));
    expect(f.node(archive).hasAttribute('data-drop-target')).toBe(false);
    expect(drag(f.node(archive), 'drop', data)).toBe(true);
    expect(f.drop).toHaveBeenLastCalledWith(expect.objectContaining({ id: archive }), false);
    expect(f.node(archive).hasAttribute('data-drop-target')).toBe(false);
    const move = transfer();
    f.setRows([{ ...row, collectionIDs: [1, 3] }]);
    drag(f.source, 'dragstart', move);
    expect(drag(f.node(archive), 'dragover', move)).toBe(false);
    expect(drag(f.node(archive), 'dragover', move, true)).toBe(true);
    expect(f.node(archive).dataset.dropTarget).toBe('move');
    expect(drag(f.node(archive), 'drop', move, true)).toBe(true);
    expect(f.drop).toHaveBeenLastCalledWith(expect.objectContaining({ id: archive }), true);
  });

  it('rejects external and stale drags, including selections that lose write access', () => {
    const f = fixture();
    const data = transfer();
    data.setData('text/plain', 'Report');
    expect(drag(f.node(archive), 'dragover', data)).toBe(false);
    expect(drag(f.node(archive), 'drop', data)).toBe(false);
    drag(f.source, 'dragstart', data);
    expect(drag(f.node(archive), 'dragover', data)).toBe(true);
    f.setRows([{ ...row, writable: false }]);
    expect(drag(f.node(archive), 'drop', data)).toBe(false);
    expect(f.node(archive).hasAttribute('data-drop-target')).toBe(false);
    drag(f.source, 'dragstart', data);
    expect(drag(f.node(archive), 'dragover', data)).toBe(false);
    f.setRows([row]);
    drag(f.source, 'dragstart', data);
    f.setRows([{ ...row, id: 12 }]);
    expect(drag(f.node(archive), 'drop', data)).toBe(false);
    drag(f.source, 'dragstart', data);
    f.source.remove();
    expect(drag(f.node(archive), 'drop', data)).toBe(false);
    expect(f.drop).not.toHaveBeenCalled();
  });
});
