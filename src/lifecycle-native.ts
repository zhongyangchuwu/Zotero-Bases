import type { BulkResult, LibraryScope, LifecycleHost } from './contracts';
import type { LibraryOwner, NativeContext, NativeItem, NativeLibrary, ZoteroData } from './data';
import { isBasesSyncCarrier } from './sync-marker';

type SaveOptions = { skipSelect: true };
type Destination = { libraryID: number; collections?: number[] };
type LocalFile = { readonly path: string };
type Identifier = { DOI?: string; ISBN?: string; arXiv?: string };
type TranslatedItem = { itemType?: string; extra?: string };
type QuickCopyFormat = {
  mode?: string;
  id?: string;
  locale?: string;
  contentType?: string;
  options?: Record<string, unknown>;
};

type LifecycleItem = NativeItem & {
  libraryID: number;
  deleted: boolean;
  isStoredFileAttachment(): boolean;
  isInTrash(): boolean;
  clone(): LifecycleItem;
  save(options?: SaveOptions): Promise<number | boolean>;
  erase(): Promise<void>;
};

type LifecycleZotero = ZoteroData & {
  Item: new (type: string) => LifecycleItem;
  ItemTypes: { getTypes(): readonly { name: string; custom: boolean }[] };
  Items: {
    trash(ids: readonly number[]): Promise<void>;
    loadDataTypes(
      items: readonly NativeItem[],
      types: readonly ('creators' | 'tags' | 'collections' | 'relations')[],
    ): Promise<void>;
  };
  DB: { executeTransaction<T>(operation: () => Promise<T>): Promise<T> };
  Utilities: {
    extractIdentifiers(text: string): Identifier[];
    Internal: { copyTextToClipboard(text: string): void };
  };
  Translate: {
    Search: new () => {
      setIdentifier(identifier: Identifier): void;
      getTranslators(): Promise<object[]>;
      setTranslator(translators: object[]): void;
      translate(options: { libraryID: false; saveAttachments: false }): Promise<TranslatedItem[]>;
    };
    ItemSaver: {
      new (
        options: Destination & {
          attachmentMode: number;
          forceTagType: number;
          saveOptions: SaveOptions;
        },
      ): {
        saveItems(
          items: TranslatedItem[],
          attachmentProgress: () => void,
          itemsDone: (json: TranslatedItem[], items: NativeItem[]) => void,
        ): Promise<NativeItem[]>;
      };
      ATTACHMENT_MODE_DOWNLOAD: number;
      ATTACHMENT_MODE_IGNORE: number;
    };
    Export: new () => {
      readonly string: string;
      setItems(items: NativeItem[]): void;
      setTranslator(id: string): void;
      setDisplayOptions(options: Record<string, unknown>): void;
      translate(): Promise<unknown>;
    };
  };
  File: { pathToFile(path: string): LocalFile };
  MIME: { getMIMETypeFromFile(file: LocalFile): Promise<string> };
  Attachments: {
    importFromFile(
      options: Destination & { file: LocalFile; contentType: string; saveOptions: SaveOptions },
    ): Promise<NativeItem>;
    addAvailableFiles?(items: NativeItem[]): Promise<void>;
  };
  RecognizeDocument: { autoRecognizeItems(items: NativeItem[]): Promise<void> };
  Styles: { init(): Promise<void> };
  QuickCopy: {
    lastActiveURL: string | null;
    getFormatFromURL(url: string | null): string;
    unserializeSetting(setting: string): QuickCopyFormat;
  };
  Prefs: { get(key: 'export.quickCopy.locale'): string };
  logError(error: unknown): void;
};

type LifecycleOwner = LibraryOwner & {
  Zotero_File_Interface: {
    copyItemsToClipboard(
      items: NativeItem[],
      style: string,
      locale: string,
      asHTML: boolean,
      asCitations: boolean,
    ): void;
  };
};

const NON_REGULAR_TYPES = { note: true, attachment: true, annotation: true } as const;
const SAVE_WITHOUT_SELECTING = { skipSelect: true } as const;
const PDF_CONTENT_TYPE = 'application/pdf';

class Unavailable extends Error {}
class ReadOnly extends Unavailable {}

function libraryScopeID(library: NativeLibrary): string {
  return library.libraryType === 'user' ? 'user' : `group:${library.libraryTypeID}`;
}

