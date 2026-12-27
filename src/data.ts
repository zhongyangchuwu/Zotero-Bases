import { changeSchema, createConfig, SCHEMA_PREF, TAG_COLORS_PREF, VIEWS_PREF } from './config';
import type { Prefs } from './config';
import { NATIVE_COLUMN_DEFINITIONS } from './contracts';
import type {
  AttachmentKind,
  CollectionChange,
  Catalog,
  NativeColumn,
  Property,
  PropertyValue,
  WorkspaceHost,
} from './contracts';
import { isReservedPropertyKey, readProperty, validateProperty, writeProperty } from './extra';
import { createGlobalPreferenceStore, resolveLanguage } from './global-preferences';
import { createInspectorHost } from './inspector-native';
import { createLifecycleHost } from './lifecycle-native';
import { createNeoBridge, openWorkspacePDF } from './neo';
import { STAR_TAG } from './reading-metrics';
import {
  filesWritable,
  LibraryIndex,
  libraryNavigation,
  libraryScopeID,
  libraryTopology,
  libraryWritable,
} from './library-index';
import type { AttachmentRead, LibraryRow, LibraryTopology, MainAttachment } from './library-index';
import { isBasesSyncCarrier } from './sync-marker';
import { createTriageStore } from './triage';

export type { Prefs } from './config';

export interface NativeLibrary {
  readonly libraryID: number;
  readonly libraryType: string;
  readonly libraryTypeID: number;
  readonly name: string;
  readonly editable: boolean;
  readonly filesEditable?: boolean;
  readonly archived: boolean;
}

interface NativeTag {
  readonly tag: string;
}

type ItemData = 'itemData' | 'creators' | 'tags' | 'childItems' | 'collections' | 'relations';

export interface NativeItem {
  readonly id: number;
  readonly key?: string;
  readonly relatedItems: readonly string[];
  readonly libraryID: number;
  readonly itemTypeID: number;
  readonly parentID: number | false | null;
  readonly isFeedItem: boolean;
  readonly deleted: boolean;
  readonly inPublications?: boolean;
  readonly dateAdded: string;
  readonly dateModified: string;
  readonly attachmentLastRead: number | null | undefined;
  isRegularItem(): boolean;
  isEditable(): boolean;
  isNote(): boolean;
  isAttachment(): boolean;
  isEmbeddedImageAttachment(): boolean;
  isPDFAttachment(): boolean;
  isEPUBAttachment(): boolean;
  isSnapshotAttachment(): boolean;
  isFileAttachment(): boolean;
  getField(field: string | number, unformatted?: boolean): string;
  setField(field: 'extra', value: string): void;
  getDisplayTitle(): string;
  getCreators(): readonly { firstName: string; lastName: string; fieldMode: number }[];
  getTags(): readonly NativeTag[];
  addTag(tag: string): void;
  removeTag(tag: string): void;
  getCollections(includeTrashed: boolean): readonly number[];
  setCollections(ids: readonly number[]): void;
  getNotes(includeTrashed: boolean): readonly number[];
  getAttachments(includeTrashed?: boolean): readonly number[];
  getAnnotations(includeTrashed: false, asIDs: true): readonly number[];
  getAttachmentLastPageIndex(): number | string | null;
  getItemLastRead(): number | null;
  getBestAttachment(): Promise<NativeItem | false>;
  saveTx(options?: { readonly skipDateModifiedUpdate: boolean }): Promise<unknown>;
}

export interface NativeCollection {
  readonly id: number;
  readonly libraryID: number;
  readonly key: string;
  readonly parentID: number | false | null;
  readonly deleted: boolean;
  readonly name: string;
}

export interface ZoteroData {
  readonly Libraries: {
    readonly userLibraryID: number;
    getAll(): readonly NativeLibrary[];
    get(id: number): NativeLibrary | false;
  };
  readonly Groups: { getLibraryIDFromGroupID(id: number): number | false };
  readonly DB: {
    readonly MAX_BOUND_PARAMETERS: number;
    queryAsync(
      sql: string,
      params: readonly number[],
    ): Promise<readonly { itemID: number; totalPages: number | null }[]>;
  };
  readonly Items: {
    getAll(libraryID: number, onlyTopLevel: true, includeDeleted: false): Promise<NativeItem[]>;
    getAsync(id: number): Promise<NativeItem | false | undefined>;
    getDeleted(libraryID: number): Promise<NativeItem[]>;
    getIDFromLibraryAndKey(libraryID: number, key: string): number | false;
    getAsync(ids: readonly number[]): Promise<NativeItem[]>;
    loadDataTypes(items: readonly NativeItem[], types: readonly ItemData[]): Promise<void>;
  };
  readonly Collections: {
    getByLibrary(id: number, recursive: true, includeTrashed: false): readonly NativeCollection[];
    getByLibraryAndKeyAsync(id: number, key: string): Promise<NativeCollection | false>;
  };
  readonly Tags: {
    getAll(libraryID: number): readonly NativeTag[] | Promise<readonly NativeTag[]>;
    getColors(libraryID: number): ReadonlyMap<string, { color: string; position: number }>;
  };
  readonly ItemFields: {
    getAll(): readonly { name: string }[];
    getID(field: string): number | false;
    getFieldIDFromTypeAndBase(itemTypeID: number, field: number): number | false;
    isValidForType(field: number, itemTypeID: number): boolean;
  };
  readonly ItemTypes: { getLocalizedString(id: number): string; getName(id: number): string };
  readonly Utilities: {
    readonly Internal: {
      extractExtraFields(extra: string): {
        readonly itemType: string | null;
        readonly fields: ReadonlyMap<string, string>;
        readonly creators: readonly unknown[];
      };
    };
  };
  readonly Notifier: {
    registerObserver(
      observer: { notify(action: string, type: string, ids: readonly (string | number)[]): void },
      types: string[],
      name: string,
      priority?: number,
    ): string;
    unregisterObserver(id: string): void;
  };
}

