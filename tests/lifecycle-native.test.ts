import { describe, expect, it, vi } from 'vitest';
import type { LibraryScope } from '../src/contracts';
import type { NativeContext } from '../src/data';
import { createLifecycleHost } from '../src/lifecycle-native';
import { BASES_SYNC_MARKER } from '../src/sync-marker';

function scope(
  id: string,
  kind: LibraryScope['kind'],
  libraryID?: number,
  collectionID?: number,
): LibraryScope {
  return {
    id,
    kind,
    libraryID,
    collectionID,
    label: id,
    name: id,
    count: 0,
    writable: true,
    filesWritable: true,
  };
}

const all = scope('all', 'all');
const user = scope('user', 'library', 1);
const group = scope('group:73', 'library', 8);
const target = scope('group:73/GROUPKEY', 'collection', 8, 27);
const userTrash = scope('user/@trash', 'trash', 1);

function fixture() {
  const personal = {
    libraryID: 1,
    libraryType: 'user',
    libraryTypeID: 1,
    editable: true,
    archived: false,
    filesEditable: true,
  };
  const team = {
    libraryID: 8,
    libraryType: 'group',
    libraryTypeID: 73,
    editable: true,
    archived: false,
    filesEditable: true,
  };
  const collection = { id: 27, libraryID: 8, key: 'GROUPKEY', deleted: false };
  const libraries = new Map([
    [1, personal],
    [8, team],
  ]);
  const items = new Map<number, Item>();
  let nextID = 100;

  class Item {
    id = 0;
    deleted = false;
    libraryID = 1;
    parentID: number | false = false;
    isFeedItem = false;
    extra = '';
    editable = true;
    stored = false;
    embedded = false;
    memberships: readonly number[] = [];

    constructor(readonly type = 'journalArticle') {}
    isRegularItem() {
      return this.type !== 'note' && this.type !== 'attachment' && this.type !== 'annotation';
    }
    isNote() {
      return this.type === 'note';
    }
    isAttachment() {
      return this.type === 'attachment';
    }
    isEmbeddedImageAttachment() {
      return this.embedded;
    }
    isStoredFileAttachment() {
      return this.stored;
    }
    isInTrash(): boolean {
      return this.deleted || (!!this.parentID && items.get(this.parentID)?.isInTrash() === true);
    }
    getField(name: string) {
      return name === 'extra' ? this.extra : '';
    }
    setCollections(ids: readonly number[]) {
      this.memberships = [...ids];
    }
    getCollections() {
      return this.memberships;
    }
    getNotes() {
      return [...items.values()]
        .filter((item) => item.parentID === this.id && item.isNote())
        .map((item) => item.id);
    }
    getAttachments() {
      return [...items.values()]
        .filter((item) => item.parentID === this.id && item.isAttachment())
        .map((item) => item.id);
    }
    clone() {
      return Object.assign(new Item(this.type), { libraryID: this.libraryID, extra: this.extra });
    }
    async save() {
      if (!this.id) this.id = nextID++;
      items.set(this.id, this);
      return this.id;
    }
    async erase() {
      for (const child of items.values()) if (child.parentID === this.id) await child.erase();
      items.delete(this.id);
    }
  }

  function add(id: number, fields: Partial<Item> = {}, type?: string) {
    const item = Object.assign(new Item(type), fields, { id });
    items.set(id, item);
    return item;
  }

  const extractIdentifiers = vi.fn((input: string): Array<Record<string, string>> => {
    const kind = input.startsWith('10.')
      ? 'DOI'
      : input.startsWith('978')
        ? 'ISBN'
        : input.startsWith('arXiv:')
          ? 'arXiv'
          : 'PMID';
    return [{ [kind]: input }];
  });
  const lookup = vi.fn(
    async (
      _key: Record<string, string>,
      _options: { libraryID: false; saveAttachments: false },
    ) => [{ itemType: 'journalArticle' }],
  );
  class Search {
    identifier: Record<string, string> = {};
    setIdentifier(identifier: Record<string, string>) {
      this.identifier = identifier;
    }
    async getTranslators() {
      return [{}];
    }
    setTranslator() {}
    translate(options: { libraryID: false; saveAttachments: false }) {
      return lookup(this.identifier, options);
    }
  }
  const nativeSave = vi.fn(
    async (
      options: { libraryID: number; collections?: number[]; attachmentMode: number },
      input: { itemType: string }[],
      done: (json: unknown[], items: Item[]) => void,
    ) => {
      const saved = [];
      for (const data of input) {
        const item = new Item(data.itemType);
        item.libraryID = options.libraryID;
        item.setCollections(options.collections ?? []);
        await item.save();
        saved.push(item);
      }
      done(input, saved);
      return saved;
    },
  );
  class ItemSaver {
    static ATTACHMENT_MODE_DOWNLOAD = 1;
    static ATTACHMENT_MODE_IGNORE = 0;
    constructor(readonly options: Parameters<typeof nativeSave>[0]) {}
    saveItems(
      input: Parameters<typeof nativeSave>[1],
      _progress: unknown,
      done: Parameters<typeof nativeSave>[2],
    ) {
      return nativeSave(this.options, input, done);
    }
  }

  const mime = vi.fn(async (_file: { path: string }) => 'application/pdf');
  const importFromFile = vi.fn(
    async (options: { libraryID: number; collections?: number[]; file: { path: string } }) => {
      if (options.file.path.includes('missing')) throw new Error('file is gone');
      const item = new Item('attachment');
      item.stored = true;
      item.libraryID = options.libraryID;
      item.setCollections(options.collections ?? []);
      await item.save();
      return item;
    },
  );
  const recognize = vi.fn(async (_items: Item[]) => {});
  const find = vi.fn(async (_items: Item[]) => {});
  const copyItemsToClipboard = vi.fn(
    (_items: Item[], _style: string, _locale: string, _html: boolean, _citations: boolean) => {},
  );
  const selectItem = vi.fn();
  const copyTextToClipboard = vi.fn();
  const styles = { init: vi.fn(async () => {}) };
  const format = { mode: 'bibliography', id: 'apa', locale: '', contentType: 'html', options: {} };
  const runExport = vi.fn(
    async (_items: Item[], _id: string, _options: object) => 'TY  - JOUR\r\nER  - \r\n',
  );
  class Export {
    string = '';
    items: Item[] = [];
    id = '';
    options = {};
    setItems(entries: Item[]) {
      this.items = entries;
    }
    setTranslator(id: string) {
      this.id = id;
    }
    setDisplayOptions(options: object) {
      this.options = options;
    }
    async translate() {
      this.string = await runExport(this.items, this.id, this.options);
    }
  }

  function writable(item: Item) {
    const current = libraries.get(item.libraryID);
    return (
      item.editable &&
      !!current?.editable &&
      !current.archived &&
      (!item.stored || current.filesEditable)
    );
  }
  const ctx = {
    enqueue: async <T>(operation: () => Promise<T> | T) => operation(),
    requireItem: async (id: number) => {
      const item = items.get(id);
      if (
        !item ||
        item.deleted ||
        item.isFeedItem ||
        !item.isRegularItem() ||
        item.extra === BASES_SYNC_MARKER
      ) {
        throw new Error('Not a reference');
      }
      return item;
    },
    writable,
    owner: { ZoteroPane: { selectItem }, Zotero_File_Interface: { copyItemsToClipboard } },
    zotero: {
      Item,
      Libraries: { userLibraryID: 1, get: (id: number) => libraries.get(id) },
      Collections: {
        getByLibraryAndKeyAsync: async (id: number, key: string) =>
          id === collection.libraryID && key === collection.key && collection,
      },
      DB: { executeTransaction: async <T>(operation: () => Promise<T>) => operation() },
      ItemTypes: {
        getTypes: () => [
          { name: 'journalArticle', custom: false },
          { name: 'book', custom: false },
          { name: 'note', custom: false },
          { name: 'customThing', custom: true },
        ],
      },
      Items: {
        getAsync: async (id: number | readonly number[]) =>
          typeof id === 'number' ? items.get(id) : id.flatMap((key) => items.get(key) ?? []),
        loadDataTypes: async () => {},
        async trash(ids: readonly number[]) {
          for (const id of ids) {
            const item = items.get(id);
            if (item) item.deleted = true;
          }
        },
      },
      Utilities: { extractIdentifiers, Internal: { copyTextToClipboard } },
      Translate: { Search, ItemSaver, Export },
      File: { pathToFile: (path: string) => ({ path }) },
      MIME: { getMIMETypeFromFile: mime },
      Attachments: { importFromFile, addAvailableFiles: find },
      RecognizeDocument: { autoRecognizeItems: recognize },
      Styles: styles,
      QuickCopy: {
        lastActiveURL: null,
        getFormatFromURL: () => '',
        unserializeSetting: () => format,
      },
      Prefs: { get: () => 'zh-CN' },
      logError: vi.fn(),
    },
  };
  return {
    host: createLifecycleHost(ctx as unknown as NativeContext),
    add,
    items,
    team,
    collection,
    lookup,
    nativeSave,
    mime,
    importFromFile,
    recognize,
    find,
    copyItemsToClipboard,
    styles,
    copyTextToClipboard,
    selectItem,
    format,
    runExport,
  };
}

