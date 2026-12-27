import type { Catalog, LibraryScope, Property, Row } from './contracts';
import { createInspector } from './inspector';
import type { InspectorSection } from './inspector-native';
import { createLibraryActions, type LibraryControls } from './library-actions';
import { createLibraryShell, type ShellState } from './library-shell';

const ITEMS = 'tr[data-item-id], .zb-board-card[data-item-id], .zb-reading-card[data-item-id]';
const INPUTS = 'input, textarea, select, [contenteditable], .zb-editor';

interface LibraryOptions extends LibraryControls {
  top: HTMLElement;
  panel: HTMLElement;
  initial: ShellState;
  onChange(state: ShellState): void;
  navigate(scope: string): void;
  selected: ReadonlySet<number>;
  selectedID?: number;
  error(): void;
}

export function createLibraryWorkspace(options: LibraryOptions) {
  const { surface, panel, host, language, selected, scope, error, navigate } = options;
  const { lifecycle, manageCollection } = host;
  if (!lifecycle || !manageCollection || !host.inspector) return;
  surface.dataset.native = '';
  const doc = surface.ownerDocument;
  const rows = new Map<number, Row>();
  let indexed: Catalog | undefined;
  let activeID = options.selectedID;
  let requestedID: number | undefined;
  let properties: readonly Property[] = [];
  let navigation: readonly LibraryScope[] = [];
  let drag: { anchor: HTMLElement; rows: readonly Row[] } | undefined;
  let displayed: Row | undefined;
  let renderedProperties: readonly Property[] | undefined;
  let pressedControl = false;
  let previousScope: string | undefined;

  function selectedRows() {
    const result: Row[] = [];
    for (const id of selected) {
      const row = rows.get(id);
      if (row) result.push(row);
    }
    return result;
  }

  function dragRows(): readonly Row[] {
    if (!drag || !panel.contains(drag.anchor)) return [];
    return drag.rows.every((row) => rows.get(row.id) === row) ? drag.rows : [];
  }

  const shell = createLibraryShell({
    ...options,
    manage: manageCollection,
    dragRows,
    drop(target, move) {
      const batch = dragRows();
      const source = navigation.find(({ id }) => id === scope());
      if (!batch.length || target.kind !== 'collection' || !target.writable) return;
      const removeFrom =
        move && source?.kind === 'collection' && source.id !== target.id ? source.id : undefined;
      void options.bulk(
        { kind: 'collection', scope: target.id, add: true, removeFrom },
        batch.map((row) => row.id),
      );
    },
    visibility: () => {
      // The initial layout can be measured before the inspector is mounted.
      void Promise.resolve().then(() => {
        if (surface.isConnected) paintInspector();
      });
    },
  });
  const inspector = createInspector(shell.inspector, { host, language, navigate, error });
  const actions = createLibraryActions({
    ...options,
    lifecycle,
    selected: selectedRows,
    navigation: () => navigation,
    inspect,
  });

  function paintCurrent() {
    for (const node of panel.querySelectorAll<HTMLElement>('[data-current][data-item-id]')) {
      if (Number(node.dataset.itemId) !== activeID) node.removeAttribute('data-current');
    }
    if (activeID !== undefined)
      panel
        .querySelector(
          `:is(.zb-table-wrap, .zb-board, .zb-reading):not([hidden]) [data-item-id="${activeID}"]`,
        )
        ?.setAttribute('data-current', '');
  }

  function paintInspector(section?: InspectorSection, collectionsChanged = false) {
    const row = shell.inspectorOpen() && activeID !== undefined ? rows.get(activeID) : undefined;
    if (!section && !collectionsChanged && row === displayed && properties === renderedProperties)
      return;
    displayed = row;
    renderedProperties = properties;
    inspector.render(row, properties, navigation, section);
  }

  function activate(id: number) {
    if (activeID === id || !rows.has(id)) return;
    requestedID = undefined;
    activeID = id;
    paintCurrent();
    paintInspector();
  }

  function inspect(id: number, section: InspectorSection) {
    // A native save can resolve before the queued notifier load publishes its row.
    requestedID = rows.has(id) ? undefined : id;
    activeID = id;
    shell.toggleInspector(true);
    paintCurrent();
    paintInspector(section);
  }

  function update(
    catalog: Catalog | undefined,
    results: readonly Row[],
    schema: readonly Property[],
  ) {
    const next = catalog?.navigation ?? navigation;
    const changed =
      navigation !== next &&
      (navigation.length !== next.length ||
        next.some((entry, index) => {
          const before = navigation[index];
          return (
            before?.id !== entry.id ||
            before.label !== entry.label ||
            before.writable !== entry.writable
          );
        }));
    if (previousScope !== scope()) {
      if (previousScope !== undefined) {
        activeID = undefined;
        requestedID = undefined;
        options.popovers.close(false);
      }
      previousScope = scope();
    }
    if (next !== navigation || catalog === undefined) shell.render(next, scope());
    navigation = next;
    properties = schema;
    if (indexed !== catalog) {
      indexed = catalog;
      rows.clear();
      if (catalog) for (const row of catalog.rows) rows.set(row.id, row);
    }
    if (requestedID !== undefined && rows.has(requestedID)) {
      activeID = requestedID;
      requestedID = undefined;
      paintInspector('info');
      return;
    }
    if (
      activeID !== undefined &&
      requestedID === undefined &&
      (!rows.has(activeID) ||
        (results !== catalog?.rows && !results.some((row) => row.id === activeID)))
    )
      activeID = undefined;
    activeID ??= results[0]?.id;
    paintInspector(undefined, changed);
  }

  function itemAt(event: Event) {
    const target = event.target as Element | null;
    return target?.closest<HTMLElement>(ITEMS);
  }

  function onFocus(event: FocusEvent) {
    const item = itemAt(event);
    if (item) activate(Number(item.dataset.itemId));
  }

  function onClick(event: MouseEvent) {
    const item = itemAt(event);
    if (!item) return;
    const id = Number(item.dataset.itemId);
    activate(id);
    const column = (event.target as Element).closest<HTMLElement>('[data-column]')?.dataset.column;
    if (!event.shiftKey && (column === 'notesCount' || column === 'attachmentsCount')) {
      inspect(id, column === 'notesCount' ? 'notes' : 'attachments');
    }
  }

  function contextMenu(event: MouseEvent) {
    const anchor = itemAt(event);
    if (!anchor || (event.target as Element).closest(INPUTS)) return;
    const id = Number(anchor.dataset.itemId);
    const row = rows.get(id);
    if (!row) return;
    event.preventDefault();
    event.stopPropagation();
    activate(id);
    actions.menu(event, anchor, selected.has(id) ? selectedRows() : [row]);
  }

  function key(event: KeyboardEvent, target: Element): boolean {
    if (target.closest(INPUTS) || options.popovers.isOpen() || event.altKey || event.repeat)
      return false;
    if (!panel.contains(target) && target !== surface) return false;
    if (event.shiftKey && (event.metaKey || event.ctrlKey)) {
      const row = activeID === undefined ? undefined : rows.get(activeID);
      return actions.copyKey(event, selected.size ? selectedRows() : row ? [row] : []);
    }
    if (
      event.shiftKey ||
      event.metaKey ||
      event.ctrlKey ||
      target.closest('button:not(.zb-item-title), a')
    )
      return false;
    if (event.key.toLowerCase() !== 'i' && event.key !== ' ') return false;
    shell.toggleInspector();
    return true;
  }

  function mouseDown(event: MouseEvent) {
    pressedControl = !!(event.target as Element).closest(
      `${INPUTS}, button:not(.zb-item-title), a`,
    );
  }

  function dragStart(event: DragEvent) {
    const anchor = itemAt(event);
    if (!anchor || !event.dataTransfer || event.defaultPrevented) return;
    const row = rows.get(Number(anchor.dataset.itemId));
    const selection = doc.defaultView?.getSelection();
    if (
      !row?.writable ||
      pressedControl ||
      (!selection?.isCollapsed && selection?.containsNode(anchor, true))
    ) {
      event.preventDefault();
      return;
    }
    const batch = selected.has(row.id) ? selectedRows() : [row];
    drag = { anchor, rows: batch };
    if (!anchor.classList.contains('zb-board-card')) {
      anchor.setAttribute('data-dragging', '');
      event.dataTransfer.setData(
        'text/plain',
        batch.map((item) => item.itemKey ?? item.id).join(', '),
      );
    }
    event.dataTransfer.effectAllowed = 'copyMove';
    doc.addEventListener('dragend', dragEnd, true);
    doc.addEventListener('drop', dragEnd);
  }

  function dragEnd() {
    drag?.anchor.removeAttribute('data-dragging');
    drag = undefined;
    pressedControl = false;
    doc.removeEventListener('dragend', dragEnd, true);
    doc.removeEventListener('drop', dragEnd);
  }

  panel.addEventListener('focusin', onFocus);
  panel.addEventListener('click', onClick, true);
  panel.addEventListener('contextmenu', contextMenu);
  panel.addEventListener('mousedown', mouseDown);
  panel.addEventListener('dragstart', dragStart);
  return {
    update,
    key,
    activate,
    inspect,
    triage: shell.triage,
    activeID: () => activeID,
    cardMenu(row: Row, anchor: HTMLElement, mode: 'collection' | 'more') {
      const batch = selected.has(row.id) ? selectedRows() : [row];
      if (mode === 'collection') actions.collectionMenu(anchor, batch);
      else {
        const rect = anchor.getBoundingClientRect();
        actions.menu(
          new doc.defaultView!.MouseEvent('contextmenu', {
            clientX: rect.right,
            clientY: rect.top,
          }),
          anchor,
          batch,
        );
      }
    },
    syncSelection() {
      actions.sync();
      paintCurrent();
    },
    dispose() {
      dragEnd();
      panel.removeEventListener('focusin', onFocus);
      panel.removeEventListener('click', onClick, true);
      panel.removeEventListener('contextmenu', contextMenu);
      panel.removeEventListener('mousedown', mouseDown);
      panel.removeEventListener('dragstart', dragStart);
      actions.dispose();
      inspector.dispose();
      shell.dispose();
      rows.clear();
    },
  };
}
