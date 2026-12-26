import { NATIVE_COLUMN_DEFINITIONS, type AttachmentKind, type BulkResult } from './contracts';
import type { LibraryOwner, NativeContext, NativeItem, ZoteroData } from './data';
import type { Language } from './i18n';
import { webURL } from './property-values';

export type InspectorSection = 'info' | 'notes' | 'attachments';
type Choice = { readonly id: number; readonly label: string };
export type InspectorCreator = {
  readonly firstName: string;
  readonly lastName: string;
  readonly fieldMode: number;
  readonly creatorTypeID: number;
};
export type InspectorField = {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly editable: boolean;
};
export type InspectorDetails = { readonly writable: boolean; readonly filesWritable: boolean } & (
  | {
      readonly section: 'info';
      readonly type: number;
      readonly types: readonly Choice[];
      readonly fields: readonly InspectorField[];
      readonly creators: readonly InspectorCreator[];
      readonly roles: readonly Choice[];
    }
  | {
      readonly section: 'notes';
      readonly notes: readonly {
        readonly id: number;
        readonly title: string;
        readonly preview: string;
        readonly writable: boolean;
      }[];
    }
  | {
      readonly section: 'attachments';
      readonly attachments: readonly {
        readonly id: number;
        readonly title: string;
        readonly detail: string;
        readonly kind: AttachmentKind | 'link';
        readonly writable: boolean;
        readonly filesWritable: boolean;
      }[];
    }
);

export interface InspectorHost {
  read(id: number, section: InspectorSection, language: Language): Promise<InspectorDetails>;
  setField(id: number, field: string, value: string): Promise<void>;
  changeType(
    id: number,
    type: number,
    language: Language,
    confirm: (fields: readonly string[]) => boolean,
  ): Promise<boolean>;
  setCreators(
    id: number,
    expected: readonly InspectorCreator[],
    value: readonly InspectorCreator[],
  ): Promise<void>;
  newNote(id: number): Promise<unknown>;
  openNote(id: number, noteID: number): Promise<unknown>;
  trashNote(id: number, noteID: number): Promise<void>;
  addAttachment(id: number): Promise<BulkResult>;
  openAttachment(id: number, attachmentID: number): Promise<unknown>;
  showFile(id: number, attachmentID?: number): Promise<unknown>;
  renameFile(id: number, attachmentID: number): Promise<void>;
  trashAttachment(id: number, attachmentID: number): Promise<void>;
  openLink(url: string): void;
}