export interface LibraryOwner {
  readonly ZoteroPane: {
    getSelectedCollections(): readonly NativeCollection[];
    getCollectionTreeRows?(): readonly { isTrash(): boolean; isUnfiled(): boolean }[];
    getSelectedLibraryIDs(): readonly number[];
    selectItem(id: number): Promise<unknown>;
    viewAttachment(id: number): Promise<unknown>;
  };
}

export interface NativeContext {
  readonly zotero: ZoteroData;
  readonly owner: LibraryOwner;
  readonly noteOpened?: (instance: unknown) => void;
  relatedNotes?(sourceID: number): ReadonlySet<number> | undefined;
  enqueue<T>(operation: () => Promise<T> | T): Promise<T>;
  requireItem(id: number, includeDeleted?: boolean): Promise<NativeItem>;
  writable(item: NativeItem): boolean;
}

interface MutableCollection extends NativeCollection {
  name: string;
  deleted: boolean;
  isEditable(): boolean;
  saveTx(options?: { deleteItems: boolean }): Promise<unknown>;
}

type CollectionConstructor = new (options: {
  name: string;
  libraryID: number;
  parentID?: number;
}) => MutableCollection;

interface Invalidation {
  readonly items: Set<number>;
  readonly tagColors: Set<number>;
  topology: boolean;
  tags: boolean;
  full: boolean;
}

function invalidation(): Invalidation {
  return { items: new Set(), tagColors: new Set(), topology: false, tags: false, full: false };
}

function itemID(value: string | number): number | undefined {
  const id = Number(value);
  if (Number.isSafeInteger(id) && id > 0) return id;
  return undefined;
}

type CatalogCache = {
  readonly index: LibraryIndex;
  readonly colors: Map<number, ReadonlyMap<string, string>>;
  readonly available: ReadonlyMap<number, NativeLibrary>;
  tags: ReadonlySet<string>;
};

const NO_IDS: ReadonlySet<number> = new Set();

// Catalog snapshots and mutations share Zotero's mutable item cache across workspaces.
const pendingOperations = new WeakMap<ZoteroData, Promise<unknown>>();
const batchNotifications = new WeakMap<ZoteroData, Set<() => void>>();

function accessible(library: NativeLibrary | false): library is NativeLibrary {
  return !!library && (library.libraryType === 'user' || library.libraryType === 'group');
}

function ordinaryShape(item: NativeItem, includeDeleted = false): boolean {
  return (includeDeleted || !item.deleted) && !item.isFeedItem && item.isRegularItem();
}

function rowShape(item: NativeItem): boolean {
  return (
    !item.isFeedItem &&
    (!item.parentID || item.deleted) &&
    (item.isRegularItem() ||
      item.isNote() ||
      (item.isAttachment() && !item.isEmbeddedImageAttachment()))
  );
}

function ordinary(item: NativeItem): boolean {
  return ordinaryShape(item) && !isBasesSyncCarrier(item.getField('extra'));
}

type BibliographicBinding = {
  readonly key: Exclude<NativeColumn, 'collections' | 'tags' | 'pdf'>;
  readonly id: number | false;
  readonly unformatted: boolean;
};

type ItemTypeBinding = {
  readonly type: string;
  readonly itemType: string;
  readonly bibliography: readonly BibliographicBinding[];
  readonly publication: number | false;
  readonly abstract: number | false;
};

const ROW_DATA = [
  'itemData',
  'creators',
  'tags',
  'childItems',
  'collections',
] as const satisfies readonly ItemData[];
function attachmentKind(item: NativeItem): AttachmentKind | undefined {
  if (!item.isFileAttachment()) return undefined;
  if (item.isPDFAttachment()) return 'pdf';
  if (item.isEPUBAttachment()) return 'epub';
  if (item.isSnapshotAttachment()) return 'snapshot';
  return 'file';
}

function mainAttachment(files: readonly MainAttachment[], parentURL: string): MainAttachment {
  if (files.length === 1) return files[0]!;
  let best: MainAttachment | undefined;
  let bestRank = -Infinity;
  for (const file of files) {
    const url = file.item.getField('url');
    // Match Zotero's SQL comparison: a missing URL (NULL) sorts after a nonmatch.
    const rank = url ? Number(url === parentURL) : -1;
    if (
      !best ||
      rank > bestRank ||
      (rank === bestRank &&
        (file.item.dateAdded < best.item.dateAdded ||
          (file.item.dateAdded === best.item.dateAdded && file.item.id < best.item.id)))
    ) {
      best = file;
      bestRank = rank;
    }
  }
  return best!;
}

function copyTagColors(tags: ZoteroData['Tags'], libraryID: number): ReadonlyMap<string, string> {
  const colors = new Map<string, string>();
  for (const [name, entry] of tags.getColors(libraryID)) {
    const color = entry?.color;
    if (typeof name !== 'string' || typeof color !== 'string') continue;
    if (!/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/iu.test(color)) continue;
    const tag = name.trim().normalize('NFC');
    if (tag) colors.set(tag, color);
  }
  return colors;
}

function fieldForType(
  fields: ZoteroData['ItemFields'],
  itemTypeID: number,
  field: string,
  baseMapped?: boolean,
): number | false {
  const id = fields.getID(field);
  if (!id) return false;
  const mapped = (baseMapped && fields.getFieldIDFromTypeAndBase(itemTypeID, id)) || id;
  return fields.isValidForType(mapped, itemTypeID) ? mapped : false;
}

function bindFields(zotero: ZoteroData, itemTypeID: number): ItemTypeBinding {
  const fields = zotero.ItemFields;
  const bibliography: BibliographicBinding[] = [];
  for (const { key, field, baseMapped, valueType } of NATIVE_COLUMN_DEFINITIONS) {
    if (!field || key === 'collections' || key === 'tags' || key === 'pdf') continue;
    bibliography.push({
      key,
      id: fieldForType(fields, itemTypeID, field, baseMapped),
      // Keep Zotero's date prefix and literal text for querying and display.
      unformatted: valueType === 'date',
    });
  }
  return {
    type: zotero.ItemTypes.getLocalizedString(itemTypeID),
    itemType: zotero.ItemTypes.getName(itemTypeID),
    bibliography,
    publication: fieldForType(fields, itemTypeID, 'publicationTitle', true),
    abstract: fieldForType(fields, itemTypeID, 'abstractNote'),
  };
}

