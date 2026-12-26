import { describe, expect, it, vi } from 'vitest';
import type { LibraryOwner, NativeContext, NativeItem, ZoteroData } from '../src/data';
import { createInspectorHost, type InspectorCreator } from '../src/inspector-native';

const itemFields = [
  'title',
  'abstractNote',
  'publicationTitle',
  'conferenceName',
  'date',
  'DOI',
  'proceedingsTitle',
  'url',
  'shortTitle',
  'bookTitle',
] as const;
const fieldID = (name: string) =>
  itemFields.indexOf(name as (typeof itemFields)[number]) + 1 || false;
const names = [
  'journalArticle',
  'conferencePaper',
  'book',
  'bookSection',
  'note',
  'attachment',
  'annotation',
];
const author: InspectorCreator = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  creatorTypeID: 1,
  fieldMode: 0,
};
const editor: InspectorCreator = {
  firstName: '',
  lastName: 'Research Group',
  creatorTypeID: 2,
  fieldMode: 1,
};

function item(
  id: number,
  kind: 'regular' | 'note' | 'pdf' | 'epub' | 'snapshot' | 'file' | 'link',
) {
  const attachment = kind !== 'regular' && kind !== 'note';
  const fields = new Map<string, string>();
  let creators: InspectorCreator[] = [];
  const value = {
    id,
    libraryID: 2,
    parentID: kind === 'regular' ? false : 1,
    itemTypeID: kind === 'regular' ? 2 : kind === 'note' ? 5 : 6,
    deleted: false,
    editable: true,
    isRegularItem: () => kind === 'regular',
    isEditable: () => value.editable,
    isNote: () => kind === 'note',
    isAttachment: () => attachment,
    isPDFAttachment: () => kind === 'pdf',
    isEPUBAttachment: () => kind === 'epub',
    isSnapshotAttachment: () => kind === 'snapshot',
    isFileAttachment: () => attachment && kind !== 'link',
    attachmentFilename: `${kind}.${kind}`,
    getField: (key: string | number) =>
      typeof key === 'number'
        ? (fields.get(itemFields[key - 1]!) ?? '')
        : key === 'year'
          ? (fields.get('date')?.slice(0, 4) ?? '')
          : (fields.get(key) ?? ''),
    setField: vi.fn((key: number, text: string) => {
      fields.set(itemFields[key - 1]!, text);
      return true;
    }),
    setType: vi.fn((type: number) => {
      value.itemTypeID = type;
    }),
    getFieldsNotInType: vi.fn<() => number[] | false>(() => false),
    getNoteTitle: () => 'Title of note',
    getNote: () => '<p>Title of note</p><p>Body &amp; details</p>',
    getCreators: () => creators.map((entry) => ({ ...entry })),
    setCreators: (entries: InspectorCreator[]) => {
      creators = entries;
    },
    setCreator: (index: number, creator: InspectorCreator) => {
      creators[index] = creator;
    },
    removeCreator: (index: number) => {
      creators.splice(index, 1);
    },
    getNotes: vi.fn<() => number[]>(() => []),
    getAttachments: vi.fn<() => number[]>(() => []),
    getBestAttachment: vi.fn<() => Promise<NativeItem | false>>(async () => false),
    getFilePathAsync: vi.fn<() => Promise<string | false>>(async () => '/local/file.pdf'),
    renameAttachmentFile: vi.fn<() => Promise<boolean | number>>(async () => true),
    numNonHTMLFileAttachments: () => 1,
    saveTx: vi.fn(async () => id),
    fields,
  };
  return value;
}