type Item = NativeItem & {
  readonly attachmentFilename?: string;
  getCreators(): readonly InspectorCreator[];
  setField(field: number, value: string): boolean;
  getFieldsNotInType(type: number, convert: true): readonly number[] | false;
  setType(type: number): void;
  setCreator(index: number, value: InspectorCreator, options: { strict: true }): boolean;
  removeCreator(index: number): void;
  isNote(): boolean;
  isAttachment(): boolean;
  getNote(): string;
  getNoteTitle(): string;
  getFilePathAsync(): Promise<string | false>;
  numNonHTMLFileAttachments(): number;
  renameAttachmentFile(
    name: string,
    options: { unique: true; updateTitle: true },
  ): Promise<boolean | number>;
};
type NativeChoice = { readonly id: number; readonly name: string };
type NativeLabels = {
  readonly itemTypes: Readonly<Record<string, string>>;
  readonly creatorTypes: Readonly<Record<string, string>>;
  readonly fields: Readonly<Record<string, string>>;
};
type InspectorZotero = ZoteroData & {
  readonly locale: string;
  readonly Item: new (type: 'note') => {
    libraryID: number;
    parentID: number;
    setNote(text: string): void;
    saveTx(options: { notifierData: { autoSyncDelay: number } }): Promise<number>;
  };
  readonly Notes: { readonly AUTO_SYNC_DELAY: number };
  readonly Items: ZoteroData['Items'] & {
    loadDataTypes(items: readonly NativeItem[], types: readonly ['note']): Promise<void>;
    trashTx(id: number): Promise<void>;
  };
  readonly ItemTypes: ZoteroData['ItemTypes'] & { getAll(): readonly NativeChoice[] };
  readonly ItemFields: ZoteroData['ItemFields'] & {
    getName(id: number): string;
    getLocalizedString(id: number): string;
  };
  readonly CreatorTypes: {
    getTypesForItemType(type: number): readonly NativeChoice[];
    getLocalizedString(id: number): string;
  };
  readonly Utilities: ZoteroData['Utilities'] & { unescapeHTML(html: string): string };
  readonly Attachments: {
    importFromFile(options: {
      file: string;
      parentItemID: number;
      fileBaseName?: string;
    }): Promise<NativeItem>;
    shouldAutoRenameFile(link: false, libraryID: number): boolean;
    getRenamedFileBaseNameIfAllowedType(parent: NativeItem, path: string): Promise<string | false>;
    getFileBaseNameFromItem(parent: NativeItem, options: { attachmentTitle: string }): string;
    getCorrectFileExtension(item: NativeItem): string;
  };
  readonly File: { getResourceAsync(uri: string): Promise<string> };
  getString(key: string): string;
  launchURL(url: string): void;
};
interface NativePicker {
  readonly modeOpenMultiple: number;
  readonly filterAll: number;
  readonly returnOK: number;
  readonly files: readonly string[];
  init(window: LibraryOwner, title: string, mode: number): void;
  appendFilters(filter: number): void;
  show(): Promise<number>;
}
type InspectorOwner = LibraryOwner & {
  readonly ChromeUtils: { importESModule(uri: string): { FilePicker: new () => NativePicker } };
  readonly ZoteroPane: {
    openNote(id: number, options: { openInWindow: true }): Promise<unknown>;
    viewAttachment(id: number, event: undefined, noLocate: boolean): Promise<unknown>;
    showAttachmentInFilesystem(id: number, noLocate: boolean): Promise<unknown>;
  };
};

const labelsByHost = new WeakMap<
  ZoteroData,
  Promise<Readonly<Partial<Record<string, NativeLabels>>>>
>();
const SPECIAL_TYPES = new Set(['attachment', 'note', 'annotation']);
const MAIN_FIELDS = [
  { field: 'title', baseMapped: true },
  { field: 'abstractNote', baseMapped: false },
  { field: 'publicationTitle', baseMapped: true },
  { field: 'conferenceName', baseMapped: false },
  { field: 'date', baseMapped: true },
  { field: 'volume', baseMapped: true },
  { field: 'issue', baseMapped: true },
  { field: 'pages', baseMapped: true },
  { field: 'DOI', baseMapped: true },
  { field: 'url', baseMapped: true },
  { field: 'publisher', baseMapped: true },
  { field: 'journalAbbreviation', baseMapped: false },
  { field: 'shortTitle', baseMapped: false },
  { field: 'place', baseMapped: true },
] as const;
const labels = new Map<string, readonly [string, string]>([
  ...NATIVE_COLUMN_DEFINITIONS.flatMap(({ field, labels }) =>
    field ? [[field, labels] as const] : [],
  ),
  ['abstractNote', ['Abstract', '摘要']],
  ['publicationTitle', ['Publication', '期刊／来源']],
  ['conferenceName', ['Conference', '会议名称']],
  ['date', ['Date', '日期']],
  ['year', ['Year', '年份']],
]);
const YEAR_PATTERN = /(?<!\d)\d{4}(?!\d)/gu;

function fieldBinding(
  zotero: InspectorZotero,
  item: NativeItem,
  field: (typeof MAIN_FIELDS)[number],
): number | false {
  const id = zotero.ItemFields.getID(field.field);
  if (!id) return false;
  const mapped =
    (field.baseMapped && zotero.ItemFields.getFieldIDFromTypeAndBase(item.itemTypeID, id)) || id;
  return zotero.ItemFields.isValidForType(mapped, item.itemTypeID) ? mapped : false;
}

function yearMatch(date: string, year: string): RegExpMatchArray | undefined {
  if (!year || year === '0000') return undefined;
  const matches = [...date.matchAll(YEAR_PATTERN)].filter(([part]) => part === year);
  return matches.length === 1 ? matches[0] : undefined;
}