export function createLifecycleHost(context: NativeContext): LifecycleHost {
  const zotero = context.zotero as LifecycleZotero;
  const owner = context.owner as LifecycleOwner;
  const { enqueue, requireItem, writable } = context;

  function library(id: number): NativeLibrary {
    const current = zotero.Libraries.get(id);
    if (
      !current ||
      (current.libraryType !== 'group' &&
        (current.libraryType !== 'user' || id !== zotero.Libraries.userLibraryID))
    ) {
      throw new Unavailable('Library is no longer available');
    }
    return current;
  }

  function writableLibrary(id: number, files = false): NativeLibrary {
    const current = library(id);
    if (!current.editable || current.archived || (files && !current.filesEditable)) {
      throw new ReadOnly('Library is read-only');
    }
    return current;
  }

  async function destination(scope: LibraryScope, files = false): Promise<Destination> {
    if (scope.kind === 'all' && scope.id === 'all') {
      return { libraryID: writableLibrary(zotero.Libraries.userLibraryID, files).libraryID };
    }
    if (scope.libraryID === undefined) throw new Unavailable('Invalid destination');
    const libraryID = scope.libraryID;
    const root = libraryScopeID(library(libraryID));
    if (
      (scope.kind === 'library' && scope.id === root) ||
      (scope.kind === 'unfiled' && scope.id === `${root}/@unfiled`)
    ) {
      writableLibrary(libraryID, files);
      return { libraryID };
    }
    if (scope.kind !== 'collection' || !scope.id.startsWith(`${root}/`)) {
      throw new Unavailable('Invalid destination');
    }
    const key = scope.id.slice(root.length + 1);
    if (!key || key.includes('/') || key.startsWith('@'))
      throw new Unavailable('Invalid destination');
    const collection = await zotero.Collections.getByLibraryAndKeyAsync(libraryID, key);
    if (
      !collection ||
      collection.deleted ||
      collection.libraryID !== libraryID ||
      collection.key !== key ||
      collection.id !== scope.collectionID
    ) {
      throw new Unavailable('Collection is no longer available');
    }
    writableLibrary(libraryID, files);
    return { libraryID, collections: [collection.id] };
  }

  function trashLibrary(scope: LibraryScope): number {
    if (scope.kind !== 'trash' || scope.libraryID === undefined) {
      throw new Unavailable('Not a trash scope');
    }
    const current = library(scope.libraryID);
    if (scope.id !== `${libraryScopeID(current)}/@trash`)
      throw new Unavailable('Not a trash scope');
    return current.libraryID;
  }

  async function trashItem(id: number, libraryID?: number): Promise<LifecycleItem> {
    const item = (await zotero.Items.getAsync(id)) as LifecycleItem | false | undefined;
    if (
      !item ||
      item.isFeedItem ||
      (libraryID !== undefined && item.libraryID !== libraryID) ||
      !(
        item.isRegularItem() ||
        item.isNote() ||
        (item.isAttachment() && !item.isEmbeddedImageAttachment())
      )
    ) {
      throw new Unavailable('Item is no longer available');
    }
    library(item.libraryID);
    // The sync attachment is protected by its ancestor's Extra marker as well as the carrier itself.
    let ancestor = item;
    while (ancestor.parentID) {
      const parent = (await zotero.Items.getAsync(ancestor.parentID)) as
        | LifecycleItem
        | false
        | undefined;
      if (!parent || parent.isFeedItem || parent.libraryID !== item.libraryID) {
        throw new Unavailable('Parent item is no longer available');
      }
      ancestor = parent;
    }
    if (ancestor.isRegularItem()) {
      await zotero.Items.loadDataTypes([ancestor], ['itemData']);
      if (isBasesSyncCarrier(ancestor.getField('extra'))) throw new Unavailable('Protected item');
    }
    return item;
  }

  function requireWritableItem(item: LifecycleItem, files = item.isStoredFileAttachment()): void {
    writableLibrary(item.libraryID, files);
    if (!writable(item)) throw new ReadOnly('Item is read-only');
  }

  async function batch<T>(
    values: readonly T[],
    operation: (value: T) => Promise<boolean>,
  ): Promise<BulkResult> {
    const result = { changed: 0, skipped: 0, readOnly: 0 };
    for (const value of new Set(values)) {
      try {
        if (await operation(value)) result.changed++;
        else result.skipped++;
      } catch (error) {
        result.skipped++;
        if (error instanceof ReadOnly) result.readOnly++;
        else if (!(error instanceof Unavailable)) zotero.logError(error);
      }
    }
    return result;
  }

  async function copyableItems(ids: readonly number[]): Promise<NativeItem[]> {
    const items: NativeItem[] = [];
    for (const id of new Set(ids)) {
      try {
        items.push(await requireItem(id));
      } catch {
        // Selections can go stale; keep the eligible items in their display order.
      }
    }
    return items.filter((item) => !item.deleted);
  }

  async function eraseChildren(item: LifecycleItem): Promise<LifecycleItem[]> {
    if (!item.isRegularItem() && !item.isNote()) return [];
    await zotero.Items.loadDataTypes([item], ['childItems']);
    const ids: readonly number[] = item.isRegularItem()
      ? [...item.getNotes(true), ...item.getAttachments(true)]
      : item.getAttachments(true);
    if (!ids.length) return [];
    const children = (await zotero.Items.getAsync(ids)) as LifecycleItem[];
    for (const child of children) {
      requireWritableItem(child);
      if (child.isNote()) await eraseChildren(child);
    }
    return children;
  }

  const host: LifecycleHost = {
    create(scope, type) {
      return enqueue(() =>
        zotero.DB.executeTransaction(async () => {
          if (
            Object.hasOwn(NON_REGULAR_TYPES, type) ||
            !zotero.ItemTypes.getTypes().some((entry) => entry.name === type && !entry.custom)
          ) {
            throw new Unavailable('Unsupported item type');
          }
          const target = await destination(scope);
          const item = new zotero.Item(type);
          item.libraryID = target.libraryID;
          if (target.collections) item.setCollections(target.collections);
          await item.save(SAVE_WITHOUT_SELECTING);
          return item.id;
        }),
      );
    },
    async identify(scope, text) {
      await destination(scope);
      const ids: number[] = [];
      const seen = new Set<string>();
      for (const line of text.split(/\r?\n/u)) {
        for (const identifier of zotero.Utilities.extractIdentifiers(line)) {
          const key = identifier.DOI ?? identifier.ISBN ?? identifier.arXiv;
          if (!key || seen.has(key)) continue;
          seen.add(key);
          try {
            const search = new zotero.Translate.Search();
            search.setIdentifier(identifier);
            const translators = await search.getTranslators();
            if (!translators.length) continue;
            search.setTranslator(translators);
            // Search first, then revalidate the destination before asking Zotero to save.
            const translated = await search.translate({ libraryID: false, saveAttachments: false });
            const items = translated.filter(
              (item) =>
                !Object.hasOwn(NON_REGULAR_TYPES, item.itemType ?? '') &&
                !isBasesSyncCarrier(item.extra ?? ''),
            );
            if (!items.length) continue;
            await enqueue(async () => {
              const target = await destination(scope);
              const ItemSaver = zotero.Translate.ItemSaver;
              const saver = new ItemSaver({
                ...target,
                attachmentMode: library(target.libraryID).filesEditable
                  ? ItemSaver.ATTACHMENT_MODE_DOWNLOAD
                  : ItemSaver.ATTACHMENT_MODE_IGNORE,
                forceTagType: 1,
                saveOptions: SAVE_WITHOUT_SELECTING,
              });
              // Top-level items are already committed if a later attachment download fails.
              await saver.saveItems(
                items,
                () => {},
                (_json, saved) => {
                  for (const item of saved) ids.push(item.id);
                },
              );
            });
          } catch (error) {
            if (error instanceof Unavailable) {
              if (ids.length) return ids;
              throw error;
            }
            zotero.logError(error);
          }
        }
      }
      return ids;
    },
    importPDFs(scope, paths) {
      return enqueue(async () => {
        const documents: NativeItem[] = [];
        const result = await batch(paths, async (path) => {
          await destination(scope, true);
          const file = zotero.File.pathToFile(path);
          if ((await zotero.MIME.getMIMETypeFromFile(file)) !== PDF_CONTENT_TYPE) return false;
          const target = await destination(scope, true);
          documents.push(
            await zotero.Attachments.importFromFile({
              ...target,
              file,
              contentType: PDF_CONTENT_TYPE,
              saveOptions: SAVE_WITHOUT_SELECTING,
            }),
          );
          return true;
        });
        const recognizable = documents.filter(
          (item) =>
            !item.deleted &&
            !item.parentID &&
            writable(item) &&
            library(item.libraryID).filesEditable,
        );
        if (recognizable.length) {
          // Recognition is native background work and may be turned off in Zotero preferences.
          void zotero.RecognizeDocument.autoRecognizeItems(recognizable).catch((error) =>
            zotero.logError(error),
          );
        }
        return result;
      });
    },
    async copy(ids, kind) {
      const items = await copyableItems(ids);
      if (!items.length) throw new Unavailable('No references to copy');
      const { QuickCopy } = zotero;
      const format = QuickCopy.unserializeSetting(
        QuickCopy.getFormatFromURL(QuickCopy.lastActiveURL),
      );
      if (!format?.id) throw new Unavailable('Quick Copy format is unavailable');
      if (format.mode === 'bibliography') {
        // On a new profile the UI is usable before Zotero installs its bundled
        // CSL files. The synchronous clipboard API assumes the cache is ready.
        await zotero.Styles.init();
        owner.Zotero_File_Interface.copyItemsToClipboard(
          items,
          format.id,
          format.locale || zotero.Prefs.get('export.quickCopy.locale'),
          format.contentType === 'html',
          kind === 'citation',
        );
      } else if (format.mode === 'export' && kind === 'bibliography') {
        const translation = new zotero.Translate.Export();
        translation.setItems(items);
        translation.setTranslator(format.id);
        if (format.options) translation.setDisplayOptions(format.options);
        await translation.translate();
        zotero.Utilities.Internal.copyTextToClipboard(translation.string.replace(/\r\n/g, '\n'));
      } else {
        throw new Unavailable('Quick Copy format does not support this action');
      }
    },
    duplicate(ids) {
      return enqueue(() =>
        batch(ids, (id) =>
          zotero.DB.executeTransaction(async () => {
            const source = (await requireItem(id)) as LifecycleItem;
            await zotero.Items.loadDataTypes(
              [source],
              ['creators', 'tags', 'collections', 'relations'],
            );
            if (source.deleted || isBasesSyncCarrier(source.getField('extra'))) return false;
            requireWritableItem(source);
            const copy = source.clone();
            copy.setCollections(source.getCollections(true));
            await copy.save(SAVE_WITHOUT_SELECTING);
            return true;
          }),
        ),
      );
    },
    trash(ids) {
      return enqueue(() =>
        batch(ids, (id) =>
          zotero.DB.executeTransaction(async () => {
            const item = await trashItem(id);
            if (item.isInTrash()) return false;
            requireWritableItem(item);
            await zotero.Items.trash([id]);
            return true;
          }),
        ),
      );
    },
    restore(ids, scope) {
      return enqueue(() =>
        batch(ids, (id) =>
          zotero.DB.executeTransaction(async () => {
            const item = await trashItem(id, trashLibrary(scope));
            if (!item.deleted) return false;
            requireWritableItem(item);
            // Zotero inherits Trash visibility through parentage; only clear this item's own flag.
            item.deleted = false;
            await item.save(SAVE_WITHOUT_SELECTING);
            return true;
          }),
        ),
      );
    },
    erase(ids, scope, confirmed) {
      if (confirmed !== true)
        return Promise.resolve({ changed: 0, skipped: new Set(ids).size, readOnly: 0 });
      return enqueue(() => {
        const erasedChildren = new Set<number>();
        return batch(ids, async (id) => {
          if (erasedChildren.has(id)) return true;
          const children = await zotero.DB.executeTransaction(async () => {
            const item = await trashItem(id, trashLibrary(scope));
            if (!item.deleted) return false;
            requireWritableItem(item);
            // A native erase cascades even to children without their own deleted flag.
            // Preflight file permissions before native erase can remove anything from storage.
            const children = await eraseChildren(item);
            if (!item.deleted) return false;
            requireWritableItem(item);
            const erased = children
              .filter((child) => child.deleted && !child.isEmbeddedImageAttachment())
              .map((child) => child.id);
            await item.erase();
            return erased;
          });
          if (children === false) return false;
          for (const childID of children) erasedChildren.add(childID);
          return true;
        });
      });
    },
  };

  if (zotero.Attachments?.addAvailableFiles) {
    host.findPDFs = (ids) =>
      enqueue(async () => {
        const items = await copyableItems(ids);
        if (!items.length) return;
        await zotero.Items.loadDataTypes(items, ['childItems']);
        const eligible = items.filter(
          (item) =>
            !item.deleted &&
            !isBasesSyncCarrier(item.getField('extra')) &&
            writable(item) &&
            library(item.libraryID).filesEditable,
        );
        if (eligible.length) await zotero.Attachments.addAvailableFiles!(eligible);
      });
  }

  return host;
}