function fixture() {
  const parent = item(1, 'regular');
  const note = item(2, 'note');
  const pdf = item(3, 'pdf');
  const link = item(4, 'link');
  const epub = item(5, 'epub');
  const snapshot = item(6, 'snapshot');
  const file = item(7, 'file');
  const entries = new Map(
    [parent, note, pdf, link, epub, snapshot, file].map((entry) => [entry.id, entry]),
  );
  parent.getNotes.mockReturnValue([note.id]);
  parent.getAttachments.mockReturnValue([pdf.id, link.id, epub.id, snapshot.id, file.id]);
  parent.getBestAttachment.mockResolvedValue(pdf as unknown as NativeItem);
  parent.fields.set('title', 'A long paper');
  parent.fields.set('abstractNote', 'First paragraph\n\nSecond paragraph');
  parent.fields.set('proceedingsTitle', 'Proceedings');
  parent.fields.set('date', '2024-11-03');
  pdf.fields.set('title', 'Article');
  link.fields.set('url', 'https://example.org/');
  const library = {
    libraryID: 2,
    libraryType: 'group',
    editable: true,
    filesEditable: true,
    archived: false,
  };
  const openNote = vi.fn(async (_id: number, _options: { openInWindow: true }) => {});
  const viewAttachment = vi.fn(async (_id: number, _event: undefined, _noLocate: boolean) => {});
  const showAttachmentInFilesystem = vi.fn(async (_id: number, _noLocate: boolean) => {});
  const chosen: string[] = [];
  const show = vi.fn(async () => 0);
  class FilePicker {
    readonly files = chosen;
    readonly modeOpenMultiple = 3;
    readonly filterAll = 1;
    readonly returnOK = 0;
    readonly show = show;
    init() {}
    appendFilters() {}
  }
  const noteCreated = { libraryID: 0, parentID: 0, text: undefined as string | undefined };
  class NewNote {
    libraryID = 0;
    parentID = 0;
    setNote(text: string) {
      noteCreated.text = text;
    }
    async saveTx() {
      noteCreated.libraryID = this.libraryID;
      noteCreated.parentID = this.parentID;
      return 10;
    }
  }
  const importFromFile = vi.fn(async (_options: { file: string; parentItemID: number }) => pdf);
  const loadDataTypes = vi.fn(async (_items: readonly unknown[], _types: readonly string[]) => {});
  const trashTx = vi.fn(async (id: number) => {
    entries.get(id)!.deleted = true;
  });
  const zotero = {
    locale: 'en-US',
    Item: NewNote,
    Notes: { AUTO_SYNC_DELAY: 15 },
    Libraries: { get: (id: number) => id === library.libraryID && library },
    Items: {
      getAsync: async (id: number | readonly number[]) =>
        typeof id === 'number' ? entries.get(id) : id.flatMap((key) => entries.get(key) ?? []),
      loadDataTypes,
      trashTx,
    },
    ItemFields: {
      getID: fieldID,
      getName: (field: number) => itemFields[field - 1],
      getLocalizedString: (field: number) => itemFields[field - 1],
      getFieldIDFromTypeAndBase: (type: number, field: number) =>
        type === 2 && field === fieldID('publicationTitle') ? fieldID('proceedingsTitle') : false,
      isValidForType: (field: number, type: number) =>
        field !== fieldID('publicationTitle') &&
        ((field !== fieldID('DOI') &&
          field !== fieldID('conferenceName') &&
          field !== fieldID('proceedingsTitle')) ||
          type === 2),
    },
    ItemTypes: {
      getName: (id: number) => names[id - 1],
      getLocalizedString: (id: number) => names[id - 1],
      getAll: () => names.map((name, index) => ({ name, id: index + 1 })),
    },
    CreatorTypes: {
      getTypesForItemType: () => [
        { id: 1, name: 'author' },
        { id: 2, name: 'editor' },
      ],
      getLocalizedString: (id: number) => (id === 1 ? 'Author' : 'Editor'),
    },
    Utilities: {
      unescapeHTML: (text: string) => text.replace(/<[^>]+>/gu, '').replaceAll('&amp;', '&'),
    },
    Attachments: {
      importFromFile,
      shouldAutoRenameFile: () => false,
      getFileBaseNameFromItem: () => 'Ada - 2024 - A long paper',
      getCorrectFileExtension: () => 'pdf',
    },
    File: {
      getResourceAsync: async () =>
        JSON.stringify({
          locales: {
            'zh-CN': {
              itemTypes: { conferencePaper: '会议论文' },
              creatorTypes: { author: '作者' },
              fields: { proceedingsTitle: '论文集标题' },
            },
          },
        }),
    },
    getString: () => 'Choose files',
    launchURL: vi.fn(),
  };
  const owner = {
    ZoteroPane: { openNote, viewAttachment, showAttachmentInFilesystem },
    ChromeUtils: { importESModule: () => ({ FilePicker }) },
  };
  const host = createInspectorHost({
    zotero: zotero as unknown as ZoteroData,
    owner: owner as unknown as LibraryOwner,
    enqueue: async (operation) => operation(),
    requireItem: async (id, includeDeleted) => {
      if (id !== parent.id || (parent.deleted && !includeDeleted)) throw new Error('Missing item');
      return parent as unknown as NativeItem;
    },
    writable: (value) => value.isEditable() && library.editable && !library.archived,
  } satisfies NativeContext);
  return {
    host,
    parent,
    note,
    pdf,
    link,
    epub,
    snapshot,
    file,
    library,
    noteCreated,
    show,
    openNote,
    viewAttachment,
    showAttachmentInFilesystem,
    trashTx,
    chosen,
    importFromFile,
    loadDataTypes,
    zotero,
  };
}