const bulk = (changed: number, skipped: number, readOnly = 0) => ({ changed, skipped, readOnly });

function copiedIDs(items: readonly { id: number }[] | undefined) {
  return items?.map((item) => item.id);
}

describe('native item lifecycle', () => {
  it('creates native regular types in the chosen collection, or the personal library from All', async () => {
    const f = fixture();
    const personalID = await f.host.create(all, 'journalArticle');
    const groupID = await f.host.create(target, 'book');
    expect(f.items.get(personalID)).toMatchObject({
      type: 'journalArticle',
      libraryID: 1,
      memberships: [],
    });
    expect(f.items.get(groupID)).toMatchObject({ type: 'book', libraryID: 8, memberships: [27] });
    expect(f.selectItem).not.toHaveBeenCalled();

    for (const type of ['note', 'customThing', 'toString']) {
      await expect(f.host.create(target, type)).rejects.toThrow('Unsupported item type');
    }
    await expect(f.host.create({ ...target, collectionID: 99 }, 'book')).rejects.toThrow(
      'Collection',
    );
    f.collection.deleted = true;
    await expect(f.host.create(target, 'book')).rejects.toThrow('Collection');
    f.team.archived = true;
    await expect(f.host.create(group, 'book')).rejects.toThrow('read-only');
    expect([...f.items.keys()]).toEqual([personalID, groupID]);
  });

  it('imports native DOI, ISBN and arXiv results into the original scope and skips failed lookups', async () => {
    const f = fixture();
    f.team.filesEditable = false;
    f.lookup.mockRejectedValueOnce(new Error('Lookup failed'));
    const identifiers =
      '10.0/missing\n10.0/found\n9780306406157\narXiv:2401.12345\n10.0/found\n12345678';
    const ids = await f.host.identify(target, identifiers);
    expect(ids.map((id) => [f.items.get(id)?.libraryID, f.items.get(id)?.memberships])).toEqual([
      [8, [27]],
      [8, [27]],
      [8, [27]],
    ]);
    expect(f.lookup.mock.calls).toEqual([
      [{ DOI: '10.0/missing' }, { libraryID: false, saveAttachments: false }],
      [{ DOI: '10.0/found' }, { libraryID: false, saveAttachments: false }],
      [{ ISBN: '9780306406157' }, { libraryID: false, saveAttachments: false }],
      [{ arXiv: 'arXiv:2401.12345' }, { libraryID: false, saveAttachments: false }],
    ]);
    expect(f.nativeSave.mock.calls.map(([options]) => options.attachmentMode)).toEqual([0, 0, 0]);
  });

  it('does not save metadata if the collection is deleted while the translator runs', async () => {
    const f = fixture();
    f.lookup.mockImplementationOnce(async () => {
      f.collection.deleted = true;
      return [{ itemType: 'journalArticle' }];
    });
    await expect(f.host.identify(target, '10.0/stale')).rejects.toThrow('Collection');
    expect(f.items.size).toBe(0);
  });

  it('imports only successful PDFs, keeps their collection, then gives those files to native recognition', async () => {
    const f = fixture();
    f.mime.mockResolvedValueOnce('image/jpeg');
    expect(
      await f.host.importPDFs(target, [
        '/tmp/image.pdf',
        '/tmp/first.pdf',
        '/tmp/missing.pdf',
        '/tmp/second.pdf',
      ]),
    ).toEqual(bulk(2, 2));
    const files = [...f.items.values()];
    expect(files.map((item) => [item.libraryID, item.memberships])).toEqual([
      [8, [27]],
      [8, [27]],
    ]);
    expect(copiedIDs(f.recognize.mock.calls[0]?.[0])).toEqual(files.map((item) => item.id));
  });

  it('checks live file rights before each PDF import and again after asynchronous file inspection', async () => {
    const f = fixture();
    f.mime.mockImplementationOnce(async () => {
      f.team.filesEditable = false;
      return 'application/pdf';
    });
    expect(await f.host.importPDFs(target, ['/tmp/first.pdf', '/tmp/second.pdf'])).toEqual(
      bulk(0, 2, 2),
    );
    expect(f.items.size).toBe(0);
    expect(f.recognize).not.toHaveBeenCalled();
  });

  it('copies citations and bibliography using native style and HTML preferences without selecting items', async () => {
    const f = fixture();
    f.add(1);
    f.add(2, { libraryID: 8 });
    f.team.editable = false;
    f.add(3, { deleted: true });
    f.add(4, { extra: BASES_SYNC_MARKER });
    await f.host.copy([2, 1, 3, 4], 'citation');
    f.format.locale = 'en-GB';
    await f.host.copy([1], 'bibliography');
    expect(
      f.copyItemsToClipboard.mock.calls.map(([items, ...format]) => [copiedIDs(items), ...format]),
    ).toEqual([
      [[2, 1], 'apa', 'zh-CN', true, true],
      [[1], 'apa', 'en-GB', true, false],
    ]);
    expect(f.selectItem).not.toHaveBeenCalled();
  });

  it('waits for bundled styles on a fresh profile before native citation formatting', async () => {
    const f = fixture();
    f.add(1);
    let installed = false;
    f.styles.init.mockImplementation(async () => {
      await Promise.resolve();
      installed = true;
    });
    f.copyItemsToClipboard.mockImplementation(() => {
      if (!installed) throw new Error('CSL style not installed yet');
    });
    await f.host.copy([1], 'citation');
    expect(copiedIDs(f.copyItemsToClipboard.mock.calls[0]?.[0])).toEqual([1]);
  });

  it('writes native export translator output to the clipboard, and does not pretend it can export citations', async () => {
    const f = fixture();
    f.add(1);
    Object.assign(f.format, { mode: 'export', id: 'ris', options: { exportNotes: true } });
    await f.host.copy([1], 'bibliography');
    const [items, id, options] = f.runExport.mock.calls[0] ?? [];
    expect([copiedIDs(items), id, options]).toEqual([[1], 'ris', { exportNotes: true }]);
    await expect(f.host.copy([1], 'citation')).rejects.toThrow('does not support');
    expect(f.copyTextToClipboard.mock.calls).toEqual([['TY  - JOUR\nER  - \n']]);
  });

  it('duplicates regular items with all memberships while skipping protected, stale, and read-only selections', async () => {
    const f = fixture();
    f.add(1, { extra: 'Rating: 4', memberships: [4, 7] });
    f.add(2, { libraryID: 8 });
    f.add(3, { extra: BASES_SYNC_MARKER });
    f.add(4, { deleted: true });
    f.add(5, { isFeedItem: true });
    f.team.editable = false;
    expect(await f.host.duplicate([2, 3, 5, 1, 4, 1, 900])).toEqual(bulk(1, 5, 1));
    expect([...f.items.values()].filter((item) => item.id >= 100)).toEqual([
      expect.objectContaining({ libraryID: 1, extra: 'Rating: 4', memberships: [4, 7] }),
    ]);
  });

  it('trashes writable items with per-row results without deleting hidden children or the sync carrier', async () => {
    const f = fixture();
    const parent = f.add(1);
    const child = f.add(2, { parentID: 1, stored: true }, 'attachment');
    const carrier = f.add(3, { extra: BASES_SYNC_MARKER });
    const protectedFile = f.add(4, { parentID: 3, stored: true }, 'attachment');
    const groupFile = f.add(5, { libraryID: 8, stored: true }, 'attachment');
    const standaloneNote = f.add(6, {}, 'note');
    const annotation = f.add(7, {}, 'annotation');
    f.team.filesEditable = false;
    expect(await f.host.trash([1, 2, 3, 4, 5, 6, 7])).toEqual(bulk(2, 5, 1));
    expect([parent, standaloneNote].every((item) => item.deleted)).toBe(true);
    expect(
      [child, carrier, protectedFile, groupFile, annotation].every((item) => !item.deleted),
    ).toBe(true);
  });

  it('restores only genuinely deleted items in their own Trash and preserves independently trashed children', async () => {
    const f = fixture();
    const parent = f.add(1, { deleted: true });
    const inherited = f.add(2, { parentID: 1 }, 'attachment');
    const independent = f.add(3, { parentID: 1, deleted: true }, 'note');
    const otherLibrary = f.add(4, { libraryID: 8, deleted: true });
    const denied = f.add(5, { editable: false, deleted: true });
    const staleLive = f.add(6);
    expect(await f.host.restore([1, 3], { ...userTrash, id: 'user' })).toEqual(bulk(0, 2));
    expect(await f.host.restore([2, 1, 4, 5, 6], userTrash)).toEqual(bulk(1, 4, 1));
    expect(parent.deleted).toBe(false);
    expect(staleLive.deleted).toBe(false);
    expect(inherited.isInTrash()).toBe(false);
    expect([independent, otherLibrary, denied].every((item) => item.deleted)).toBe(true);
    expect(await f.host.restore([3], userTrash)).toEqual(bulk(1, 0));
    expect(independent.deleted).toBe(false);
  });

  it('erases only with explicit confirmation in matching Trash, preflighting files before parent cascades', async () => {
    const f = fixture();
    f.add(1, { deleted: true });
    f.add(2, { parentID: 1, deleted: true, stored: true }, 'attachment');
    f.add(3);
    f.add(4, { deleted: true, libraryID: 8 });
    f.add(5, { parentID: 4, libraryID: 8, stored: true }, 'attachment');
    f.add(6, { libraryID: 8, deleted: true }, 'note');
    f.add(7, { extra: BASES_SYNC_MARKER, deleted: true });
    f.team.filesEditable = false;
    expect(await f.host.erase([1, 2], userTrash, false as unknown as true)).toEqual(bulk(0, 2));
    expect(await f.host.erase([1], user, true)).toEqual(bulk(0, 1));
    expect(await f.host.erase([1, 2, 3, 4, 7], userTrash, true)).toEqual(bulk(2, 3));
    expect(await f.host.erase([4, 5, 6], scope('group:73/@trash', 'trash', 8), true)).toEqual(
      bulk(1, 2, 1),
    );
    expect([...f.items.keys()]).toEqual([3, 4, 5, 7]);
  });

  it('only passes currently writable regular items with file rights to native Find Available File', async () => {
    const f = fixture();
    f.add(1);
    f.add(2, { libraryID: 8 });
    f.add(3, { deleted: true });
    f.add(4, { editable: false });
    f.add(5, { extra: BASES_SYNC_MARKER });
    f.team.filesEditable = false;
    await f.host.findPDFs?.([1, 2, 3, 4, 5]);
    expect(copiedIDs(f.find.mock.calls[0]?.[0])).toEqual([1]);
  });
});