function readLastRead(item: NativeItem): string {
  const seconds = item.isAttachment() ? item.attachmentLastRead : item.getItemLastRead();
  if (seconds == null) return '';
  const date = new Date(seconds * 1_000);
  return Number.isFinite(date.getTime()) ? date.toISOString() : '';
}

function pdfPageIndex(item: NativeItem): number | null {
  const index = item.getAttachmentLastPageIndex();
  return typeof index === 'number' &&
    index >= 0 &&
    index < Number.MAX_SAFE_INTEGER &&
    Number.isInteger(index)
    ? index
    : null;
}

async function readPDFPageTotals(
  db: ZoteroData['DB'],
  pdfIDs: Iterable<number>,
): Promise<ReadonlyMap<number, number>> {
  // Fulltext.getPages() queries one attachment at a time. Read the same stats
  // in bounded batches; indexing may not have supplied a total yet.
  const totals = new Map<number, number>();
  const batch: number[] = [];
  async function readBatch() {
    const params = Array.from({ length: batch.length }, () => '?').join(',');
    for (const { itemID, totalPages } of await db.queryAsync(
      `SELECT itemID, totalPages FROM fulltextItems WHERE itemID IN (${params})`,
      batch,
    )) {
      if (totalPages && totalPages > 0 && Number.isSafeInteger(totalPages))
        totals.set(itemID, totalPages);
    }
    batch.length = 0;
  }
  for (const id of pdfIDs) {
    batch.push(id);
    if (batch.length === db.MAX_BOUND_PARAMETERS) await readBatch();
  }
  if (batch.length) await readBatch();
  return totals;
}

export function createPropertyValidation(zotero: {
  readonly ItemFields: Pick<ZoteroData['ItemFields'], 'getAll'>;
  readonly Utilities: ZoteroData['Utilities'];
}): {
  validate(property: Property): Property;
  suggestPropertyKey(key: string, existing: readonly Property[]): string | undefined;
} {
  let reserved: ReadonlySet<string> | undefined;
  const checkedKeys = new Set<string>();
  const nativeReserved = (key: string): boolean => {
    if (checkedKeys.has(key)) return false;
    const { itemType, fields, creators } = zotero.Utilities.Internal.extractExtraFields(
      `${key}: book`,
    );
    if (itemType || fields.size || creators.length) return true;
    checkedKeys.add(key);
    return false;
  };
  const validate = (property: Property): Property => {
    reserved ??= new Set(zotero.ItemFields.getAll().map(({ name }) => name));
    const normalized = validateProperty(property, reserved);
    if (nativeReserved(normalized.key)) throw new Error('Reserved Zotero Extra key');
    return normalized;
  };
  return {
    validate,
    suggestPropertyKey(raw, existing) {
      const key = raw.trim().normalize('NFC');
      if (!key || /[:\r\n\u0085\u2028\u2029]/u.test(raw)) return undefined;
      const identity = (value: string) => value.trim().normalize('NFC').toLowerCase();
      const used = new Set(existing.map((property) => identity(property.key)));
      if (used.has(identity(key))) return undefined;
      reserved ??= new Set(zotero.ItemFields.getAll().map(({ name }) => name));
      if (!isReservedPropertyKey(key, reserved) && !nativeReserved(key)) return undefined;
      const base = identity(key) === 'status' ? 'Reading Status' : `Reference ${key}`;
      for (let suffix = 1; suffix <= 1000; suffix++) {
        const candidate = suffix === 1 ? base : `${base} ${suffix}`;
        if (
          used.has(identity(candidate)) ||
          isReservedPropertyKey(candidate, reserved) ||
          nativeReserved(candidate)
        )
          continue;
        return validate({ key: candidate, type: 'text' }).key;
      }
      return undefined;
    },
  };
}

function checkOptions(
  property: Property,
  value: PropertyValue,
  existing: readonly unknown[] = [],
): void {
  if (property.type !== 'single-select' && property.type !== 'multi-select') return;
  for (const option of Array.isArray(value) ? value : [value]) {
    if (typeof option !== 'string') continue;
    const normalized = option.trim().normalize('NFC');
    if (normalized && !property.options?.includes(normalized) && !existing.includes(normalized)) {
      throw new Error('Option is no longer available');
    }
  }
}

function tagName(tag: string, add: boolean): string {
  const name = add ? tag.trim().normalize('NFC') : tag;
  if (!name) throw new Error('Tag cannot be empty');
  return name;
}

function applyTag(item: NativeItem, name: string, add: boolean): boolean {
  if (item.getTags().some(({ tag }) => tag === name) === add) return false;
  if (add) item.addTag(name);
  else item.removeTag(name);
  return true;
}

