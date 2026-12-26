import {
  isBibliographicRow,
  type BulkChange,
  type BulkResult,
  type LibraryScope,
  type LifecycleHost,
  type Row,
  type WorkspaceHost,
} from './contracts';
import { createEditIcon, createFieldIcon } from './field-icons';
import { messages, type Language } from './i18n';
import type { Popover } from './popover';

const words = {
  addItem: ['Add item', '添加条目'],
  identifier: ['Add by identifier', '按标识符添加'],
  lookup: ['Add', '添加'],
  lookingUp: ['Looking up identifier…', '正在查找标识符…'],
  lookupError: [
    'No item found. Check the identifier and your connection.',
    '未找到条目，请检查标识符和网络连接。',
  ],
  blank: ['New blank item', '新建空白条目'],
  drop: ['Drop PDFs to import', '松开以导入 PDF'],
  importing: ['Importing PDFs…', '正在导入 PDF…'],
  filesError: ['Drop local PDF files here.', '请拖入本地 PDF 文件。'],
  actions: ['Item actions', '条目操作'],
  pdf: ['Open PDF', '打开主 PDF'],
  attachment: ['Open attachment', '打开条目附件'],
  attachments: ['View all attachments', '查看全部附件'],
  note: ['New child note', '新建子笔记'],
  attach: ['Add attachment…', '添加附件…'],
  showFile: ['Show file', '在文件管理器中显示'],
  find: ['Find available PDFs', '查找可用 PDF'],
  citation: ['Copy citation', '复制引用'],
  bibliography: ['Copy bibliography', '复制文献条目'],
  copied: ['Copied to clipboard.', '已复制到剪贴板。'],
  copyError: [
    'Could not copy. Check Zotero’s Quick Copy format.',
    '复制失败，请检查 Zotero 的快速复制格式。',
  ],
  collection: ['Add to collection…', '加入集合…'],
  current: ['Remove from current collection', '从当前集合移除'],
  duplicate: ['Duplicate item', '创建副本'],
  trash: ['Move to trash', '移至回收站'],
  restore: ['Restore', '还原条目'],
  erase: ['Delete permanently…', '永久删除…'],
  confirm: ['Delete permanently', '永久删除'],
  cancel: ['Cancel', '取消'],
  locate: ['Locate in Zotero Library', '在原生文库中定位'],
  picker: ['Collection', '选择集合'],
  join: ['Add', '加入集合'],
  leave: ['Remove', '移出集合'],
  move: ['Move here', '移到此处'],
  collections: ['Collections', '移入集合'],
  tag: ['Tag', '打标签'],
  property: ['Edit properties', '批量编辑属性'],
  neoIndex: ['Send to Neo: Batch index figures', '发送到 Neo：批量索引图表'],
  neoCompare: ['Send to Neo: Compare figures across papers', '发送到 Neo：跨论文图表对比'],
  neoUnsupported: [
    'This version of Neo does not support this action.',
    '当前 Neo 版本不支持此操作。',
  ],
  neoEmpty: ['No PDF attachments found.', '未找到 PDF 附件。'],
  actionError: ['The action could not be completed.', '未能完成此操作。'],
} as const;

type CopyFormat = 'citation' | 'bibliography';
type BulkTool = 'collections' | 'tag' | 'property';
export interface NativeControls {
  copyKeys?: Record<CopyFormat, string>;
  droppedFiles?(transfer: DataTransfer): readonly string[];
}

export interface LibraryControls extends NativeControls {
  host: WorkspaceHost;
  language: Language;
  surface: HTMLElement;
  bulkBar: HTMLElement;
  bulkActions: HTMLFieldSetElement;
  bulkPropertyForm: HTMLFormElement;
  bulkTagForm: HTMLFormElement;
  clearSelection: HTMLButtonElement;
  viewControls: HTMLElement;
  popovers: Popover;
  scope(): string;
  status(message: string, error?: boolean): void;
  summary(result: BulkResult): void;
  bulk(change: BulkChange, ids: readonly number[]): Promise<void>;
}

interface ActionOptions extends LibraryControls {
  lifecycle: LifecycleHost;
  navigation(): readonly LibraryScope[];
  selected(): readonly Row[];
  inspect(id: number, section: 'info' | 'attachments'): void;
}