describe('native inspector host', () => {
  it('reads and writes only valid, type-mapped bibliographic fields and retains the rest of a date when changing its year', async () => {
    const { host, parent } = fixture();
    const details = await host.read(1, 'info', 'zh-CN');
    if (details.section !== 'info') throw new Error('Expected Info');
    expect(details.types).toContainEqual({ id: 2, label: '会议论文' });
    expect(details.types.map(({ id }) => id)).not.toContain(5);
    expect(details.roles).toContainEqual({ id: 1, label: '作者' });
    expect(details.fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'abstractNote',
          value: 'First paragraph\n\nSecond paragraph',
        }),
        expect.objectContaining({
          key: 'publicationTitle',
          label: '论文集标题',
          value: 'Proceedings',
        }),
        expect.objectContaining({ key: 'year', value: '2024' }),
      ]),
    );
    await host.setField(1, 'publicationTitle', 'Revised proceedings');
    await host.setField(1, 'year', '2025');
    expect(parent.fields.get('proceedingsTitle')).toBe('Revised proceedings');
    expect(parent.fields.get('date')).toBe('2025-11-03');
    await expect(host.setField(1, 'year', '')).rejects.toThrow();
    await expect(host.setField(1, 'extra', 'Reserved: overwritten')).rejects.toThrow();
    parent.itemTypeID = 3;
    await expect(host.setField(1, 'conferenceName', 'Stale field')).rejects.toThrow();
    expect(parent.fields.has('conferenceName')).toBe(false);
  });

  it('requires consent for native fields at risk and rechecks permission after the confirmation', async () => {
    const { host, parent, library } = fixture();
    parent.itemTypeID = 3;
    parent.fields.set('shortTitle', 'Short');
    const cancel = vi.fn(() => false);
    await expect(host.changeType(1, 4, 'en', cancel)).resolves.toBe(false);
    expect(cancel).toHaveBeenCalledWith(['shortTitle']);
    expect(parent.itemTypeID).toBe(3);
    await expect(
      host.changeType(1, 4, 'en', () => {
        library.archived = true;
        return true;
      }),
    ).rejects.toThrow();
    expect(parent.itemTypeID).toBe(3);
    library.archived = false;
    await expect(host.changeType(1, 4, 'en', () => true)).resolves.toBe(true);
    expect(parent.itemTypeID).toBe(4);
    await expect(host.changeType(1, 5, 'en', () => true)).rejects.toThrow();
    expect(parent.itemTypeID).toBe(4);
  });

  it('preserves creator ordering and namemode and rejects stale or invalid role updates without partial writes', async () => {
    const { host, parent } = fixture();
    parent.setCreators([author, editor]);
    await host.setCreators(1, [author, editor], [editor, author]);
    expect(parent.getCreators()).toEqual([editor, author]);
    await expect(host.setCreators(1, [author, editor], [author])).rejects.toThrow();
    await expect(
      host.setCreators(1, [editor, author], [author, { ...editor, creatorTypeID: 99 }]),
    ).rejects.toThrow();
    expect(parent.getCreators()).toEqual([editor, author]);
    await host.setCreators(1, [editor, author], [{ ...editor, firstName: 'ignored' }]);
    expect(parent.getCreators()).toEqual([editor]);
  });

  it('reads plain note previews, creates a note under the explicit parent, and rejects foreign/deleted children', async () => {
    const { host, note, parent, noteCreated, openNote } = fixture();
    expect(await host.read(1, 'notes', 'en')).toMatchObject({
      notes: [{ id: 2, preview: 'Title of note Body & details', writable: true }],
    });
    await host.newNote(1);
    expect(noteCreated).toEqual({ libraryID: 2, parentID: 1, text: '' });
    expect(openNote).toHaveBeenCalledWith(10, { openInWindow: true });
    note.parentID = 99;
    await expect(host.openNote(1, 2)).rejects.toThrow();
    await expect(host.trashNote(1, 2)).rejects.toThrow();
    note.parentID = 1;
    note.editable = false;
    await expect(host.trashNote(1, 2)).rejects.toThrow();
    note.editable = true;
    await host.trashNote(1, 2);
    expect(note.deleted).toBe(true);
    expect(await host.read(1, 'notes', 'en')).toMatchObject({ notes: [] });
    parent.deleted = true;
    await expect(host.newNote(1)).rejects.toThrow();
    await expect(host.setField(1, 'title', 'No')).rejects.toThrow();
  });

  it('opens and reveals specific attachments without confusing links with files and gates file mutations separately', async () => {
    const { host, pdf, link, library, viewAttachment, showAttachmentInFilesystem } = fixture();
    expect(await host.read(1, 'attachments', 'en')).toMatchObject({
      attachments: [
        { id: 3, kind: 'pdf' },
        { id: 4, kind: 'link', filesWritable: false },
        { id: 5, kind: 'epub' },
        { id: 6, kind: 'snapshot' },
        { id: 7, kind: 'file' },
      ],
    });
    await host.showFile(1);
    expect(showAttachmentInFilesystem).toHaveBeenLastCalledWith(3, false);
    await host.showFile(1, 5);
    expect(showAttachmentInFilesystem).toHaveBeenLastCalledWith(5, false);
    await host.showFile(1, 4);
    expect(showAttachmentInFilesystem).toHaveBeenCalledTimes(2);
    await host.openAttachment(1, 4);
    expect(viewAttachment).toHaveBeenCalledWith(4, undefined, false);
    link.libraryID = 999;
    await expect(host.openAttachment(1, 4)).rejects.toThrow();
    expect(viewAttachment).toHaveBeenCalledTimes(1);
    link.libraryID = 2;
    library.filesEditable = false;
    await host.showFile(1, 3);
    expect(showAttachmentInFilesystem).toHaveBeenLastCalledWith(3, true);
    await expect(host.renameFile(1, 3)).rejects.toThrow();
    await expect(host.trashAttachment(1, 3)).rejects.toThrow();
    await host.trashAttachment(1, 4);
    expect(pdf.deleted).toBe(false);
    expect(link.deleted).toBe(true);
  });

  it('renames through Zotero metadata templating without overwriting a file and reports native file failure', async () => {
    const { host, pdf, library } = fixture();
    await host.renameFile(1, 3);
    expect(pdf.renameAttachmentFile).toHaveBeenCalledWith('Ada - 2024 - A long paper.pdf', {
      unique: true,
      updateTitle: true,
    });
    pdf.renameAttachmentFile.mockResolvedValueOnce(-2);
    await expect(host.renameFile(1, 3)).rejects.toThrow();
    pdf.getFilePathAsync.mockImplementationOnce(async () => {
      library.filesEditable = false;
      return '/local/now-read-only.pdf';
    });
    await expect(host.renameFile(1, 3)).rejects.toThrow();
    expect(pdf.renameAttachmentFile).toHaveBeenCalledTimes(2);
  });

  it('rechecks native permissions after picking files and reports partial success for a batch', async () => {
    const { host, library, chosen, show, importFromFile } = fixture();
    chosen.push('/local/missing.pdf', '/local/file.pdf');
    importFromFile.mockRejectedValueOnce(new Error('missing'));
    await expect(host.addAttachment(1)).resolves.toEqual({ changed: 1, skipped: 1, readOnly: 0 });
    expect(importFromFile).toHaveBeenLastCalledWith(
      expect.objectContaining({ file: '/local/file.pdf', parentItemID: 1 }),
    );
    show.mockImplementationOnce(async () => {
      library.filesEditable = false;
      return 0;
    });
    await expect(host.addAttachment(1)).resolves.toEqual({ changed: 0, skipped: 2, readOnly: 2 });
    expect(importFromFile).toHaveBeenCalledTimes(2);
    library.filesEditable = true;
    show.mockResolvedValueOnce(1);
    await expect(host.addAttachment(1)).resolves.toEqual({ changed: 0, skipped: 0, readOnly: 0 });
    expect(importFromFile).toHaveBeenCalledTimes(2);
  });
});
