// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { LibraryScope, Row, WorkspaceHost } from '../src/contracts';
import { createLibraryActions } from '../src/library-actions';
import type { NeoBridge } from '../src/neo';
import type { Popover } from '../src/popover';

const row: Row = {
  id: 1,
  libraryID: 1,
  writable: false,
  title: 'Paper',
  creators: '',
  year: '',
  source: '',
  type: 'Article',
  tags: [],
  pdf: true,
  added: '',
  extra: '',
};
const library: LibraryScope = {
  id: 'user',
  kind: 'library',
  name: 'Library',
  label: 'Library',
  libraryID: 1,
  writable: false,
  filesWritable: false,
  count: 0,
};
const collection: LibraryScope = {
  ...library,
  id: 'collection',
  kind: 'collection',
  writable: true,
  label: 'Destination',
};

function fixture() {
  document.body.innerHTML = '';
  const surface = document.createElement('div');
  surface.className = 'zb-workspace';
  const reading = document.createElement('div');
  reading.className = 'zb-reading';
  const anchor = document.createElement('article');
  anchor.className = 'zb-reading-card';
  anchor.dataset.itemId = '1';
  reading.append(anchor);
  const bulkBar = document.createElement('div');
  const bulkActions = document.createElement('fieldset');
  const bulkPropertyForm = document.createElement('form');
  const bulkTagForm = document.createElement('form');
  const clearSelection = document.createElement('button');
  clearSelection.textContent = 'Clear';
  bulkBar.append(bulkActions, bulkPropertyForm, bulkTagForm, clearSelection);
  const viewControls = document.createElement('div');
  surface.append(viewControls, reading, bulkBar);
  document.body.append(surface);
  let installed = false;
  let scope = library;
  let selected: readonly Row[] = [row, { ...row, id: 2 }];
  const send = vi.fn<NeoBridge['send']>(async () => 'sent');
  const listeners = new Set<() => void>();
  const neo: NeoBridge = {
    available: () => installed,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    send,
  };
  const status = vi.fn();
  const bulk = vi.fn(async () => {});
  let panel: HTMLElement | undefined;
  let replacement: (() => HTMLElement | null) | undefined;
  const popovers = {
    open(
      _anchor: HTMLElement,
      content: HTMLElement,
      options?: { replacementAnchor?: () => HTMLElement | null },
    ) {
      panel?.remove();
      panel = content;
      replacement = options?.replacementAnchor;
      surface.append(content);
    },
    close() {
      panel?.remove();
      panel = undefined;
    },
  } as unknown as Popover;
  const actions = createLibraryActions({
    host: { neo } as WorkspaceHost,
    lifecycle: {} as NonNullable<WorkspaceHost['lifecycle']>,
    language: 'en',
    surface,
    bulkBar,
    bulkActions,
    bulkPropertyForm,
    bulkTagForm,
    clearSelection,
    viewControls,
    popovers,
    scope: () => scope.id,
    navigation: () => [scope, collection],
    selected: () => selected,
    inspect: () => {},
    status,
    summary: () => {},
    bulk,
  });
  return {
    surface,
    anchor,
    actions,
    send,
    status,
    bulk,
    install(value: boolean) {
      installed = value;
      for (const listener of listeners) listener();
    },
    setScope(value: LibraryScope) {
      scope = value;
    },
    select(value: readonly Row[]) {
      selected = value;
    },
    get panel() {
      return panel;
    },
    replacement: () => replacement?.(),
  };
}

function openMenu(f: ReturnType<typeof fixture>, rows: readonly Row[] = [row]) {
  f.actions.menu(new MouseEvent('contextmenu'), f.anchor, rows);
}

describe('library actions Neo integration', () => {
  it('mounts and removes commands dynamically and keeps read-only rows usable', async () => {
    const f = fixture();
    f.actions.sync();
    expect(f.surface.querySelector('[data-action="neo-index"]')).toBeNull();
    openMenu(f);
    expect(f.panel?.querySelector('[data-action="neoIndex"]')).toBeNull();
    f.install(true);
    expect(f.panel?.querySelector('[data-action="neoIndex"]')).not.toBeNull();
    const index = f.surface.querySelector<HTMLButtonElement>('[data-action="neo-index"]')!;
    expect(index.disabled).toBe(false);
    index.click();
    expect(f.send).toHaveBeenCalledWith('indexFigures', [1, 2]);
    openMenu(f);
    f.panel!.querySelector<HTMLButtonElement>('[data-action="neoCompare"]')!.click();
    expect(f.send).toHaveBeenCalledWith('compareFigures', [1]);
    openMenu(f);
    f.install(false);
    expect(f.panel?.querySelector('[data-action="neoCompare"]')).toBeNull();
    expect(f.surface.querySelector('[data-action="neo-index"]')).toBeNull();
    openMenu(f);
    expect(f.panel?.querySelector('[data-action="neoIndex"]')).toBeNull();
    f.actions.dispose();
  });

  it('reports incompatible and failed dispatches without exposing errors', async () => {
    const f = fixture();
    f.install(true);
    f.send.mockResolvedValueOnce('unsupported').mockRejectedValueOnce(new Error('private error'));
    openMenu(f);
    f.panel!.querySelector<HTMLButtonElement>('[data-action="neoIndex"]')!.click();
    await vi.waitFor(() =>
      expect(f.status).toHaveBeenCalledWith(
        'This version of Neo does not support this action.',
        true,
      ),
    );
    openMenu(f);
    f.panel!.querySelector<HTMLButtonElement>('[data-action="neoIndex"]')!.click();
    await vi.waitFor(() =>
      expect(f.status).toHaveBeenCalledWith('The action could not be completed.', true),
    );
    f.actions.dispose();
  });

  it('does not send deleted rows or expose commands in Trash', () => {
    const f = fixture();
    f.install(true);
    f.select([row, { ...row, id: 2, deleted: true }]);
    f.actions.sync();
    f.surface.querySelector<HTMLButtonElement>('[data-action="neo-index"]')!.click();
    expect(f.send).toHaveBeenCalledWith('indexFigures', [1]);
    f.setScope({ ...library, id: 'trash', kind: 'trash' });
    f.actions.sync();
    expect(f.surface.querySelector('[data-action="neo-index"]')).toBeNull();
    openMenu(f);
    expect(f.panel?.querySelector('[data-action="neoIndex"]')).toBeNull();
    f.actions.dispose();
  });

  it('reanchors reading-card menus and opens the same collection picker directly', () => {
    const f = fixture();
    openMenu(f);
    const replacement = f.anchor.cloneNode() as HTMLElement;
    f.anchor.replaceWith(replacement);
    expect(f.replacement()).toBe(replacement);
    const writable = { ...row, writable: true };
    f.actions.collectionMenu(replacement, [writable]);
    f.panel!.querySelector<HTMLButtonElement>('[data-collection="collection"]')!.click();
    expect(f.bulk).toHaveBeenCalledWith({ kind: 'collection', scope: 'collection', add: true }, [
      1,
    ]);
    f.actions.dispose();
  });
});
