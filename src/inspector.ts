import { isBibliographicRow } from './contracts';
import type {
  BulkResult,
  LibraryScope,
  Property,
  PropertyValue,
  Row,
  WorkspaceHost,
} from './contracts';
import { readProperty } from './extra';
import { messages, type Language } from './i18n';
import type {
  InspectorCreator,
  InspectorDetails,
  InspectorField,
  InspectorSection,
} from './inspector-native';
import { webURL } from './property-values';
import { createAttachmentIcon, createItemTypeIcon, createNativeFieldIcon } from './semantic-icons';

const HTML = 'http://www.w3.org/1999/xhtml';
const SECTIONS = ['info', 'notes', 'attachments'] as const;
const words = {
  details: ['Item details', '条目详情'],
  info: ['Info', '信息'],
  notes: ['Notes', '笔记'],
  attachments: ['Attachments', '附件'],
  empty: ['Select a single item to see its details.', '选择一条文献以查看详情。'],
  unavailable: ['Item details are unavailable.', '无法显示此条目的详情。'],
  loading: ['Loading details…', '正在加载详情…'],
  untitled: ['Untitled item', '未命名条目'],
  locate: ['Show in Zotero', '在 Zotero 中定位'],
  readOnly: ['Read only', '只读'],
  trash: ['In trash', '在回收站中'],
  type: ['Item type', '条目类型'],
  metadata: ['Bibliographic details', '文献资料'],
  yearHint: ['Edit Date to update this year.', '请在日期字段中修改年份。'],
  creators: ['Creators', '创作者'],
  noCreators: ['No creators', '没有创作者'],
  addCreator: ['Add creator', '添加创作者'],
  firstName: ['Given name', '名'],
  lastName: ['Family name', '姓'],
  name: ['Name', '名称'],
  role: ['Role', '角色'],
  mode: ['Name format', '姓名格式'],
  singleName: ['Single field', '单字段'],
  twoNames: ['Two fields', '双字段'],
  up: ['Move creator up', '上移创作者'],
  down: ['Move creator down', '下移创作者'],
  removeCreator: ['Remove creator', '移除创作者'],
  bases: ['Bases properties', 'Bases 属性'],
  noProperties: ['No custom properties', '没有自定义属性'],
  tags: ['Tags', '标签'],
  noTags: ['No tags', '没有标签'],
  addTag: ['Add a tag', '添加标签'],
  removeTag: ['Remove tag', '移除标签'],
  collections: ['Collections', '分类'],
  noCollections: ['Not in any collection', '不属于任何分类'],
  addCollection: ['Add to collection', '添加到分类'],
  removeCollection: ['Remove from collection', '从分类中移除'],
  noNotes: ['No notes for this item.', '此条目没有笔记。'],
  newNote: ['New note', '新建笔记'],
  openNote: ['Open note', '打开笔记'],
  untitledNote: ['Untitled note', '未命名笔记'],
  trashNote: ['Move note to trash', '将笔记移到回收站'],
  noAttachments: ['No attachments for this item.', '此条目没有附件。'],
  addAttachment: ['Add files', '添加文件'],
  openAttachment: ['Open attachment', '打开附件'],
  showFile: ['Show file', '显示文件'],
  renameFile: ['Rename from metadata', '按元数据重命名'],
  trashAttachment: ['Move attachment to trash', '将附件移到回收站'],
  pdf: ['PDF', 'PDF'],
  epub: ['EPUB', 'EPUB'],
  snapshot: ['Snapshot', '网页快照'],
  file: ['File', '文件'],
  link: ['Web link', '网页链接'],
  openLink: ['Open link', '打开链接'],
  add: ['Add', '添加'],
  cancel: ['Cancel', '取消'],
  unset: ['Not set', '未设置'],
  yes: ['Yes', '是'],
  no: ['No', '否'],
  confirmType: ['Changing the item type will remove these fields:', '更改条目类型将移除以下字段：'],
  addedFiles: ['Added', '已添加'],
  skippedFiles: ['Skipped', '已跳过'],
} as const;

type SectionSlot = {
  readonly node: HTMLElement;
  readonly signature: string;
  readonly editKey: string | undefined;
};
type Info = Extract<InspectorDetails, { section: 'info' }>;
type CreatorDraft = { first: string; last: string; role: number; mode: number };
type Selection = {
  row: Row;
  properties: readonly Property[];
  navigation: readonly LibraryScope[];
  section: InspectorSection;
  details?: InspectorDetails;
  scroll: Partial<Record<InspectorSection, number>>;
  unavailable: boolean;
  creatorForm?: CreatorDraft;
  creatorWrites?: { value: readonly InspectorCreator[]; remaining: number };
};