function sameCreator(a: InspectorCreator, b: InspectorCreator): boolean {
  return (
    a.creatorTypeID === b.creatorTypeID &&
    a.fieldMode === b.fieldMode &&
    a.firstName === b.firstName &&
    a.lastName === b.lastName
  );
}

export function createInspectorHost(context: NativeContext): InspectorHost {
  const { enqueue, requireItem, writable } = context;
  const zotero = context.zotero as InspectorZotero;
  const owner = context.owner as InspectorOwner;
  const pane = owner.ZoteroPane;

  async function openNote(id: number) {
    const editor = await pane.openNote(id, { openInWindow: true });
    context.noteOpened?.(editor);
    return editor;
  }

  async function nativeLabels(language: Language): Promise<NativeLabels | undefined> {
    if (language === 'en' ? /^en(?:-|$)/iu.test(zotero.locale) : zotero.locale === language) return;
    let pending = labelsByHost.get(zotero);
    if (!pending) {
      pending = zotero.File.getResourceAsync('resource://zotero/schema/global/schema.json')
        .then((json) => (JSON.parse(json) as { locales: Record<string, NativeLabels> }).locales)
        .catch(() => ({}));
      labelsByHost.set(zotero, pending);
    }
    return (await pending)[language === 'en' ? 'en-US' : language];
  }

  function itemTypes() {
    return zotero.ItemTypes.getAll().filter(({ name }) => !SPECIAL_TYPES.has(name));
  }
  function canWrite(item: NativeItem): boolean {
    return !item.deleted && writable(item);
  }
  function canWriteFiles(item: NativeItem): boolean {
    const library = zotero.Libraries.get(item.libraryID);
    return !!(library && library.filesEditable && canWrite(item));
  }
  function assertWritable(item: NativeItem, files = false): void {
    if (!(files ? canWriteFiles(item) : canWrite(item))) throw new Error('Item is read-only');
  }
  async function editable(id: number, files = false): Promise<Item> {
    const item = (await requireItem(id)) as Item;
    assertWritable(item, files);
    return item;
  }
  function belongs(item: Item, parent: NativeItem, kind: 'note' | 'attachment'): boolean {
    return (
      !item.deleted &&
      item.parentID === parent.id &&
      item.libraryID === parent.libraryID &&
      (kind === 'note' ? item.isNote() : item.isAttachment())
    );
  }
  function linkedNote(item: NativeItem, parent: NativeItem): boolean {
    return (
      !item.deleted &&
      !item.parentID &&
      item.isNote() &&
      item.libraryID === parent.libraryID &&
      !!parent.key &&
      item.relatedItems.includes(parent.key)
    );
  }
  async function child(parent: NativeItem, id: number, kind: 'note' | 'attachment'): Promise<Item> {
    const item = (await zotero.Items.getAsync(id)) as Item | false | undefined;
    if (!item || !belongs(item, parent, kind)) throw new Error('Child item is no longer available');
    return item;
  }
  async function children(parent: NativeItem, kind: 'note' | 'attachment'): Promise<Item[]> {
    await zotero.Items.loadDataTypes([parent], ['childItems']);
    const ids = kind === 'note' ? parent.getNotes(false) : parent.getAttachments(false);
    const related = kind === 'note' && context.relatedNotes?.(parent.id);
    if (!ids.length && !related) return [];
    const entries = (await zotero.Items.getAsync(related ? [...ids, ...related] : ids)) as Item[];
    if (related) await zotero.Items.loadDataTypes(entries, ['relations']);
    return entries.filter(
      (item) => belongs(item, parent, kind) || (related && linkedNote(item, parent)),
    );
  }
  async function trashChild(
    id: number,
    childID: number,
    kind: 'note' | 'attachment',
  ): Promise<void> {
    await enqueue(async () => {
      const parent = await editable(id);
      const item = await child(parent, childID, kind);
      const files = kind === 'attachment' && item.isFileAttachment();
      assertWritable(parent, files);
      assertWritable(item, files);
      await zotero.Items.trashTx(item.id);
    });
  }

  return {
    async read(id, section, language) {
      const item = (await requireItem(id, true)) as Item;
      if (section === 'info') {
        const [native] = await Promise.all([
          nativeLabels(language),
          zotero.Items.loadDataTypes([item], ['creators']),
        ]);
        const type = item.itemTypeID;
        const titles = (key: string) => labels.get(key)![language === 'zh-CN' ? 1 : 0];
        const fields: InspectorField[] = [];
        const seen = new Set<number>();
        for (const binding of MAIN_FIELDS) {
          const field = fieldBinding(zotero, item, binding);
          if (!field || seen.has(field)) continue;
          seen.add(field);
          const key = binding.field;
          const nativeName = zotero.ItemFields.getName(field);
          const label =
            nativeName === key
              ? titles(key)
              : (native?.fields[nativeName] ??
                zotero.ItemFields.getLocalizedString(field) ??
                titles(key));
          const value = item.getField(field);
          fields.push({ key, label, value, editable: true });
          if (key === 'date') {
            const year = item.getField('year');
            fields.push({
              key: 'year',
              label: titles('year'),
              value: year === '0000' ? '' : year,
              editable: !value || !!yearMatch(value, year),
            });
          }
        }
        const collator = new Intl.Collator(language);
        return {
          section,
          writable: canWrite(item),
          filesWritable: canWriteFiles(item),
          type,
          fields,
          types: itemTypes()
            .map(({ id, name }) => ({
              id,
              label: native?.itemTypes[name] ?? zotero.ItemTypes.getLocalizedString(id),
            }))
            .sort((a, b) => collator.compare(a.label, b.label)),
          creators: item.getCreators() as readonly InspectorCreator[],
          roles: zotero.CreatorTypes.getTypesForItemType(type).map(({ id, name }) => ({
            id,
            label: native?.creatorTypes[name] ?? zotero.CreatorTypes.getLocalizedString(id),
          })),
        };
      }
      if (section === 'notes') {
        const notes = await children(item, 'note');
        if (notes.length) await zotero.Items.loadDataTypes(notes, ['note']);
        const writable = canWrite(item);
        return {
          section,
          writable,
          filesWritable: canWriteFiles(item),
          notes: notes
            .filter((note) => belongs(note, item, 'note') || linkedNote(note, item))
            .map((note) => ({
              id: note.id,
              title: note.getNoteTitle(),
              preview: zotero.Utilities.unescapeHTML(
                note.getNote().replace(/<\/(?:p|li|h[1-6]|blockquote|div)>|<br\s*\/?>/giu, '$& '),
              )
                .replace(/\s+/gu, ' ')
                .trim()
                .slice(0, 360),
              // A shared standalone note must not be trashed as a child.
              writable: note.parentID === item.id && writable && canWrite(note),
            })),
        };
      }
      const attachments = await children(item, 'attachment');
      if (attachments.length) await zotero.Items.loadDataTypes(attachments, ['itemData']);
      const writable = canWrite(item);
      const filesWritable = canWriteFiles(item);
      return {
        section,
        writable,
        filesWritable,
        attachments: attachments
          .filter((attachment) => belongs(attachment, item, 'attachment'))
          .map((attachment) => {
            const file = attachment.isFileAttachment();
            const detail = file
              ? (attachment.attachmentFilename ?? '')
              : attachment.getField('url');
            return {
              id: attachment.id,
              title: attachment.getField('title') || detail,
              detail,
              kind: !file
                ? 'link'
                : attachment.isPDFAttachment()
                  ? 'pdf'
                  : attachment.isEPUBAttachment()
                    ? 'epub'
                    : attachment.isSnapshotAttachment()
                      ? 'snapshot'
                      : 'file',
              writable: file
                ? filesWritable && canWriteFiles(attachment)
                : writable && canWrite(attachment),
              filesWritable: file && filesWritable && canWriteFiles(attachment),
            };
          }),
      };
    },
    setField(id, key, value) {
      return enqueue(async () => {
        const item = await editable(id);
        const binding = MAIN_FIELDS.find(({ field }) => field === (key === 'year' ? 'date' : key));
        const field = binding && fieldBinding(zotero, item, binding);
        if (!field) throw new Error('Field is unavailable for this item type');
        if (key === 'year') {
          const date = item.getField(field);
          const year = item.getField('year');
          value = value.trim();
          if (value && (!/^\d{4}$/u.test(value) || value === '0000'))
            throw new Error('Invalid year');
          if (date && date.trim() !== year) {
            const match = yearMatch(date, year);
            if (!match || !value) throw new Error('Edit the full date to change this year');
            const start = match.index!;
            value = date.slice(0, start) + value + date.slice(start + 4);
          }
        }
        if (item.getField(field) === value) return;
        if (item.setField(field, value)) await item.saveTx();
      });
    },
    changeType(id, type, language, confirm) {
      return enqueue(async () => {
        const native = await nativeLabels(language);
        const item = await editable(id);
        const target = itemTypes().find((candidate) => candidate.id === type);
        if (!target) throw new Error('Invalid item type');
        const before = item.itemTypeID;
        if (before === type) return true;
        await zotero.Items.loadDataTypes([item], ['creators']);
        if (item.itemTypeID !== before) throw new Error('Item changed before conversion');
        assertWritable(item);
        if (item.getCreators().length && !zotero.CreatorTypes.getTypesForItemType(type).length) {
          throw new Error('The target type cannot preserve creators');
        }
        const atRisk = () => {
          const fields = new Set(item.getFieldsNotInType(type, true) || []);
          const oldName = zotero.ItemTypes.getName(item.itemTypeID);
          const shortTitle = zotero.ItemFields.getID('shortTitle');
          if (
            oldName === 'book' &&
            target.name === 'bookSection' &&
            shortTitle &&
            item.getField(shortTitle)
          )
            fields.add(shortTitle);
          if (
            oldName === 'bookSection' &&
            target.name === 'book' &&
            item.getField('bookTitle') &&
            !item.getField('title')
          ) {
            const bookTitle = zotero.ItemFields.getID('bookTitle');
            if (bookTitle) fields.delete(bookTitle);
            if (shortTitle && item.getField(shortTitle)) fields.add(shortTitle);
          }
          return [...fields];
        };
        const risk = atRisk();
        if (
          risk.length &&
          !confirm(
            risk.map(
              (field) =>
                native?.fields[zotero.ItemFields.getName(field)] ??
                zotero.ItemFields.getLocalizedString(field),
            ),
          )
        )
          return false;
        assertWritable(item);
        if (item.itemTypeID !== before || atRisk().some((field) => !risk.includes(field)))
          throw new Error('Item changed before conversion');
        item.setType(type);
        await item.saveTx();
        return true;
      });
    },
    setCreators(id, expected, value) {
      return enqueue(async () => {
        const item = await editable(id);
        await zotero.Items.loadDataTypes([item], ['creators']);
        const before = item.getCreators() as readonly InspectorCreator[];
        if (
          before.length !== expected.length ||
          before.some((entry, index) => !sameCreator(entry, expected[index]!))
        ) {
          throw new Error('Creators changed before editing');
        }
        const roles = zotero.CreatorTypes.getTypesForItemType(item.itemTypeID);
        const creators = value.map((entry) => ({
          firstName: entry.fieldMode === 1 ? '' : entry.firstName.trim().normalize(),
          lastName: entry.lastName.trim().normalize(),
          fieldMode: entry.fieldMode,
          creatorTypeID: entry.creatorTypeID,
        }));
        if (
          creators.some(
            (entry) =>
              (entry.fieldMode !== 0 && entry.fieldMode !== 1) ||
              !roles.some(({ id }) => id === entry.creatorTypeID) ||
              (!entry.firstName && !entry.lastName),
          )
        ) {
          throw new Error('Invalid creator');
        }
        assertWritable(item);
        if (
          before.length === creators.length &&
          before.every((entry, index) => sameCreator(entry, creators[index]!))
        )
          return;
        for (let index = before.length - 1; index >= creators.length; index--)
          item.removeCreator(index);
        creators.forEach((entry, index) => item.setCreator(index, entry, { strict: true }));
        await item.saveTx();
      });
    },
    async newNote(id) {
      const noteID = await enqueue(async () => {
        const parent = await editable(id);
        const note = new zotero.Item('note');
        note.libraryID = parent.libraryID;
        note.parentID = parent.id;
        note.setNote('');
        return note.saveTx({ notifierData: { autoSyncDelay: zotero.Notes.AUTO_SYNC_DELAY } });
      });
      return openNote(noteID);
    },
    async openNote(id, noteID) {
      const parent = await requireItem(id, true);
      if (context.relatedNotes?.(id)?.has(noteID)) {
        const note = await zotero.Items.getAsync(noteID);
        if (note) {
          await zotero.Items.loadDataTypes([note], ['relations']);
          if (linkedNote(note, parent)) return openNote(noteID);
        }
        throw new Error('Related note is no longer available');
      }
      return openNote((await child(parent, noteID, 'note')).id);
    },
    trashNote: (id, noteID) => trashChild(id, noteID, 'note'),
    async addAttachment(id) {
      await editable(id, true);
      const { FilePicker } = owner.ChromeUtils.importESModule(
        'chrome://zotero/content/modules/filePicker.mjs',
      );
      const picker = new FilePicker();
      picker.init(owner, zotero.getString('pane.item.attachments.select'), picker.modeOpenMultiple);
      picker.appendFilters(picker.filterAll);
      const result = { changed: 0, skipped: 0, readOnly: 0 };
      if ((await picker.show()) !== picker.returnOK) return result;
      const files = picker.files;
      return enqueue(async () => {
        for (const file of files) {
          try {
            const parent = (await requireItem(id, true)) as Item;
            if (!canWriteFiles(parent)) {
              result.readOnly++;
              result.skipped++;
              continue;
            }
            let fileBaseName: string | undefined;
            if (
              files.length === 1 &&
              zotero.Attachments.shouldAutoRenameFile(false, parent.libraryID)
            ) {
              await zotero.Items.loadDataTypes([parent], ['childItems', 'creators']);
              if (!parent.numNonHTMLFileAttachments()) {
                fileBaseName =
                  (await zotero.Attachments.getRenamedFileBaseNameIfAllowedType(parent, file)) ||
                  undefined;
              }
            }
            if (!canWriteFiles(parent)) {
              result.readOnly++;
              result.skipped++;
              continue;
            }
            await zotero.Attachments.importFromFile({ file, parentItemID: id, fileBaseName });
            result.changed++;
          } catch {
            result.skipped++;
          }
        }
        return result;
      });
    },
    async openAttachment(id, attachmentID) {
      const parent = await requireItem(id, true);
      const item = await child(parent, attachmentID, 'attachment');
      return pane.viewAttachment(
        item.id,
        undefined,
        !canWriteFiles(parent) || !canWriteFiles(item),
      );
    },
    async showFile(id, attachmentID) {
      const parent = await requireItem(id, true);
      if (attachmentID === undefined) {
        await zotero.Items.loadDataTypes([parent], ['childItems']);
        const best = await parent.getBestAttachment();
        if (!best) return;
        attachmentID = best.id;
      }
      const item = await child(parent, attachmentID, 'attachment');
      if (!item.isFileAttachment()) return;
      return pane.showAttachmentInFilesystem(
        item.id,
        !canWriteFiles(parent) || !canWriteFiles(item),
      );
    },
    renameFile(id, attachmentID) {
      return enqueue(async () => {
        const parent = await editable(id, true);
        const item = await child(parent, attachmentID, 'attachment');
        if (!item.isFileAttachment()) throw new Error('Attachment has no local file');
        assertWritable(item, true);
        const [, path] = await Promise.all([
          zotero.Items.loadDataTypes([parent, item], ['itemData', 'creators']),
          item.getFilePathAsync(),
        ]);
        if (!path || !belongs(item, parent, 'attachment'))
          throw new Error('Attachment file is unavailable');
        const base = zotero.Attachments.getFileBaseNameFromItem(parent, {
          attachmentTitle: item.getField('title'),
        });
        const extension = zotero.Attachments.getCorrectFileExtension(item);
        assertWritable(parent, true);
        assertWritable(item, true);
        if (
          (await item.renameAttachmentFile(extension ? `${base}.${extension}` : base, {
            unique: true,
            updateTitle: true,
          })) !== true
        ) {
          throw new Error('Attachment file could not be renamed');
        }
      });
    },
    trashAttachment: (id, attachmentID) => trashChild(id, attachmentID, 'attachment'),
    openLink(url) {
      const safe = webURL(url);
      if (safe) zotero.launchURL(safe.href);
    },
  };
}