function ids(rows: readonly Row[]): number[] {
  return rows.map((row) => row.id);
}

export function createLibraryActions(options: ActionOptions) {
  const { host, lifecycle, surface, popovers, bulkBar, bulkActions, status, summary } = options;
  const doc = surface.ownerDocument;
  const t = messages(words, options.language);
  const zh = options.language === 'zh-CN';
  const keys = options.copyKeys ?? { citation: 'A', bibliography: 'C' };
  const modifier = doc.defaultView?.navigator.platform.startsWith('Mac') ? 'Cmd' : 'Ctrl';
  let disposed = false;
  let activeTool: BulkTool | undefined;
  let adding = false;

  function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = '') {
    const element = doc.createElementNS(
      'http://www.w3.org/1999/xhtml',
      tag,
    ) as HTMLElementTagNameMap[K];
    if (text) element.textContent = text;
    return element;
  }

  function button(action: string, label: string, run: () => void) {
    const control = node('button', label);
    control.type = 'button';
    control.dataset.action = action;
    control.addEventListener('click', run);
    return control;
  }

  const current = () => options.navigation().find(({ id }) => id === options.scope());
  function destination() {
    const scope = current();
    if (scope?.kind === 'all') return options.navigation().find(({ id }) => id === 'user');
    return scope?.kind === 'trash' ? undefined : scope;
  }

  async function perform(operation: () => Promise<unknown>, error = t('actionError')) {
    status('');
    try {
      await operation();
    } catch {
      if (!disposed) status(error, true);
    }
  }

  function copy(rows: readonly Row[], format: CopyFormat) {
    void perform(async () => {
      await lifecycle.copy(ids(rows), format);
      if (!disposed) status(t('copied'));
    }, t('copyError'));
  }
  function sendNeo(action: 'indexFigures' | 'compareFigures', rows: readonly Row[]) {
    const selected = ids(rows.filter((row) => !row.deleted));
    if (current()?.kind === 'trash' || !selected.length) return;
    void perform(async () => {
      const result = await host.neo?.send(action, selected);
      if (disposed) return;
      if (!result || result === 'unsupported') status(t('neoUnsupported'), true);
      else if (result === 'empty') status(t('neoEmpty'), true);
    });
  }

  function copyKey(event: KeyboardEvent, rows: readonly Row[]): boolean {
    if (!rows.length || !event.shiftKey || event.ctrlKey === event.metaKey || event.repeat)
      return false;
    if (!rows.some((row) => !row.deleted && isBibliographicRow(row))) return false;
    const key = event.key.toUpperCase();
    const format =
      key === keys.citation ? 'citation' : key === keys.bibliography ? 'bibliography' : undefined;
    if (!format) return false;
    copy(rows, format);
    return true;
  }

  const add = button('add-item', `+ ${t('addItem')}`, openAdd);
  add.className = 'zb-tool zb-add-item';
  add.setAttribute('aria-haspopup', 'dialog');
  add.setAttribute('aria-label', t('addItem'));
  add.disabled = true;
  options.viewControls.after(add);

  function openAdd() {
    const target = destination();
    if (!target?.writable || adding) return;
    const form = node('form');
    form.className = 'zb-pane zb-add-pane';
    const label = node('label', t('identifier'));
    const identifier = node('input');
    identifier.name = 'identifier';
    identifier.placeholder = 'DOI / arXiv / ISBN';
    identifier.required = true;
    identifier.spellcheck = false;
    label.append(identifier);
    const line = node('div');
    line.className = 'zb-line';
    const submit = node('button', t('lookup'));
    submit.type = 'submit';
    submit.dataset.action = 'identify';
    line.append(label, submit);
    const blank = button('create-item', t('blank'), () => create(target));
    form.append(line, node('hr'), blank);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const text = identifier.value.trim();
      if (text) create(target, text);
    });
    function create(scopeToAdd: LibraryScope, text?: string) {
      if (adding || destination()?.id !== scopeToAdd.id) return;
      popovers.close();
      adding = true;
      add.disabled = true;
      const scope = options.scope();
      void perform(
        async () => {
          if (text) status(t('lookingUp'));
          const id = text
            ? (await lifecycle.identify(scopeToAdd, text))[0]
            : await lifecycle.create(scopeToAdd, 'journalArticle');
          if (id === undefined) throw new Error('No match');
          if (!disposed) {
            status('');
            if (options.scope() === scope) options.inspect(id, 'info');
          }
        },
        text ? t('lookupError') : t('actionError'),
      ).finally(() => {
        adding = false;
        if (!disposed) add.disabled = !destination()?.writable;
      });
    }
    popovers.open(add, form, { initialFocus: () => identifier });
  }

  const dropHint = node('div', t('drop'));
  dropHint.className = 'zb-file-drop';
  dropHint.hidden = true;
  surface.append(dropHint);
  function fileDrag(event: DragEvent) {
    const transfer = event.dataTransfer;
    if (!transfer?.types.includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    const scope = destination();
    const allowed = scope?.writable && scope.filesWritable && options.droppedFiles;
    transfer.dropEffect = allowed ? 'copy' : 'none';
    dropHint.hidden = !allowed || event.type === 'drop';
    if (event.type !== 'drop' || !allowed || !scope) return;
    void perform(async () => {
      const paths = allowed(transfer).filter((path) => /\.pdf$/iu.test(path));
      if (!paths.length) return status(t('filesError'), true);
      status(t('importing'));
      const result = await lifecycle.importPDFs(scope, paths);
      if (!disposed) summary(result);
    });
  }
  function leave(event: DragEvent) {
    if (!surface.contains(event.relatedTarget as Node | null)) dropHint.hidden = true;
  }
  surface.addEventListener('dragover', fileDrag, true);
  surface.addEventListener('drop', fileDrag, true);
  surface.addEventListener('dragleave', leave);

  function targets(rows: readonly Row[]) {
    const libraries = new Set(rows.filter((row) => row.writable).map((row) => row.libraryID));
    return options
      .navigation()
      .filter(
        (entry) => entry.kind === 'collection' && entry.writable && libraries.has(entry.libraryID),
      );
  }
  function collectionMenu(anchor: HTMLElement, rows: readonly Row[]) {
    const scope = options.scope();
    if (current()?.kind === 'trash') return;
    const selected = ids(rows.filter((row) => !row.deleted));
    const choices = targets(rows.filter((row) => !row.deleted));
    if (!selected.length || !choices.length) return;
    const list = node('div');
    list.className = 'zb-pane zb-view-action-list zb-collection-menu';
    const search = node('input');
    search.type = 'search';
    search.placeholder = t('picker');
    search.setAttribute('aria-label', t('picker'));
    const items = choices.map(({ id, label }) => {
      const choose = button('join-collection', label, () => {
        if (options.scope() !== scope || current()?.kind === 'trash') return;
        popovers.close();
        void options.bulk({ kind: 'collection', scope: id, add: true }, selected);
      });
      choose.dataset.collection = id;
      return choose;
    });
    search.addEventListener('input', () => {
      const value = search.value.trim().toLocaleLowerCase(options.language);
      for (const item of items)
        item.hidden = !item.textContent?.toLocaleLowerCase(options.language).includes(value);
    });
    list.append(search, ...items);
    const card = anchor.closest<HTMLElement>('[data-item-id]');
    const target = card?.dataset.itemId;
    const replacementAnchor = () =>
      target
        ? surface.querySelector<HTMLElement>(
            `.zb-table-wrap:not([hidden]) [data-item-id="${target}"], .zb-board:not([hidden]) [data-item-id="${target}"], .zb-reading:not([hidden]) .zb-reading-card[data-item-id="${target}"]`,
          )
        : null;
    const trigger = anchor.isConnected ? anchor : replacementAnchor();
    if (trigger) popovers.open(trigger, list, { initialFocus: () => search, replacementAnchor });
  }

  const collectionForm = node('div');
  collectionForm.className = 'zb-line';
  const picker = node('select');
  picker.setAttribute('aria-label', t('picker'));
  picker.name = 'collection';
  function membership(add: boolean, move = false) {
    if (!picker.value) return;
    void options.bulk(
      {
        kind: 'collection',
        scope: picker.value,
        add,
        ...(move && { removeFrom: options.scope() }),
      },
      ids(options.selected()),
    );
  }
  const join = button('bulk-add-collection', t('join'), () => membership(true));
  const remove = button('bulk-remove-collection', t('leave'), () => membership(false));
  const move = button('bulk-move-collection', t('move'), () => membership(true, true));
  collectionForm.append(picker, join, remove, move);
  bulkActions.append(collectionForm);
  const tools = node('div');
  tools.className = 'zb-bulk-tools';
  const controls = new Map<BulkTool, HTMLButtonElement>();
  const clear = options.clearSelection;
  clear.setAttribute('aria-label', clear.textContent);
  clear.title = clear.textContent;
  clear.textContent = '×';
  clear.classList.add('zb-tool-icon');
  clear.before(tools);
  const sections = {
    property: options.bulkPropertyForm,
    tag: options.bulkTagForm,
    collections: collectionForm,
  };
  for (const tool of ['collections', 'tag', 'property'] as const) {
    const toggle = button(`bulk-${tool}`, t(tool), () => {
      activeTool = activeTool === tool ? undefined : tool;
      syncTools();
      if (activeTool) sections[activeTool].querySelector<HTMLElement>('select, input')?.focus();
    });
    toggle.prepend(
      tool === 'property'
        ? createEditIcon(doc)
        : createFieldIcon(doc, tool === 'tag' ? 'tags' : 'collections'),
    );
    controls.set(tool, toggle);
    sections[tool].setAttribute('data-bulk-section', tool);
    tools.append(toggle);
  }
  const cite = button('bulk-citation', t('citation'), () => copy(options.selected(), 'citation'));
  cite.prepend(createFieldIcon(doc, 'citationKey'));
  const trash = button(
    'bulk-trash',
    t('trash'),
    () => void perform(async () => summary(await lifecycle.trash(ids(options.selected())))),
  );
  trash.className = 'zb-danger';
  const restore = button('bulk-restore', t('restore'), () => {
    const scope = current();
    if (scope?.kind === 'trash')
      void perform(async () => summary(await lifecycle.restore(ids(options.selected()), scope)));
  });
  tools.append(cite, trash, restore);
  const neoIndex = button('neo-index', t('neoIndex'), () =>
    sendNeo('indexFigures', options.selected()),
  );
  const neoCompare = button('neo-compare', t('neoCompare'), () =>
    sendNeo('compareFigures', options.selected()),
  );
  bulkBar.classList.add('zb-native-bulk');
  const neoMenus = new WeakMap<HTMLElement, (available: boolean) => void>();
  const unsubscribeNeo = host.neo?.subscribe(() => syncNeo(options.selected()));

  function syncTools() {
    bulkActions.hidden = !activeTool;
    for (const [tool, control] of controls) {
      control.setAttribute('aria-expanded', String(tool === activeTool));
      sections[tool].toggleAttribute('data-expanded', tool === activeTool);
    }
  }

  function syncNeo(rows: readonly Row[]) {
    const neoAvailable = current()?.kind !== 'trash' && !!host.neo?.available();
    const menu = surface.querySelector<HTMLElement>('.zb-item-menu');
    if (menu) neoMenus.get(menu)?.(neoAvailable);
    if (rows.length >= 2 && neoAvailable) {
      if (!tools.contains(neoIndex)) tools.append(neoIndex, neoCompare);
      neoIndex.disabled = neoCompare.disabled = !rows.some((row) => !row.deleted);
    } else {
      neoIndex.remove();
      neoCompare.remove();
    }
  }

  function sync() {
    add.disabled = adding || !destination()?.writable;
    const rows = options.selected();
    syncNeo(rows);
    bulkBar.classList.toggle('zb-floating', rows.length >= 2);
    if (!rows.length) {
      activeTool = undefined;
      syncTools();
      return;
    }
    const scope = current();
    const deleted = scope?.kind === 'trash';
    const writable = rows.some((row) => row.writable);
    const choices = targets(rows);
    const value = picker.value || scope?.id;
    if (
      choices.length !== picker.length ||
      choices.some(
        (entry, index) =>
          picker.options[index]?.value !== entry.id || picker.options[index]?.text !== entry.label,
      )
    ) {
      picker.replaceChildren(
        ...choices.map(({ id, label }) => {
          const option = node('option', label);
          option.value = id;
          return option;
        }),
      );
      if (value && choices.some((entry) => entry.id === value)) picker.value = value;
    }
    move.hidden = scope?.kind !== 'collection';
    for (const [tool, control] of controls) {
      control.hidden = deleted;
      control.disabled =
        !writable ||
        (tool === 'collections' && !choices.length) ||
        (tool === 'property' &&
          (sections.property.hidden ||
            !rows.some((row) => row.writable && isBibliographicRow(row))));
      if ((control.hidden || control.disabled) && activeTool === tool) activeTool = undefined;
    }
    trash.hidden = deleted;
    trash.disabled = !writable;
    restore.hidden = !deleted;
    restore.disabled = !rows.some((row) => row.canRestore);
    cite.hidden = deleted;
    cite.disabled = !rows.some(isBibliographicRow);
    syncTools();
  }

  function menu(event: MouseEvent, anchor: HTMLElement, rows: readonly Row[]) {
    const row = rows[0];
    const scope = current();
    if (!row || !scope) return;
    const selected = ids(rows);
    const writable = rows.some((item) => item.writable);
    const single = rows.length === 1;
    const pane = node('div');
    pane.className = 'zb-pane zb-view-action-list zb-item-menu';
    pane.setAttribute('role', 'menu');
    pane.setAttribute('aria-label', t('actions'));
    const separator = () => pane.append(node('hr'));
    const command = (
      key: keyof typeof words,
      enabled: boolean,
      run: () => void,
      danger = false,
    ) => {
      const item = button(key, t(key), () => {
        popovers.close(false);
        run();
      });
      item.disabled = !enabled;
      item.setAttribute('role', 'menuitem');
      if (danger) item.className = 'zb-danger';
      if ((key === 'citation' || key === 'bibliography') && keys[key])
        item.append(node('kbd', `${modifier}+Shift+${keys[key]}`));
      pane.append(item);
      return item;
    };
    // Zotero writes lastRead asynchronously after a reader closes. The virtualizer
    // can replace the context row while its menu (or a submenu) has focus.
    const target = anchor.dataset.itemId;
    const container =
      anchor.localName === 'tr'
        ? '.zb-table-wrap'
        : anchor.classList.contains('zb-reading-card')
          ? '.zb-reading'
          : '.zb-board';
    const findAnchor = () =>
      surface.querySelector<HTMLElement>(`${container}:not([hidden]) [data-item-id="${target}"]`);
    const show = (panel: HTMLElement, focus: () => HTMLElement | null) => {
      const trigger = anchor.isConnected ? anchor : findAnchor();
      if (!trigger) return;
      popovers.open(trigger, panel, {
        replacementAnchor: findAnchor,
        point: { x: event.clientX, y: event.clientY },
        initialFocus: focus,
        returnFocus: () => {
          const item = findAnchor();
          return item?.querySelector<HTMLElement>('[data-active-cell]') ?? item;
        },
      });
    };
    if (scope.kind === 'trash') {
      const editable = rows.some((item) => item.canRestore);
      command(
        'restore',
        editable,
        () => void perform(async () => summary(await lifecycle.restore(selected, scope))),
      );
      command(
        'erase',
        editable,
        () => {
          const confirm = node('section');
          confirm.className = 'zb-pane zb-erase-confirm';
          confirm.setAttribute('role', 'alertdialog');
          confirm.setAttribute('aria-label', t('confirm'));
          const cancel = button('cancel-erase', t('cancel'), () => popovers.close());
          const erase = button('confirm-erase', t('confirm'), () => {
            popovers.close(false);
            if (options.scope() !== scope.id) return;
            void perform(async () => summary(await lifecycle.erase(selected, scope, true)));
          });
          erase.className = 'zb-danger';
          const actions = node('div');
          actions.className = 'zb-line';
          actions.append(cancel, erase);
          confirm.append(
            node(
              'strong',
              zh
                ? `永久删除 ${selected.length} 条记录？此操作无法撤销。`
                : `Permanently delete ${selected.length} item(s)? This cannot be undone.`,
            ),
            actions,
          );
          show(confirm, () => cancel);
        },
        true,
      );
    } else {
      const details = host.inspector;
      function openFiles(pdf: boolean) {
        void perform(async () => {
          for (const item of rows) {
            if (pdf ? item.pdf : item.attachment) await host.openItem(item.id, pdf || 'attachment');
          }
        });
      }
      command(
        'pdf',
        rows.some((item) => item.pdf),
        () => openFiles(true),
      );
      command(
        'attachment',
        rows.some((item) => item.attachment),
        () => openFiles(false),
      );
      if (details) {
        command('attachments', single && isBibliographicRow(row), () =>
          options.inspect(row.id, 'attachments'),
        );
        command(
          'note',
          single && isBibliographicRow(row) && writable,
          () => void perform(() => details.newNote(row.id)),
        );
        command(
          'attach',
          single && isBibliographicRow(row) && writable && !!row.filesWritable,
          () =>
            void perform(async () => {
              const result = await details.addAttachment(row.id);
              if (result.skipped && !disposed) summary(result);
            }),
        );
        command(
          'showFile',
          single && !!row.attachment && isBibliographicRow(row),
          () => void perform(() => details.showFile(row.id)),
        );
      }
      const find = lifecycle.findPDFs;
      if (find)
        command(
          'find',
          rows.some((item) => isBibliographicRow(item) && item.writable && item.filesWritable),
          () => void perform(() => find(selected)),
        );
      const afterNeo = node('hr');
      pane.append(afterNeo);
      const updateNeo = (available: boolean) => {
        const index = pane.querySelector('[data-action="neoIndex"]');
        if (available === !!index) return;
        if (!available) {
          index?.remove();
          pane.querySelector('[data-action="neoCompare"]')?.remove();
          return;
        }
        const eligible = rows.some((item) => !item.deleted);
        afterNeo.before(
          command('neoIndex', eligible, () => sendNeo('indexFigures', rows)),
          command('neoCompare', eligible, () => sendNeo('compareFigures', rows)),
        );
      };
      neoMenus.set(pane, updateNeo);
      updateNeo(!!host.neo?.available());
      for (const format of ['citation', 'bibliography'] as const)
        command(format, rows.some(isBibliographicRow), () => copy(rows, format));
      separator();
      const choices = targets(rows);
      command('collection', !!choices.length, () => collectionMenu(anchor, rows));
      if (scope.kind === 'collection')
        command(
          'current',
          writable && scope.writable,
          () => void options.bulk({ kind: 'collection', scope: scope.id, add: false }, selected),
        );
      command(
        'duplicate',
        rows.some((item) => item.writable && isBibliographicRow(item)),
        () => void perform(async () => summary(await lifecycle.duplicate(selected))),
      );
      command(
        'trash',
        writable,
        () => void perform(async () => summary(await lifecycle.trash(selected))),
        true,
      );
    }
    separator();
    command('locate', single, () => void perform(() => host.openItem(row.id, false)));
    pane.addEventListener('keydown', (key) => {
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key.key)) return;
      const items = [...pane.querySelectorAll<HTMLButtonElement>('button:enabled')];
      if (!items.length) return;
      key.preventDefault();
      const index = items.indexOf(doc.activeElement as HTMLButtonElement);
      const step = key.key === 'ArrowUp' ? -1 : 1;
      items[
        key.key === 'Home'
          ? 0
          : key.key === 'End'
            ? items.length - 1
            : (index + step + items.length) % items.length
      ]?.focus();
    });
    show(pane, () => pane.querySelector('button:enabled'));
  }

  return {
    menu,
    collectionMenu,
    sync,
    copyKey,
    dispose() {
      disposed = true;
      unsubscribeNeo?.();
      neoIndex.remove();
      neoCompare.remove();
      surface.removeEventListener('dragover', fileDrag, true);
      surface.removeEventListener('drop', fileDrag, true);
      surface.removeEventListener('dragleave', leave);
    },
  };
}