export function createInspector(
  root: HTMLElement,
  options: {
    host: WorkspaceHost;
    language: Language;
    navigate: (scope: string) => void;
    error: () => void;
  },
) {
  const { host, language, navigate, error } = options;
  const native = host.inspector;
  const doc = root.ownerDocument;
  const t = messages(words, language);
  const node = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string) => {
    const element = doc.createElementNS(HTML, tag) as HTMLElementTagNameMap[K];
    if (className) element.className = className;
    return element;
  };
  const banner = node('div', 'zb-inspector-banner');
  const identity = node('div', 'zb-inspector-identity');
  const icon = node('span', 'zb-inspector-icon');
  const heading = node('h2', 'zb-inspector-title');
  const subtitle = node('div', 'zb-inspector-subtitle');
  const badge = node('span', 'zb-inspector-badge');
  identity.append(heading, subtitle);
  banner.append(icon, identity, badge);
  const tabs = node('div', 'zb-inspector-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', t('details'));
  const body = node('div', 'zb-inspector-body');
  body.setAttribute('role', 'tabpanel');
  const status = node('div', 'zb-inspector-status');
  status.setAttribute('role', 'status');
  status.hidden = true;
  root.setAttribute('aria-label', t('details'));
  root.append(banner, tabs, body, status);

  const slots = new Map<string, SectionSlot>();
  const tabButtons = new Map<InspectorSection, HTMLButtonElement>();
  let current: Selection | undefined;
  let revision = 0;
  let disposed = false;
  let painting = false;
  let iconType = '';

  function button(
    label: string,
    action: string,
    invoke: () => void,
    text = label,
  ): HTMLButtonElement {
    const element = node('button', 'zb-inspector-button');
    element.type = 'button';
    element.dataset.action = action;
    element.textContent = text;
    if (text !== label) {
      element.title = label;
      element.setAttribute('aria-label', label);
    }
    element.addEventListener('click', invoke);
    return element;
  }
  for (const section of SECTIONS) {
    const tab = button(t(section), 'section', () => {
      if (current) showSection(current, section);
    });
    tab.dataset.section = section;
    tab.setAttribute('role', 'tab');
    tab.addEventListener('keydown', (event) => {
      const index = SECTIONS.indexOf(section);
      const next =
        event.key === 'ArrowLeft'
          ? (index + SECTIONS.length - 1) % SECTIONS.length
          : event.key === 'ArrowRight'
            ? (index + 1) % SECTIONS.length
            : event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? SECTIONS.length - 1
                : -1;
      if (!current || next === -1) return;
      event.preventDefault();
      event.stopPropagation();
      const selected = SECTIONS[next]!;
      showSection(current, selected);
      tabButtons.get(selected)?.focus();
    });
    tabButtons.set(section, tab);
    tabs.append(tab);
  }

  function clearStatus(): void {
    status.hidden = true;
    status.textContent = '';
  }
  function refresh(selection: Selection): void {
    const version = ++revision;
    const section = selection.section;
    if (!native || !isBibliographicRow(selection.row)) return;
    void native.read(selection.row.id, section, language).then(
      (details) => {
        if (revision !== version || current !== selection) return;
        selection.details = details;
        selection.unavailable = false;
        paint();
      },
      () => {
        if (revision !== version || current !== selection) return;
        // A deleted/moved item can briefly outlive its row in the catalog.
        selection.details = undefined;
        selection.unavailable = true;
        paint();
      },
    );
  }
  function showSection(selection: Selection, section: InspectorSection): void {
    if (selection.section === section) return;
    // Complete an inline edit against its original row/section before removing its input.
    const active = doc.activeElement as HTMLElement | null;
    if (active && body.contains(active)) active.blur();
    if (selection.details) selection.scroll[selection.section] = body.scrollTop;
    selection.section = section;
    selection.details = undefined;
    selection.unavailable = false;
    slots.clear();
    clearStatus();
    paint();
    refresh(selection);
  }
  async function act<T>(
    selection: Selection,
    operation: () => Promise<T>,
    success?: (result: T) => void,
    refreshDetails = true,
  ): Promise<void> {
    if (current !== selection || disposed) return;
    const section = selection.section;
    try {
      const result = await operation();
      if (current !== selection || selection.section !== section || disposed) return;
      success?.(result);
      if (refreshDetails) refresh(selection);
    } catch {
      if (current !== selection || selection.section !== section || disposed) return;
      error();
      if (refreshDetails) refresh(selection);
    }
  }
  function textControl(label: string, value: string, field: string, multiline = false) {
    const control = multiline
      ? node('textarea', 'zb-inspector-input')
      : node('input', 'zb-inspector-input');
    control.dataset.field = field;
    control.dataset.draft = '';
    control.setAttribute('aria-label', label);
    control.value = value;
    return control;
  }
  function bindText(
    selection: Selection,
    control: HTMLInputElement | HTMLTextAreaElement,
    save: (value: string) => Promise<unknown>,
    refreshDetails: boolean,
  ): void {
    let committed = control.value;
    let saved = committed;
    const commit = () => {
      const value = control.value;
      if (
        painting ||
        value === committed ||
        !control.isConnected ||
        current !== selection ||
        !selection.row.writable ||
        selection.row.deleted
      )
        return;
      committed = value;
      void act(
        selection,
        async () => {
          try {
            await save(value);
            saved = value;
          } catch (cause) {
            // A rejection must not overwrite a newer draft in this still-focused control.
            if (committed === value) {
              committed = saved;
              if (control.value === value) control.value = saved;
            }
            throw cause;
          }
        },
        undefined,
        refreshDetails,
      );
    };
    control.addEventListener('blur', commit);
    control.addEventListener('keydown', (raw) => {
      const event = raw as KeyboardEvent;
      if (event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        control.value = committed;
        control.blur();
      } else if (event.key === 'Enter' && !(event.shiftKey && control.localName === 'textarea')) {
        event.preventDefault();
        event.stopPropagation();
        commit();
      }
    });
  }
  function selectControl(
    label: string,
    field: string,
    choices: readonly { value: string; label: string }[],
    value: string,
  ): HTMLSelectElement {
    const control = node('select', 'zb-inspector-input');
    control.dataset.field = field;
    control.setAttribute('aria-label', label);
    for (const choice of choices) {
      const option = node('option');
      option.value = choice.value;
      option.textContent = choice.label;
      control.append(option);
    }
    control.value = value;
    return control;
  }
  function group(title: string, action?: HTMLButtonElement): HTMLElement {
    const section = node('section', 'zb-inspector-group');
    const bar = node('div', 'zb-inspector-group-bar');
    const label = node('h3', 'zb-inspector-group-title');
    label.textContent = title;
    bar.append(label);
    if (action) bar.append(action);
    section.append(bar);
    return section;
  }
  function muted(text: string, className = 'zb-inspector-muted') {
    const line = node('p', className);
    line.textContent = text;
    return line;
  }
  function labeled(label: string, control: HTMLElement, wide = false): HTMLElement {
    const line = node('div', 'zb-inspector-field');
    const caption = node('span', 'zb-inspector-caption');
    caption.textContent = label;
    if (wide) line.classList.add('zb-inspector-field-wide');
    line.append(caption, control);
    return line;
  }
  function displayValue(field: string, value: string): HTMLElement {
    const text = node('span', 'zb-inspector-value');
    text.dataset.field = field;
    text.textContent = value || '—';
    return text;
  }
  function linkValue(
    field: string,
    value: string,
    url: string | undefined,
    control?: HTMLElement,
  ): HTMLElement {
    if (!url) return control ?? displayValue(field, value);
    const link = node('a', 'zb-inspector-link');
    link.href = url;
    link.title = t('openLink');
    link.dataset.action = 'open-link';
    link.textContent = control ? '↗' : value;
    if (control) link.setAttribute('aria-label', t('openLink'));
    else link.dataset.field = field;
    link.addEventListener('click', (event) => {
      event.preventDefault();
      native!.openLink(url);
    });
    if (!control) return link;
    const wrapper = node('div', 'zb-inspector-inline');
    wrapper.append(control, link);
    return wrapper;
  }
  function metadataField(
    selection: Selection,
    field: InspectorField,
    writable: boolean,
  ): HTMLElement {
    const wide = field.key === 'title' || field.key === 'abstractNote';
    let url = field.key === 'url' || field.key === 'DOI' ? webURL(field.value)?.href : undefined;
    if (field.key === 'DOI' && !url) {
      const doi = field.value.trim().replace(/^(?:info:)?doi:\s*/iu, '');
      if (/^10\.\d+(?:\.\d+)*\/\S+$/u.test(doi)) {
        try {
          const path = encodeURIComponent(doi)
            .replace(/%2F/gu, '/')
            .replace(/\/(?=\.{1,2}(?:\/|$))/gu, '%2F');
          url = `https://doi.org/${path}`;
        } catch {
          // Ill-formed imported metadata can be edited as text, not opened as a link.
        }
      }
    }
    if (!writable || !field.editable) {
      const value = linkValue(field.key, field.value, url);
      if (field.key === 'year' && !field.editable) value.title = t('yearHint');
      return labeled(field.label, value, wide);
    }
    const control = textControl(field.label, field.value, field.key, field.key === 'abstractNote');
    if (control.localName === 'textarea') (control as HTMLTextAreaElement).rows = 5;
    if (field.key === 'year') control.inputMode = 'numeric';
    bindText(
      selection,
      control,
      (value) => native!.setField(selection.row.id, field.key, value),
      true,
    );
    return labeled(field.label, linkValue(field.key, field.value, url, control), wide);
  }
  function typeField(selection: Selection, detail: Info, writable: boolean): HTMLElement {
    const label = t('type');
    if (!writable)
      return labeled(
        label,
        displayValue(
          'itemType',
          detail.types.find(({ id }) => id === detail.type)?.label ?? selection.row.type,
        ),
      );
    const control = selectControl(
      label,
      'itemType',
      detail.types.map(({ id, label }) => ({ value: String(id), label })),
      String(detail.type),
    );
    control.addEventListener('change', () => {
      const requested = control.value;
      const original = String(detail.type);
      control.value = original;
      if (requested === original) return;
      control.disabled = true;
      void act(selection, async () => {
        try {
          await native!.changeType(selection.row.id, Number(requested), language, (fields) => {
            if (current !== selection || selection.section !== 'info') return false;
            return (
              doc.defaultView?.confirm(
                `${t('confirmType')}\n\n${fields.map((field) => `• ${field}`).join('\n')}`,
              ) ?? false
            );
          });
        } finally {
          control.disabled = false;
        }
      });
    });
    return labeled(label, control);
  }

  async function changeCreators(
    selection: Selection,
    before: readonly InspectorCreator[],
    edit: (value: InspectorCreator[]) => void,
  ): Promise<void> {
    const details = selection.details;
    const pending = selection.creatorWrites ?? {
      value: details?.section === 'info' ? details.creators : before,
      remaining: 0,
    };
    const expected = pending.value;
    const next = [...expected];
    edit(next);
    pending.value = next;
    pending.remaining++;
    selection.creatorWrites = pending;
    try {
      await native!.setCreators(selection.row.id, expected, next);
      if (selection.details?.section === 'info' && selection.details === details) {
        selection.details = { ...selection.details, creators: next };
      }
    } finally {
      if (--pending.remaining === 0) selection.creatorWrites = undefined;
    }
  }
  function creatorRow(
    selection: Selection,
    detail: Info,
    creators: readonly InspectorCreator[],
    index: number,
    writable: boolean,
  ): HTMLElement {
    const creator = creators[index]!;
    const entry = node('div', 'zb-inspector-creator');
    const role = detail.roles.find(({ id }) => id === creator.creatorTypeID)?.label ?? t('role');
    if (!writable) {
      entry.append(
        displayValue(
          'creatorName',
          [creator.firstName, creator.lastName].filter(Boolean).join(' '),
        ),
        muted(role),
      );
      return entry;
    }
    let observed = creator;
    const edit = (apply: (value: InspectorCreator[], item: InspectorCreator) => void) =>
      changeCreators(selection, creators, (next) => {
        const item = next[index];
        if (
          !item ||
          item.firstName !== observed.firstName ||
          item.lastName !== observed.lastName ||
          item.fieldMode !== observed.fieldMode ||
          item.creatorTypeID !== observed.creatorTypeID
        ) {
          throw new Error('Creator changed before editing');
        }
        apply(next, item);
      });
    const nameFields = node('div', 'zb-inspector-creator-names');
    const roleControl = selectControl(
      t('role'),
      'creatorType',
      detail.roles.map(({ id, label }) => ({ value: String(id), label })),
      String(creator.creatorTypeID),
    );
    const update = async (patch: Partial<InspectorCreator>) => {
      const before = observed;
      let after = observed;
      try {
        await edit((next, item) => {
          observed = after = next[index] = { ...item, ...patch };
        });
      } catch (cause) {
        if (observed === after) observed = before;
        throw cause;
      }
    };
    roleControl.addEventListener('change', () => {
      const creatorTypeID = Number(roleControl.value);
      void act(selection, () => update({ creatorTypeID }), undefined, true);
    });
    if (creator.fieldMode === 0) {
      const first = textControl(t('firstName'), creator.firstName, 'creatorFirstName');
      bindText(selection, first, (value) => update({ firstName: value.trim().normalize() }), true);
      nameFields.append(first);
    }
    const last = textControl(
      t(creator.fieldMode === 0 ? 'lastName' : 'name'),
      creator.lastName,
      'creatorLastName',
    );
    bindText(selection, last, (value) => update({ lastName: value.trim().normalize() }), true);
    nameFields.append(last);
    const tools = node('div', 'zb-inspector-creator-tools');
    const changeMode = button(
      t(creator.fieldMode === 0 ? 'singleName' : 'twoNames'),
      'creator-mode',
      () => {
        void act(selection, () =>
          edit((next, item) => {
            next[index] =
              item.fieldMode === 0
                ? {
                    ...item,
                    fieldMode: 1,
                    firstName: '',
                    lastName: [item.firstName, item.lastName].filter(Boolean).join(' '),
                  }
                : { ...item, fieldMode: 0 };
          }),
        );
      },
      creator.fieldMode === 0 ? '1' : '2',
    );
    const move = (by: number) => {
      void act(selection, () =>
        edit((next) => {
          const target = index + by;
          if (target < 0 || target >= next.length) return;
          [next[index], next[target]] = [next[target]!, next[index]!];
        }),
      );
    };
    const up = button(t('up'), 'creator-up', () => move(-1), '↑');
    const down = button(t('down'), 'creator-down', () => move(1), '↓');
    up.disabled = index === 0;
    down.disabled = index === creators.length - 1;
    const remove = button(
      t('removeCreator'),
      'remove-creator',
      () => {
        void act(selection, () =>
          edit((next) => {
            next.splice(index, 1);
          }),
        );
      },
      '×',
    );
    tools.append(roleControl, changeMode, up, down, remove);
    entry.append(nameFields, tools);
    return entry;
  }
  function addCreator(
    selection: Selection,
    detail: Info,
    creators: readonly InspectorCreator[],
    draft: CreatorDraft,
  ): HTMLElement {
    const entry = node('div', 'zb-inspector-creator');
    const names = node('div', 'zb-inspector-creator-names');
    const first = textControl(t('firstName'), draft.first, 'newCreatorFirstName');
    first.hidden = draft.mode === 1;
    first.addEventListener('input', () => {
      draft.first = first.value;
    });
    const last = textControl(
      t(draft.mode === 0 ? 'lastName' : 'name'),
      draft.last,
      'newCreatorLastName',
    );
    last.addEventListener('input', () => {
      draft.last = last.value;
    });
    const role = selectControl(
      t('role'),
      'newCreatorType',
      detail.roles.map(({ id, label }) => ({ value: String(id), label })),
      String(draft.role),
    );
    role.addEventListener('change', () => {
      draft.role = Number(role.value);
    });
    const mode = selectControl(
      t('mode'),
      'newCreatorMode',
      [
        { value: '0', label: t('twoNames') },
        { value: '1', label: t('singleName') },
      ],
      String(draft.mode),
    );
    mode.addEventListener('change', () => {
      draft.mode = Number(mode.value);
      first.hidden = draft.mode === 1;
      last.setAttribute('aria-label', t(draft.mode === 0 ? 'lastName' : 'name'));
    });
    function submit(): void {
      if (submitButton.disabled) return;
      const firstName = draft.mode === 0 ? first.value.trim().normalize() : '';
      const lastName = last.value.trim().normalize();
      if (!firstName && !lastName) return;
      submitButton.disabled = true;
      void act(selection, async () => {
        try {
          await changeCreators(selection, creators, (next) => {
            next.push({ firstName, lastName, creatorTypeID: draft.role, fieldMode: draft.mode });
          });
          selection.creatorForm = undefined;
        } finally {
          submitButton.disabled = false;
        }
      });
    }
    const submitButton = button(t('add'), 'save-creator', submit);
    const cancel = () => {
      selection.creatorForm = undefined;
      paint();
      body.querySelector<HTMLButtonElement>('[data-action="add-creator"]')?.focus();
    };
    const controls = node('div', 'zb-inspector-creator-tools');
    const actions = node('div', 'zb-inspector-row-actions');
    actions.append(submitButton, button(t('cancel'), 'cancel-creator', cancel));
    controls.append(role, mode);
    names.append(first, last);
    entry.append(names, controls, actions);
    entry.addEventListener('keydown', (event) => {
      if (event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cancel();
      } else if (event.key === 'Enter' && (event.target === first || event.target === last)) {
        event.preventDefault();
        event.stopPropagation();
        submit();
      }
    });
    return entry;
  }

  function propertyField(
    selection: Selection,
    property: Property,
    value: PropertyValue,
    writable: boolean,
  ): HTMLElement {
    const field = `property:${property.key}`;
    const text = Array.isArray(value)
      ? value.join(' · ')
      : typeof value === 'boolean'
        ? t(value ? 'yes' : 'no')
        : typeof value === 'string'
          ? value
          : '';
    const url = property.type === 'url' ? webURL(text)?.href : undefined;
    if (!writable) return labeled(property.key, linkValue(field, text, url));
    const save = (value: PropertyValue) => host.setProperty(selection.row.id, property.key, value);
    if (property.type === 'checkbox') {
      const check = node('input', 'zb-inspector-check');
      check.type = 'checkbox';
      check.dataset.field = field;
      check.setAttribute('aria-label', property.key);
      check.checked = value === true;
      check.addEventListener('change', () => {
        const next = check.checked;
        void act(
          selection,
          async () => {
            try {
              await save(next);
            } catch (cause) {
              if (check.checked === next) check.checked = !next;
              throw cause;
            }
          },
          undefined,
          false,
        );
      });
      return labeled(property.key, check);
    }
    if (property.type === 'single-select' || property.type === 'rating') {
      const choices = [{ value: '', label: t('unset') }];
      const values =
        property.type === 'rating' ? ['1', '2', '3', '4', '5'] : (property.options ?? []);
      for (const option of values)
        choices.push({
          value: option,
          label: property.type === 'rating' ? `${'★'.repeat(Number(option))} (${option})` : option,
        });
      if (text && !values.includes(text)) choices.push({ value: text, label: text });
      const select = selectControl(property.key, field, choices, text);
      if (text && !values.includes(text))
        select.options[select.options.length - 1]!.disabled = true;
      select.addEventListener('change', () => {
        const next = select.value;
        void act(
          selection,
          async () => {
            try {
              await save(next || null);
            } catch (cause) {
              if (select.value === next) select.value = text;
              throw cause;
            }
          },
          undefined,
          false,
        );
      });
      return labeled(property.key, select);
    }
    if (property.type === 'multi-select') {
      const options = new Set(property.options);
      const selected = new Set(Array.isArray(value) ? value : []);
      const list = node('div', 'zb-inspector-pills');
      list.dataset.field = field;
      list.setAttribute('role', 'group');
      list.setAttribute('aria-label', property.key);
      for (const choice of new Set([...options, ...selected])) {
        const label = node('label', 'zb-inspector-pill');
        const check = node('input', 'zb-inspector-check');
        check.type = 'checkbox';
        check.checked = selected.has(choice);
        check.addEventListener('change', () => {
          const checked = check.checked;
          if (checked) selected.add(choice);
          else selected.delete(choice);
          void act(
            selection,
            async () => {
              try {
                await save([...selected]);
                if (!options.has(choice) && !check.checked) label.remove();
              } catch (cause) {
                if (check.checked === checked) {
                  check.checked = !checked;
                  if (checked) selected.delete(choice);
                  else selected.add(choice);
                }
                throw cause;
              }
            },
            undefined,
            false,
          );
        });
        label.append(check, choice);
        list.append(label);
      }
      return labeled(property.key, list, true);
    }
    const control = textControl(property.key, text, field);
    if (property.type === 'number') control.inputMode = 'decimal';
    if (property.type === 'url') control.inputMode = 'url';
    if (property.type === 'date') control.setAttribute('placeholder', 'YYYY-MM-DD');
    bindText(selection, control, (value) => save(value.trim() || null), false);
    return labeled(property.key, linkValue(field, text, url, control));
  }

  function tags(selection: Selection, writable: boolean): HTMLElement {
    const section = group(t('tags'));
    const pills = node('div', 'zb-inspector-pills');
    for (const tag of selection.row.tags) {
      const pill = node('span', 'zb-inspector-pill');
      const color = selection.row.nativeTagColors?.get(tag);
      if (color) {
        const dot = node('span', 'zb-inspector-pill-dot');
        dot.style.backgroundColor = color;
        pill.append(dot);
      }
      pill.append(tag);
      if (writable)
        pill.append(
          button(
            `${t('removeTag')}: ${tag}`,
            'remove-tag',
            () => {
              void act(
                selection,
                () => host.changeTag(selection.row.id, tag, false),
                undefined,
                false,
              );
            },
            '×',
          ),
        );
      pills.append(pill);
    }
    if (pills.childElementCount) section.append(pills);
    else section.append(muted(t('noTags')));
    return section;
  }
  function tagInput(selection: Selection): HTMLElement {
    const field = textControl(t('addTag'), '', 'tag');
    field.placeholder = t('addTag');
    const line = node('div', 'zb-inspector-inline');
    const add = () => {
      const tag = field.value.trim();
      if (!tag) return;
      field.value = '';
      void act(
        selection,
        async () => {
          try {
            await host.changeTag(selection.row.id, tag, true);
          } catch (cause) {
            if (!field.value) field.value = tag;
            throw cause;
          }
        },
        undefined,
        false,
      );
    };
    field.addEventListener('keydown', (raw) => {
      const event = raw as KeyboardEvent;
      if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Enter') add();
      else {
        field.value = '';
        field.blur();
      }
    });
    line.append(field, button(t('add'), 'add-tag', add));
    return line;
  }
  function collections(
    selection: Selection,
    choices: readonly LibraryScope[],
    writable: boolean,
  ): HTMLElement {
    const section = group(t('collections'));
    const pills = node('div', 'zb-inspector-pills');
    const membership = new Set(selection.row.collectionIDs);
    const change = (scope: string, add: boolean) => {
      void act(
        selection,
        async () => {
          const result = await host.bulk([selection.row.id], { kind: 'collection', scope, add });
          if (result.skipped) throw new Error('Collection could not be updated');
        },
        undefined,
        false,
      );
    };
    for (const scope of choices) {
      if (!membership.has(scope.collectionID!)) continue;
      const pill = node('span', 'zb-inspector-pill');
      const jump = button(scope.name, 'jump-collection', () => navigate(scope.id));
      jump.dataset.scope = scope.id;
      jump.title = scope.label;
      pill.append(jump);
      if (writable && scope.writable)
        pill.append(
          button(
            `${t('removeCollection')}: ${scope.label}`,
            'remove-collection',
            () => change(scope.id, false),
            '×',
          ),
        );
      pills.append(pill);
    }
    if (pills.childElementCount) section.append(pills);
    else if (!selection.row.collectionIDs?.length && selection.row.collections?.length) {
      for (const name of selection.row.collections) {
        const pill = node('span', 'zb-inspector-pill');
        pill.textContent = name;
        pills.append(pill);
      }
      section.append(pills);
    } else section.append(muted(t('noCollections')));
    const targets = choices.filter(
      (scope) => scope.writable && !membership.has(scope.collectionID!),
    );
    if (writable && targets.length) {
      const label = t('addCollection');
      const select = selectControl(
        label,
        'collection',
        [
          { value: '', label },
          ...targets.map((scope) => ({ value: scope.id, label: scope.label })),
        ],
        '',
      );
      select.dataset.action = 'add-collection';
      select.addEventListener('change', () => {
        if (!select.value) return;
        change(select.value, true);
        select.value = '';
      });
      section.append(select);
    }
    return section;
  }
  function attachmentResult(result: BulkResult): void {
    if (!result.changed && !result.skipped) return;
    status.textContent = `${t('addedFiles')} ${result.changed} · ${t('skippedFiles')} ${result.skipped}`;
    status.hidden = false;
  }
  function childCard(
    title: string,
    preview: string,
    open: HTMLButtonElement,
    childIcon: HTMLElement | undefined,
    actions: readonly HTMLElement[],
  ): HTMLElement {
    const card = node('article', 'zb-inspector-child');
    const row = node('div', 'zb-inspector-child-title');
    if (childIcon) row.append(childIcon);
    open.title = title;
    row.append(open);
    card.append(row);
    if (preview && preview !== title) card.append(muted(preview, 'zb-inspector-child-preview'));
    if (actions.length) {
      const actionRow = node('div', 'zb-inspector-row-actions');
      actionRow.append(...actions);
      card.append(actionRow);
    }
    return card;
  }
  function paint(): void {
    if (disposed) return;
    const selection = current;
    const details = selection?.details;
    const nonregular = !!selection && !isBibliographicRow(selection.row);
    const active = doc.activeElement;
    const desired: HTMLElement[] = [];
    const keep = new Set<string>();
    const slot = (key: string, value: unknown, make: () => HTMLElement, editKey?: string) => {
      keep.add(key);
      const signature = JSON.stringify(value);
      const old = slots.get(key);
      if (
        old &&
        (signature === old.signature ||
          (editKey &&
            editKey === old.editKey &&
            old.node.contains(active) &&
            active?.hasAttribute('data-draft')))
      ) {
        desired.push(old.node);
        return;
      }
      const node = make();
      slots.set(key, { node, signature, editKey });
      desired.push(node);
    };
    const writable = !!(selection?.row.writable && !selection.row.deleted && details?.writable);
    const section = selection?.section ?? 'info';
    const scroll = selection?.scroll[section] ?? 0;
    const hadContent = body.dataset.section === section && slots.size > 0 && !slots.has('loading');
    const oldTop = hadContent ? body.scrollTop : scroll;
    painting = true;
    try {
      banner.hidden = !selection;
      tabs.hidden = !selection || nonregular;
      if (selection) {
        const { row } = selection;
        const title =
          details?.section === 'info'
            ? (details.fields.find(({ key }) => key === 'title')?.value ?? row.title)
            : row.title;
        const headingText = title || t('untitled');
        heading.textContent = headingText;
        heading.title = headingText;
        subtitle.textContent =
          details?.section === 'info'
            ? (details.types.find(({ id }) => id === details.type)?.label ?? row.type)
            : row.type;
        badge.textContent = row.deleted
          ? t('trash')
          : !row.writable || (details && !details.writable)
            ? t('readOnly')
            : '';
        badge.hidden = !badge.textContent;
        const itemType = row.itemType ?? 'document';
        if (itemType !== iconType) {
          iconType = itemType;
          icon.replaceChildren(createItemTypeIcon(doc, itemType));
        }
        for (const [name, tab] of tabButtons) {
          tab.setAttribute('aria-selected', String(name === section));
          tab.tabIndex = name === section ? 0 : -1;
          const count =
            name === 'notes'
              ? details?.section === 'notes'
                ? details.notes.length
                : row.notesCount
              : name === 'attachments'
                ? details?.section === 'attachments'
                  ? details.attachments.length
                  : row.attachmentsCount
                : undefined;
          tab.textContent = count && Number(count) > 0 ? `${t(name)} · ${count}` : t(name);
        }
      }
      body.dataset.section = section;
      body.setAttribute('aria-label', t(nonregular ? 'details' : section));
      body.setAttribute(
        'aria-busy',
        String(!!(selection && native && !nonregular && !details && !selection.unavailable)),
      );
      if (!selection) slot('empty', '', () => muted(t('empty'), 'zb-inspector-empty'));
      else if (nonregular) {
        slot(
          'child-summary',
          [selection.row.itemType, selection.row.deleted, selection.row.attachment],
          () => {
            const summary = group(t('details'));
            const actions = node('div', 'zb-inspector-row-actions');
            actions.append(
              button(t('locate'), 'locate-item', () => {
                void act(selection, () => host.openItem(selection.row.id, false), undefined, false);
              }),
            );
            if (selection.row.attachment && !selection.row.deleted) {
              actions.append(
                button(t('openAttachment'), 'open-item-attachment', () => {
                  void act(
                    selection,
                    () => host.openItem(selection.row.id, 'attachment'),
                    undefined,
                    false,
                  );
                }),
              );
            }
            summary.append(actions);
            return summary;
          },
        );
      } else if (!details) {
        const unavailable = !native || selection.unavailable;
        slot('loading', unavailable, () =>
          muted(t(unavailable ? 'unavailable' : 'loading'), 'zb-inspector-empty'),
        );
      } else if (details.section === 'info') {
        slot('meta-header', '', () => group(t('metadata')));
        slot('type', [details.type, details.types, writable], () =>
          typeField(selection, details, writable),
        );
        for (const field of details.fields) {
          const canEdit = writable && field.editable;
          slot(
            `field:${field.key}`,
            [field, writable],
            () => metadataField(selection, field, writable),
            canEdit ? field.key : undefined,
          );
        }
        const creators = selection.creatorWrites?.value ?? details.creators;
        slot('creators-header', [writable, details.roles.length, !!selection.creatorForm], () => {
          const add =
            writable && details.roles.length && !selection.creatorForm
              ? button(`+ ${t('addCreator')}`, 'add-creator', () => {
                  selection.creatorForm = {
                    first: '',
                    last: '',
                    role: details.roles[0]!.id,
                    mode: 0,
                  };
                  paint();
                  body
                    .querySelector<HTMLInputElement>('[data-field="newCreatorFirstName"]')
                    ?.focus();
                })
              : undefined;
          return group(t('creators'), add);
        });
        if (creators.length) {
          creators.forEach((creator, index) => {
            slot(
              `creator:${index}`,
              [creator, details.roles, creators.length, writable],
              () => creatorRow(selection, details, creators, index, writable),
              writable ? `${details.type}:creator` : undefined,
            );
          });
        } else if (!selection.creatorForm) slot('no-creators', '', () => muted(t('noCreators')));
        if (writable && selection.creatorForm) {
          const draft = selection.creatorForm;
          slot(
            'creator-form',
            [details.roles, creators],
            () => addCreator(selection, details, creators, draft),
            `${details.type}:new-creator`,
          );
        }
        slot('properties-header', '', () => group(t('bases')));
        if (!selection.properties.length) slot('no-properties', '', () => muted(t('noProperties')));
        for (const property of selection.properties) {
          const value = readProperty(selection.row.extra, property);
          slot(
            `property:${property.key}`,
            [property, value, writable],
            () => propertyField(selection, property, value, writable),
            writable ? property.type : undefined,
          );
        }
        const colors = selection.row.tags.map((tag) => selection.row.nativeTagColors?.get(tag));
        slot('tags', [selection.row.tags, colors, writable], () => tags(selection, writable));
        if (writable) slot('tag-input', '', () => tagInput(selection), 'tags');
        const choices = selection.navigation.filter(
          (scope) => scope.kind === 'collection' && scope.libraryID === selection.row.libraryID,
        );
        const signatures = choices.map(({ id, name, label, writable }) => [
          id,
          name,
          label,
          writable,
        ]);
        slot(
          'collections',
          [selection.row.collectionIDs, selection.row.collections, signatures, writable],
          () => collections(selection, choices, writable),
        );
      } else if (details.section === 'notes') {
        slot('notes-header', writable, () =>
          group(
            t('notes'),
            writable
              ? button(`+ ${t('newNote')}`, 'new-note', () => {
                  void act(selection, () => native!.newNote(selection.row.id));
                })
              : undefined,
          ),
        );
        if (!details.notes.length) slot('no-notes', '', () => muted(t('noNotes')));
        for (const note of details.notes) {
          slot(`note:${note.id}`, [note, writable], () => {
            const title = note.title || t('untitledNote');
            const open = button(
              `${t('openNote')}: ${title}`,
              'open-note',
              () => {
                void act(
                  selection,
                  () => native!.openNote(selection.row.id, note.id),
                  undefined,
                  false,
                );
              },
              title,
            );
            open.dataset.childId = String(note.id);
            const actions =
              writable && note.writable
                ? [
                    button(t('trashNote'), 'trash-note', () => {
                      void act(selection, () => native!.trashNote(selection.row.id, note.id));
                    }),
                  ]
                : [];
            const card = childCard(
              title,
              note.preview,
              open,
              createNativeFieldIcon(doc, 'notes'),
              actions,
            );
            card.dataset.childId = String(note.id);
            return card;
          });
        }
      } else {
        const filesWritable =
          writable && selection.row.filesWritable !== false && details.filesWritable;
        slot('attachments-header', filesWritable, () =>
          group(
            t('attachments'),
            filesWritable
              ? button(`+ ${t('addAttachment')}`, 'add-attachment', () => {
                  void act(
                    selection,
                    () => native!.addAttachment(selection.row.id),
                    attachmentResult,
                  );
                })
              : undefined,
          ),
        );
        if (!details.attachments.length)
          slot('no-attachments', '', () => muted(t('noAttachments')));
        for (const attachment of details.attachments) {
          slot(`attachment:${attachment.id}`, [attachment, filesWritable, writable], () => {
            const title = attachment.title || t(attachment.kind);
            const open = button(
              `${t('openAttachment')}: ${title}`,
              'open-attachment',
              () => {
                void act(
                  selection,
                  () => native!.openAttachment(selection.row.id, attachment.id),
                  undefined,
                  false,
                );
              },
              title,
            );
            open.dataset.childId = String(attachment.id);
            const actions: HTMLElement[] = [];
            if (attachment.kind !== 'link') {
              actions.push(
                button(t('showFile'), 'show-file', () => {
                  void act(
                    selection,
                    () => native!.showFile(selection.row.id, attachment.id),
                    undefined,
                    false,
                  );
                }),
              );
              if (filesWritable && attachment.filesWritable)
                actions.push(
                  button(t('renameFile'), 'rename-file', () => {
                    void act(selection, () => native!.renameFile(selection.row.id, attachment.id));
                  }),
                );
            }
            if (writable && attachment.writable && (attachment.kind === 'link' || filesWritable))
              actions.push(
                button(t('trashAttachment'), 'trash-attachment', () => {
                  void act(selection, () =>
                    native!.trashAttachment(selection.row.id, attachment.id),
                  );
                }),
              );
            const detail =
              attachment.detail && attachment.detail !== title
                ? `${t(attachment.kind)} · ${attachment.detail}`
                : t(attachment.kind);
            const card = childCard(
              title,
              detail,
              open,
              attachment.kind === 'link'
                ? createNativeFieldIcon(doc, 'link')
                : createAttachmentIcon(doc, attachment.kind),
              actions,
            );
            card.dataset.childId = String(attachment.id);
            return card;
          });
        }
      }
      // Keep unchanged nodes in place: removing/reinserting even the same DOM node drops Gecko focus.
      const retained = new Set(desired);
      for (const child of Array.from(body.children)) {
        if (!retained.has(child as HTMLElement)) child.remove();
      }
      let next = body.firstElementChild;
      for (const child of desired) {
        if (child === next) next = next.nextElementSibling;
        else body.insertBefore(child, next);
      }
      for (const key of slots.keys()) {
        if (!keep.has(key)) slots.delete(key);
      }
      body.scrollTop = oldTop;
    } finally {
      painting = false;
    }
  }
  body.addEventListener('focusout', (event) => {
    if (painting || !current) return;
    const target = event.target as Element;
    if (!target.hasAttribute('data-draft')) return;
    // A failed or cancelled edit can leave a protected block with newer remote data.
    // Defer only if the new target isn't another control inside that block.
    const slot = [...slots.values()].find(({ node }) => node.contains(target));
    if (!slot || slot.node.contains(event.relatedTarget as Node | null)) return;
    void Promise.resolve().then(() => {
      if (current && !slot.node.contains(doc.activeElement)) paint();
    });
  });
  paint();
  return {
    render(
      row: Row | undefined,
      properties: readonly Property[],
      navigation: readonly LibraryScope[],
      section?: InspectorSection,
    ): void {
      if (disposed) return;
      if (!row || current?.row.id !== row.id) {
        const active = doc.activeElement as HTMLElement | null;
        if (active && body.contains(active)) active.blur();
        ++revision;
        current = row
          ? {
              row,
              properties,
              navigation,
              section: section ?? 'info',
              unavailable: false,
              scroll: {},
            }
          : undefined;
        slots.clear();
        clearStatus();
        paint();
        if (current) refresh(current);
      } else {
        current.row = row;
        current.properties = properties;
        current.navigation = navigation;
        if (section && current.section !== section) showSection(current, section);
        else {
          paint();
          refresh(current);
        }
      }
    },
    dispose(): void {
      disposed = true;
      ++revision;
      current = undefined;
      slots.clear();
      banner.remove();
      tabs.remove();
      body.remove();
      status.remove();
    },
  };
}