export function createWorkspaceHost(
  zotero: ZoteroData,
  prefs: Prefs,
  owner: LibraryOwner,
  hostLocale = 'en',
  noteOpened?: (instance: unknown) => void,
): WorkspaceHost {
  const pane = owner.ZoteroPane;
  async function openAttachment(attachment: NativeItem) {
    if (
      attachment.isPDFAttachment() &&
      !prefs.get('extensions.zotero.fileHandler.pdf', true) &&
      !prefs.get('extensions.zotero.openReaderInNewWindow', true) &&
      (await openWorkspacePDF(zotero, owner as Window & LibraryOwner, attachment))
    )
      return;
    await pane.viewAttachment(attachment.id);
  }
  const libraries = () => zotero.Libraries.getAll().filter(accessible);
  const initialScope = () => {
    const selectedLibraries = pane.getSelectedLibraryIDs();
    if (selectedLibraries.length > 1) return 'all';
    const id = selectedLibraries[0];
    if (id === undefined) return 'user';
    const library = zotero.Libraries.get(id);
    if (!accessible(library)) return 'user';
    const selected = pane.getSelectedCollections();
    const collection = selected.length === 1 ? selected[0] : undefined;
    const root = libraryScopeID(library);
    const rows = pane.getCollectionTreeRows?.();
    const selectedRow = rows?.length === 1 ? rows[0] : undefined;
    if (selectedRow?.isTrash()) return `${root}/@trash`;
    if (selectedRow?.isUnfiled()) return `${root}/@unfiled`;
    return collection && !collection.deleted && collection.libraryID === id
      ? `${root}/${collection.key}`
      : root;
  };

  const { validate, suggestPropertyKey } = createPropertyValidation(zotero);
  const globals = createGlobalPreferenceStore(prefs);
  const { language, defaultDensity: density } = globals.read();
  const config = createConfig(prefs, initialScope, validate, {
    language: resolveLanguage(language, hostLocale),
    density,
  });
  const chinese = () => resolveLanguage(globals.read().language, hostLocale) === 'zh-CN';
  let cached: CatalogCache | undefined;
  let pending = invalidation();
  let lastScope: string | undefined;
  let cacheEpoch = 0;
  let subscriptions = 0;

  const readTopology = (available: readonly NativeLibrary[]) =>
    libraryTopology(available, (id) => zotero.Collections.getByLibrary(id, true, false));

  function enqueue<T>(operation: () => Promise<T> | T): Promise<T> {
    const run = (pendingOperations.get(zotero) ?? Promise.resolve()).then(operation);
    pendingOperations.set(
      zotero,
      run.catch(() => undefined),
    );
    return run;
  }

  function writable(item: NativeItem): boolean {
    const library = zotero.Libraries.get(item.libraryID);
    return accessible(library) && libraryWritable(library) && item.isEditable();
  }

  async function requireItem(id: number, includeDeleted = false): Promise<NativeItem> {
    const item = await zotero.Items.getAsync(id);
    if (
      !item ||
      !ordinaryShape(item, includeDeleted) ||
      !accessible(zotero.Libraries.get(item.libraryID))
    ) {
      throw new Error('Item is no longer available');
    }
    await zotero.Items.loadDataTypes([item], ['itemData']);
    if (!ordinaryShape(item, includeDeleted) || isBasesSyncCarrier(item.getField('extra'))) {
      throw new Error('Item is no longer available');
    }
    return item;
  }

  async function requireRowItem(id: number, includeDeleted = false): Promise<NativeItem> {
    const item = await zotero.Items.getAsync(id);
    if (
      !item ||
      !rowShape(item) ||
      (!includeDeleted && item.deleted) ||
      !accessible(zotero.Libraries.get(item.libraryID))
    ) {
      throw new Error('Item is no longer available');
    }
    if (item.isRegularItem()) {
      await zotero.Items.loadDataTypes([item], ['itemData']);
      if (isBasesSyncCarrier(item.getField('extra')))
        throw new Error('Item is no longer available');
    }
    // Child documents only appear as independent rows when individually trashed.
    if (item.parentID) await requireItem(item.parentID);
    if (!rowShape(item) || (!includeDeleted && item.deleted))
      throw new Error('Item is no longer available');
    return item;
  }

  async function topLevel(available: Iterable<NativeLibrary>): Promise<NativeItem[]> {
    return (
      await Promise.all(
        Array.from(available, ({ libraryID }) => zotero.Items.getAll(libraryID, true, false)),
      )
    ).flat();
  }

  async function readTags(available: Iterable<NativeLibrary>): Promise<ReadonlySet<string>> {
    const all = await Promise.all(
      Array.from(available, ({ libraryID }) => zotero.Tags.getAll(libraryID)),
    );
    const tags = new Set<string>();
    for (const list of all) for (const { tag } of list) tags.add(tag);
    return tags;
  }

  const fieldsByType = new Map<number, ItemTypeBinding>();
  async function projectRows(
    candidates: readonly NativeItem[],
    cache: CatalogCache,
  ): Promise<LibraryRow[]> {
    const items = candidates.filter(
      (item) => rowShape(item) && cache.available.has(item.libraryID),
    );
    if (!items.length) return [];
    await zotero.Items.loadDataTypes(items, ROW_DATA);
    // Standalone notes can cite multiple papers. Load only their relation
    // metadata, never the bodies or the embedded images of an entire library.
    const notes = items.filter((item) => item.isNote() && !item.deleted && !item.parentID);
    if (notes.length) await zotero.Items.loadDataTypes(notes, ['relations']);
    const attachmentIDs: number[] = [];
    const activeAttachments = new Map<number, readonly number[]>();
    const pdfIDs: number[] = [];
    for (const item of items) {
      if (item.isPDFAttachment()) pdfIDs.push(item.id);
      if (!ordinaryShape(item, true) || isBasesSyncCarrier(item.getField('extra'))) continue;
      const ids = item.getAttachments(false);
      if (!ids.length) continue;
      activeAttachments.set(item.id, ids);
      for (const id of ids) attachmentIDs.push(id);
    }
    const filesByParent = new Map<number, MainAttachment[]>();
    const readsByParent = new Map<number, NativeItem[]>();
    const childPDFs: NativeItem[] = [];
    if (attachmentIDs.length) {
      // getItemLastRead() resolves attachment IDs synchronously from Zotero's cache.
      for (const attachment of await zotero.Items.getAsync(attachmentIDs)) {
        const parent = attachment.parentID;
        if (attachment.deleted || !parent) continue;
        let reads = readsByParent.get(parent);
        if (!reads) readsByParent.set(parent, (reads = []));
        reads.push(attachment);
        const kind = attachmentKind(attachment);
        if (!kind) continue;
        if (kind === 'pdf') {
          pdfIDs.push(attachment.id);
          childPDFs.push(attachment);
        }
        const files = filesByParent.get(parent);
        if (!files) {
          filesByParent.set(parent, [{ item: attachment, kind }]);
        } else if ((kind === 'pdf') === (files[0]!.kind === 'pdf')) {
          files.push({ item: attachment, kind });
        } else if (kind === 'pdf') {
          // Native getBestAttachments always ranks PDFs before all other files.
          files.length = 1;
          files[0] = { item: attachment, kind };
        }
      }
    }
    const urlCandidates: NativeItem[] = [];
    for (const files of filesByParent.values()) {
      if (files.length > 1) for (const { item } of files) urlCandidates.push(item);
    }
    if (urlCandidates.length) await zotero.Items.loadDataTypes(urlCandidates, ['itemData']);
    const [pageTotals] = await Promise.all([
      readPDFPageTotals(zotero.DB, pdfIDs),
      childPDFs.length ? zotero.Items.loadDataTypes(childPDFs, ['childItems']) : undefined,
    ]);

    const rows: LibraryRow[] = [];
    for (const item of items) {
      if (!rowShape(item)) continue;
      const regular = item.isRegularItem();
      const extra = regular ? item.getField('extra') : '';
      if (regular && isBasesSyncCarrier(extra)) continue;
      const library = cache.available.get(item.libraryID)!;
      let colors = cache.colors.get(item.libraryID);
      if (!colors) {
        colors = copyTagColors(zotero.Tags, item.libraryID);
        cache.colors.set(item.libraryID, colors);
      }
      let fields = fieldsByType.get(item.itemTypeID);
      if (!fields) {
        fields = bindFields(zotero, item.itemTypeID);
        fieldsByType.set(item.itemTypeID, fields);
      }
      const bibliography: Partial<Record<BibliographicBinding['key'], string>> = {};
      for (const { key, id, unformatted } of fields.bibliography) {
        bibliography[key] = id ? item.getField(id, unformatted) : '';
      }
      const files = filesByParent.get(item.id);
      const self = item.isAttachment() ? attachmentKind(item) : undefined;
      const selected = self
        ? { item, kind: self }
        : files
          ? mainAttachment(files, bibliography.url ?? '')
          : null;
      const canEdit = writable(item);
      const pdf = selected?.kind === 'pdf' ? selected.item : undefined;
      const reads: AttachmentRead[] = [];
      let annotationsCount = 0;
      let readingPage: number | undefined;
      for (const attachment of self ? [item] : (readsByParent.get(item.id) ?? [])) {
        const pageIndex = attachment === pdf ? pdfPageIndex(attachment) : undefined;
        if (pageIndex != null) readingPage = pageIndex + 1;
        const annotations =
          !attachment.deleted && attachment.isPDFAttachment()
            ? attachment.getAnnotations(false, true)
            : undefined;
        annotationsCount += annotations?.length ?? 0;
        reads.push({
          item: attachment,
          lastRead: attachment.attachmentLastRead,
          pageIndex,
          annotations,
        });
      }
      const readingPages = pdf ? pageTotals.get(pdf.id) : undefined;
      let readingProgress = '';
      if (pdf) {
        if (readingPage === undefined) readingProgress = '0';
        else if (readingPages !== undefined)
          readingProgress = String(Math.min(100, (readingPage / readingPages) * 100));
      }
      let noteSources: Set<number> | undefined;
      if (item.isNote() && !item.deleted && !item.parentID) {
        for (const key of item.relatedItems) {
          const id = zotero.Items.getIDFromLibraryAndKey(item.libraryID, key);
          if (id) (noteSources ??= new Set()).add(id);
        }
      }
      rows.push({
        row: {
          ...bibliography,
          id: item.id,
          itemKey: item.key,
          libraryID: item.libraryID,
          deleted: item.deleted,
          canRestore: item.deleted && canEdit,
          writable: !item.deleted && canEdit,
          filesWritable: !item.deleted && canEdit && filesWritable(library),
          title: regular ? (bibliography.title ?? '') : item.getDisplayTitle(),
          abstract: fields.abstract ? item.getField(fields.abstract) : '',
          inPublications: item.inPublications,
          creators: regular
            ? item
                .getCreators()
                .map(({ firstName, lastName, fieldMode }) =>
                  fieldMode === 1 || !firstName ? lastName : `${firstName} ${lastName}`.trim(),
                )
                .filter(Boolean)
                .join('; ')
            : '',
          year: bibliography.date?.match(/^(?!0000)\d{4}\b/u)?.[0] ?? '',
          source:
            (fields.publication ? item.getField(fields.publication) : '') ||
            bibliography.publisher ||
            '',
          type: fields.type,
          itemType: fields.itemType,
          tags: item.getTags().map(({ tag }) => tag),
          nativeTagColors: colors,
          pdf: !!pdf,
          pdfID: pdf?.id,
          ...(selected && { attachment: selected.kind }),
          added: item.dateAdded,
          dateModified: item.dateModified,
          lastRead: regular || self ? readLastRead(item) : '',
          readingProgress,
          readingPage,
          readingPages,
          annotationsCount: String(annotationsCount),
          notesCount: String(regular ? item.getNotes(false).length : 0),
          attachmentsCount: String(activeAttachments.get(item.id)?.length ?? 0),
          extra,
        },
        parentID: item.parentID,
        inPublications: item.inPublications,
        rawCollectionIDs: item.getCollections(true),
        children: regular ? [...item.getNotes(true), ...item.getAttachments(true)] : [],
        noteSources,
        reads,
        attachment: selected,
      });
    }
    return rows;
  }

  async function readCatalog(): Promise<CatalogCache> {
    const librariesNow = libraries();
    const available = new Map(librariesNow.map((library) => [library.libraryID, library]));
    const [active, trash, tags] = await Promise.all([
      topLevel(librariesNow),
      Promise.all(librariesNow.map(({ libraryID }) => zotero.Items.getDeleted(libraryID))),
      readTags(librariesNow),
    ]);
    const index = new LibraryIndex(readTopology(librariesNow));
    const cache: CatalogCache = { index, tags, available, colors: new Map() };
    const candidates = new Map(active.map((item) => [item.id, item]));
    for (const deleted of trash) for (const item of deleted) candidates.set(item.id, item);
    index.replace(NO_IDS, await projectRows(Array.from(candidates.values()), cache));
    return cache;
  }

  async function refreshCatalog(cache: CatalogCache, changes: Invalidation): Promise<void> {
    const ids = changes.items;
    if (changes.tagColors.size) {
      for (const id of changes.tagColors) cache.colors.delete(id);
      for (const { row } of cache.index.values()) {
        if (changes.tagColors.has(row.libraryID)) ids.add(row.id);
      }
    }
    const tags = changes.tags ? await readTags(cache.available.values()) : cache.tags;
    let topology: LibraryTopology | undefined;
    if (changes.topology) topology = readTopology(Array.from(cache.available.values()));
    if (ids.size) {
      const fetched: NativeItem[] = [];
      let batch = Array.from(ids);
      // An annotation invalidates its PDF and the bibliographic row above it.
      // Keep the old path too, including after a permanent delete or reparent.
      while (batch.length) {
        const items = await zotero.Items.getAsync(batch);
        const parents: number[] = [];
        const addParent = (id: NativeItem['parentID'] | undefined) => {
          if (!id || ids.has(id)) return;
          ids.add(id);
          parents.push(id);
        };
        for (const id of batch) addParent(cache.index.childParents.get(id));
        for (const item of items) {
          fetched.push(item);
          addParent(item.parentID);
        }
        batch = parents;
      }
      cache.index.replace(ids, await projectRows(fetched, cache), topology);
    } else if (topology) {
      cache.index.replace(NO_IDS, [], topology);
    }
    cache.tags = tags;
  }

  function load(scope: string, options?: { readonly incremental: boolean }): Promise<Catalog> {
    const epoch = cacheEpoch;
    return enqueue(async () => {
      const current = epoch === cacheEpoch;
      const changes = current ? pending : invalidation();
      if (current) pending = invalidation();
      let cache = current ? cached : undefined;
      const dirty =
        changes.items.size || changes.tags || changes.tagColors.size || changes.topology;
      try {
        if (
          !cache ||
          changes.full ||
          (!dirty && !options?.incremental && (!subscriptions || scope === lastScope))
        ) {
          // An explicit refresh can rediscover data even when no native event was received.
          cache = await readCatalog();
        } else if (dirty) {
          await refreshCatalog(cache, changes);
        }
      } catch (error) {
        if (epoch === cacheEpoch) pending.full = true;
        throw error;
      }
      if (epoch === cacheEpoch) {
        cached = cache;
        lastScope = scope;
      }
      return cache.index.catalog(scope, cache.tags, chinese());
    });
  }

  function locateScope(scope: string) {
    const [root, key, extra] = scope.split('/');
    const library = libraries().find((candidate) => libraryScopeID(candidate) === root);
    if (!library || extra !== undefined || key === '' || key?.startsWith('@')) {
      throw new Error('Collection is no longer available');
    }
    return { library, root: libraryScopeID(library), key };
  }

  async function nativeCollection(libraryID: number, key: string): Promise<MutableCollection> {
    const collection = await zotero.Collections.getByLibraryAndKeyAsync(libraryID, key);
    if (
      !collection ||
      collection.deleted ||
      collection.libraryID !== libraryID ||
      collection.key !== key
    ) {
      throw new Error('Collection is no longer available');
    }
    return collection as MutableCollection;
  }

  function manageCollection(change: CollectionChange): Promise<string> {
    return enqueue(async () => {
      const { library, root, key } = locateScope(
        change.kind === 'create' ? change.parent : change.scope,
      );
      const target = key ? await nativeCollection(library.libraryID, key) : undefined;
      if (target?.deleted) throw new Error('Collection is no longer available');
      const current = zotero.Libraries.get(library.libraryID);
      if (!accessible(current) || !libraryWritable(current) || (target && !target.isEditable())) {
        throw new Error('Collection is read-only');
      }
      if (change.kind === 'delete') {
        if (!target) throw new Error('Collection is no longer available');
        const parent = target.parentID;
        target.deleted = true;
        await target.saveTx({ deleteItems: false });
        if (parent) {
          const live = zotero.Collections.getByLibrary(library.libraryID, true, false).find(
            ({ id }) => id === parent,
          );
          if (live) return `${root}/${live.key}`;
        }
        return root;
      }
      const name = change.name.trim();
      if (!name) throw new Error('Collection name cannot be empty');
      if (change.kind === 'create') {
        const { Collection } = zotero as ZoteroData & { Collection: CollectionConstructor };
        const collection = new Collection({
          name,
          libraryID: library.libraryID,
          parentID: target?.id,
        });
        await collection.saveTx();
        return `${root}/${collection.key}`;
      }
      if (!target) throw new Error('Collection is no longer available');
      if (target.name !== name) {
        target.name = name;
        await target.saveTx();
      }
      return `${root}/${target.key}`;
    });
  }

  function invalidate(action: string, type: string, ids: readonly (number | string)[]): boolean {
    switch (type) {
      case 'item':
      case 'item-tag':
      case 'collection-item':
      case 'file': {
        if (
          action === 'redraw' ||
          (type === 'file' && !['open', 'close', 'pageChange'].includes(action))
        )
          return false;
        let affected = false;
        for (const raw of ids) {
          const pair = typeof raw === 'string' && /^(\d+)-(\d+)$/u.exec(raw);
          const id = itemID(
            type === 'item-tag'
              ? pair
                ? pair[1]!
                : ''
              : type === 'collection-item'
                ? pair
                  ? pair[2]!
                  : ''
                : raw,
          );
          if (id === undefined) continue;
          if (type === 'file' && cached) {
            const read = cached.index.reads.get(id);
            if (
              !read ||
              (read.lastRead === read.item.attachmentLastRead &&
                (read.pageIndex === undefined ||
                  (read.item.isPDFAttachment() && read.pageIndex === pdfPageIndex(read.item))))
            )
              continue;
          }
          pending.items.add(id);
          affected = true;
        }
        if (
          affected &&
          (type === 'item-tag' || (type === 'item' && ['add', 'delete'].includes(action)))
        )
          pending.tags = true;
        return affected;
      }
      case 'tag':
        pending.tags = true;
        return true;
      case 'collection':
        pending.topology = true;
        return true;
      case 'group':
        // Group membership and native permissions can change which libraries are available.
        pending.full = true;
        return true;
      case 'setting': {
        let affected = false;
        for (const raw of ids) {
          if (typeof raw !== 'string') continue;
          const color = /^(\d+)\/tagColors$/u.exec(raw);
          if (color) {
            pending.tagColors.add(Number(color[1]));
            affected = true;
            continue;
          }
          const readKey = /^(\d+)\/(lastRead|lastPageIndex)_(?:u|g(\d+))_(.+)$/u.exec(raw);
          if (!readKey || Number(readKey[1]) !== zotero.Libraries.userLibraryID) continue;
          const [, , setting, groupID, key] = readKey;
          if (!groupID && setting === 'lastRead') continue;
          const libraryID = groupID
            ? zotero.Groups.getLibraryIDFromGroupID(Number(groupID))
            : zotero.Libraries.userLibraryID;
          const id = libraryID && zotero.Items.getIDFromLibraryAndKey(libraryID, key!);
          if (!id) continue;
          pending.items.add(id);
          affected = true;
        }
        return affected;
      }
      default:
        return false;
    }
  }

  return {
    inspector: createInspectorHost({
      zotero,
      owner,
      enqueue,
      requireItem,
      writable,
      noteOpened,
      relatedNotes: (id) => cached?.index.relatedNotes.get(id),
    }),
    neo: createNeoBridge(zotero, owner as Window & LibraryOwner),
    lifecycle: createLifecycleHost({ zotero, owner, enqueue, requireItem, writable }),
    triage: createTriageStore(prefs),
    manageCollection,
    settings: config.settings,
    initialScope,
    scopes() {
      return libraryNavigation(readTopology(libraries()), chinese(), () => 0).map(
        ({ id, label }) => ({ id, label }),
      );
    },
    load,
    suggestPropertyKey,
    async change(change) {
      if (change.kind === 'views') {
        // Views have their own preference; a long schema cleanup must not delay their save.
        config.writeViews(change);
        return { changed: 0, skipped: 0 };
      }
      if (change.kind === 'set-tag-color') {
        config.setTagColor(change);
        return { changed: 0, skipped: 0 };
      }
      return enqueue(async () => {
        const result = { changed: 0, skipped: 0 };
        const { properties, edit } = changeSchema(config.readProperties(), change, validate);
        // Don't commit a definition if the affected libraries could not even be read.
        const items = edit
          ? (await topLevel(libraries())).filter((item) => ordinaryShape(item))
          : [];
        let batchLoaded = true;
        if (items.length) {
          try {
            await zotero.Items.loadDataTypes(items, ['itemData']);
          } catch {
            batchLoaded = false;
          }
        }
        config.writeSchema(properties);
        if (!edit) return result;
        for (const item of items) {
          if (!ordinaryShape(item)) continue;
          try {
            if (!batchLoaded) {
              // Isolate failed loads so one inaccessible item cannot stop the rest.
              await zotero.Items.loadDataTypes([item], ['itemData']);
            }
            if (!ordinary(item)) continue;
            const extra = item.getField('extra');
            const updated = edit(extra);
            if (extra === updated) continue;
            if (!writable(item)) {
              result.skipped++;
              continue;
            }
            item.setField('extra', updated);
            await item.saveTx();
            result.changed++;
          } catch {
            // Native saveTx rolls back and restores the cached item after a failure.
            result.skipped++;
          }
        }
        return result;
      });
    },
    setProperty(id, key, value) {
      return enqueue(async () => {
        const property = config.readProperties().find((property) => property.key === key);
        if (!property) throw new Error('Property is no longer available');
        const item = await requireItem(id);
        if (!ordinary(item) || !writable(item)) throw new Error('Item is read-only');
        const before = item.getField('extra');
        const stored = readProperty(before, property);
        checkOptions(property, value, Array.isArray(stored) ? stored : [stored]);
        const after = writeProperty(before, property, value);
        if (before === after) return;
        item.setField('extra', after);
        await item.saveTx();
      });
    },
    changeTag(id, tag, add) {
      return enqueue(async () => {
        const name = tagName(tag, add);
        const item = await requireRowItem(id);
        await zotero.Items.loadDataTypes([item], ['tags']);
        if (item.deleted || item.parentID || !writable(item)) throw new Error('Item is read-only');
        if (!applyTag(item, name, add)) return;
        await item.saveTx();
      });
    },
    setStarTag(id, stars) {
      return enqueue(async () => {
        if (!Number.isInteger(stars) || stars < 0 || stars > 5) throw new Error('Invalid rating');
        const item = await requireRowItem(id);
        await zotero.Items.loadDataTypes([item], ['tags']);
        if (item.deleted || item.parentID || !writable(item)) throw new Error('Item is read-only');
        const next = '★'.repeat(stars);
        const tags = item.getTags().filter(({ tag }) => STAR_TAG.test(tag));
        if (tags.length === (stars ? 1 : 0) && (!stars || tags[0]?.tag === next)) return;
        for (const { tag } of tags) item.removeTag(tag);
        if (next) item.addTag(next);
        await item.saveTx();
      });
    },
    bulk(ids, change) {
      return enqueue(async () => {
        const result = { changed: 0, skipped: 0, readOnly: 0 };
        const property =
          change.kind === 'property'
            ? config.readProperties().find((candidate) => candidate.key === change.key)
            : undefined;
        if (change.kind === 'property') {
          if (!property) throw new Error('Property is no longer available');
          writeProperty('', property, change.value);
          checkOptions(property, change.value);
        }
        const name = change.kind === 'tag' ? tagName(change.tag, change.add) : undefined;
        const notifications = new Set<() => void>();
        batchNotifications.set(zotero, notifications);
        try {
          for (const id of new Set(ids)) {
            try {
              const item =
                change.kind === 'property' ? await requireItem(id) : await requireRowItem(id);
              let after: string | undefined;
              let memberships: number[] | undefined;
              let collectionEditable = true;
              if (change.kind === 'property') {
                const before = item.getField('extra');
                after = writeProperty(before, property!, change.value);
                if (before === after) continue;
              } else if (change.kind === 'tag') {
                await zotero.Items.loadDataTypes([item], ['tags']);
                if (item.getTags().some(({ tag }) => tag === name) === change.add) continue;
              } else {
                const destination = locateScope(change.scope);
                const source =
                  change.removeFrom === undefined ? undefined : locateScope(change.removeFrom);
                if (
                  !destination.key ||
                  destination.library.libraryID !== item.libraryID ||
                  (source &&
                    (!change.add || !source.key || source.library.libraryID !== item.libraryID))
                ) {
                  result.skipped++;
                  continue;
                }
                if (source?.key === destination.key) continue;
                await zotero.Items.loadDataTypes([item], ['collections']);
                const target = await nativeCollection(item.libraryID, destination.key);
                const previous = source?.key
                  ? await nativeCollection(item.libraryID, source.key)
                  : undefined;
                if (target.deleted || previous?.deleted) {
                  result.skipped++;
                  continue;
                }
                const before = item.getCollections(true);
                const hasTarget = before.includes(target.id);
                const removeID = change.add ? previous?.id : target.id;
                if (!(change.add && !hasTarget) && !(removeID && before.includes(removeID)))
                  continue;
                // Preserve hidden (trashed) memberships and save both sides of a move together.
                memberships = before.filter((collection) => collection !== removeID);
                if (change.add && !hasTarget) memberships.push(target.id);
                collectionEditable = target.isEditable() && (!previous || previous.isEditable());
              }
              if (
                item.deleted ||
                item.parentID ||
                !accessible(zotero.Libraries.get(item.libraryID))
              ) {
                result.skipped++;
                continue;
              }
              if (!writable(item) || !collectionEditable) {
                result.readOnly++;
                result.skipped++;
                continue;
              }
              if (after !== undefined) item.setField('extra', after);
              else if (memberships) item.setCollections(memberships);
              else if (change.kind === 'tag') applyTag(item, name!, change.add);
              await item.saveTx(memberships ? { skipDateModifiedUpdate: true } : undefined);
              result.changed++;
            } catch {
              result.skipped++;
            }
          }
        } finally {
          batchNotifications.delete(zotero);
          for (const notify of notifications) notify();
        }
        return result;
      });
    },
    async openItem(id, target) {
      const item = await requireRowItem(id, true);
      if (
        target &&
        !item.deleted &&
        item.isAttachment() &&
        (target === 'attachment' ? attachmentKind(item) : item.isPDFAttachment())
      ) {
        await openAttachment(item);
        return;
      }
      if (item.deleted || !item.isRegularItem()) {
        await pane.selectItem(id);
        return;
      }
      if (target === 'attachment') {
        const shown = cached?.index.get(id)?.attachment;
        let attachment = shown
          ? (await zotero.Items.getAsync(shown.item.id)) || undefined
          : undefined;
        if (shown === undefined) {
          await zotero.Items.loadDataTypes([item], ['childItems']);
          attachment = (await item.getBestAttachment()) || undefined;
        }
        if (!item.deleted && attachment && !attachment.deleted && attachment.parentID === id) {
          const kind = attachmentKind(attachment);
          // Do not substitute a different attachment if the displayed one changed or disappeared.
          if (kind && (!shown || kind === shown.kind)) {
            await openAttachment(attachment);
            return;
          }
        }
      } else if (target) {
        await zotero.Items.loadDataTypes([item], ['itemData', 'childItems']);
        const best = await item.getBestAttachment();
        const attachment =
          best && !best.deleted && best.isPDFAttachment()
            ? best
            : (await zotero.Items.getAsync(item.getAttachments(false))).find(
                (candidate) => !candidate.deleted && candidate.isPDFAttachment(),
              );
        if (!item.deleted && attachment && !attachment.deleted && attachment.parentID === id) {
          await openAttachment(attachment);
          return;
        }
      }
      await pane.selectItem(item.id);
    },
    subscribe(listener) {
      let active = true;
      const settings = () => {
        if (active) listener('settings');
      };
      const data = () => {
        if (active) listener('data');
      };
      const notifierID = zotero.Notifier.registerObserver(
        {
          notify(action, type, ids) {
            if (!active || !invalidate(action, type, ids)) return;
            const batch = batchNotifications.get(zotero);
            if (batch) batch.add(data);
            else data();
          },
        },
        ['item', 'tag', 'item-tag', 'collection', 'collection-item', 'group', 'file', 'setting'],
        'zotero-bases',
        // Run after Zotero's default-priority attachment-read and tag-color cache observers.
        101,
      );
      subscriptions++;
      const prefObservers: symbol[] = [];
      const detach = () => {
        if (!active) return;
        active = false;
        if (--subscriptions === 0) {
          cacheEpoch++;
          cached = undefined;
          pending = invalidation();
          lastScope = undefined;
        }
        zotero.Notifier.unregisterObserver(notifierID);
        for (const id of prefObservers) prefs.unregisterObserver(id);
      };
      try {
        prefObservers.push(prefs.registerObserver(SCHEMA_PREF, settings, true));
        prefObservers.push(prefs.registerObserver(VIEWS_PREF, settings, true));
        prefObservers.push(prefs.registerObserver(TAG_COLORS_PREF, settings, true));
      } catch (error) {
        detach();
        throw error;
      }
      return detach;
    },
  };
}
