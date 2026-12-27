// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { LibraryScope, Row } from '../src/contracts';
import type { NativeCollection, NativeLibrary } from '../src/data';
import type { ReviewData } from '../src/review-export';
import { createReviewHost, type ReviewZotero } from '../src/review-native';

const personal = {
  libraryID: 3,
  libraryType: 'user',
  libraryTypeID: 3,
  name: 'My library',
  editable: true,
  archived: false,
} satisfies NativeLibrary;
const group = {
  libraryID: 42,
  libraryType: 'group',
  libraryTypeID: 7,
  name: 'Research',
  editable: true,
  filesEditable: false,
  archived: false,
} satisfies NativeLibrary;
const collection = {
  libraryID: group.libraryID,
  id: 99,
  key: 'EXAMPLE1',
  name: 'Paper notes',
  parentID: false,
  deleted: false,
} satisfies NativeCollection;

function scope(
  kind: LibraryScope['kind'],
  id: string,
  fields: Partial<LibraryScope> = {},
): LibraryScope {
  return {
    kind,
    id,
    name: id,
    label: id,
    writable: true,
    filesWritable: false,
    count: 0,
    ...fields,
  };
}

const groupScope = scope('collection', 'group:7/EXAMPLE1', { libraryID: 42, collectionID: 99 });
const all = scope('all', 'all', { writable: false });

const row: Row = {
  id: 1,
  libraryID: personal.libraryID,
  itemKey: 'PERSONAL',
  writable: true,
  title: 'Personal paper',
  creators: '',
  year: '',
  source: '',
  type: 'Journal Article',
  tags: [],
  pdf: false,
  added: '',
  extra: '',
};
const review: ReviewData = {
  title: 'Reading/综述',
  columns: ['title'],
  properties: [],
  sections: [
    {
      label: 'Later',
      rows: [
        { ...row, id: 2, libraryID: group.libraryID, itemKey: 'GRPITEM1', title: 'Group paper' },
        row,
        { ...row, id: 3, itemKey: undefined, title: 'No item key' },
      ],
    },
  ],
  language: 'zh-CN',
  columnName: () => '文献',
};

function fixture() {
  const libraries = new Map<number, NativeLibrary>([
    [personal.libraryID, personal],
    [group.libraryID, group],
  ]);
  const notes = new Map<number, { libraryID: number; collectionID?: number; html: string }>();
  const writes = new Map<string, string>();
  const dialog = { shown: '', name: '', filter: '', extension: '', result: 0 };
  const nativeUI = { selected: undefined as number | undefined };
  let currentCollection: Promise<NativeCollection | false> = Promise.resolve(collection);

  class Note {
    libraryID = personal.libraryID;
    collectionID?: number;
    html = '';
    setNote(html: string) {
      this.html = html;
    }
    addToCollection(id: number) {
      this.collectionID = id;
    }
    async saveTx(options?: { skipSelect: boolean }) {
      const id = 100 + notes.size;
      notes.set(id, {
        libraryID: this.libraryID,
        collectionID: this.collectionID,
        html: this.html,
      });
      if (!options?.skipSelect) nativeUI.selected = id;
      return id;
    }
  }

  class FilePicker {
    readonly modeSave = 1;
    readonly returnCancel = 1;
    readonly file = '/tmp/native-picked.csv';
    defaultString = '';
    defaultExtension = '';
    init(_owner: Window, title: string) {
      dialog.shown = title;
    }
    appendFilter(_title: string, filter: string) {
      dialog.filter = filter;
    }
    async show() {
      dialog.name = this.defaultString;
      dialog.extension = this.defaultExtension;
      return dialog.result;
    }
  }

  const zotero = {
    Libraries: {
      userLibraryID: personal.libraryID,
      get: (id: number) => libraries.get(id) ?? false,
    },
    Collections: {
      getByLibraryAndKeyAsync: (id: number, key: string) =>
        id === group.libraryID && key === collection.key
          ? currentCollection
          : Promise.resolve(false),
    },
    Item: Note,
  } as unknown as ReviewZotero;
  const owner = {
    ChromeUtils: { importESModule: () => ({ FilePicker }) },
    IOUtils: {
      async writeUTF8(path: string, contents: string) {
        writes.set(path, contents);
        return contents.length;
      },
    },
  } as unknown as Window;
  return {
    host: createReviewHost(zotero, owner),
    libraries,
    notes,
    nativeUI,
    writes,
    dialog,
    setCollection(pending: Promise<NativeCollection | false>) {
      currentCollection = pending;
    },
  };
}

describe('native review host', () => {
  it('saves a standalone group note in the current collection without selecting it', async () => {
    const { host, notes, nativeUI } = fixture();
    const id = await host.note(review, groupScope);
    const saved = notes.get(id);
    expect(saved).toMatchObject({ libraryID: group.libraryID, collectionID: collection.id });
    expect(nativeUI.selected).toBeUndefined();
    const doc = new DOMParser().parseFromString(saved!.html, 'text/html');
    expect(
      [...doc.querySelectorAll('td')].map((cell) => [
        cell.textContent,
        cell.querySelector('a')?.getAttribute('href'),
      ]),
    ).toEqual([
      ['Group paper', 'zotero://select/groups/7/items/GRPITEM1'],
      ['Personal paper', 'zotero://select/library/items/PERSONAL'],
      ['No item key', undefined],
    ]);
  });

  it('targets the personal library from All libraries or its Unfiled view', async () => {
    const { host, notes } = fixture();
    const allID = await host.note(review, all);
    const unfiledID = await host.note(
      review,
      scope('unfiled', 'user/@unfiled', { libraryID: personal.libraryID }),
    );
    expect(notes.get(allID)).toMatchObject({
      libraryID: personal.libraryID,
      collectionID: undefined,
    });
    expect(notes.get(unfiledID)).toMatchObject({
      libraryID: personal.libraryID,
      collectionID: undefined,
    });
  });

  it('refuses stale collection destinations and Trash without creating a note', async () => {
    const env = fixture();
    env.setCollection(Promise.resolve({ ...collection, deleted: true }));
    await expect(env.host.note(review, groupScope)).rejects.toThrow(
      'Collection is no longer available',
    );
    env.setCollection(Promise.resolve(collection));
    await expect(env.host.note(review, { ...groupScope, collectionID: 123 })).rejects.toThrow(
      'Collection is no longer available',
    );
    await expect(
      env.host.note(review, scope('trash', 'group:7/@trash', { libraryID: group.libraryID })),
    ).rejects.toThrow('Trash');
    expect([...env.notes]).toEqual([]);
  });

  it('rechecks live permissions after collection resolution and for All libraries', async () => {
    const env = fixture();
    const saving = env.host.note(review, groupScope);
    env.libraries.set(group.libraryID, { ...group, editable: false });
    await expect(saving).rejects.toThrow('Library is read-only');
    env.libraries.set(personal.libraryID, { ...personal, archived: true });
    await expect(env.host.note(review, all)).rejects.toThrow('Library is read-only');
    expect([...env.notes]).toEqual([]);
  });

  it('writes the accepted export to the picker path and leaves it untouched on cancellation', async () => {
    const { host, dialog, writes } = fixture();
    dialog.result = 1;
    await expect(host.save(review, 'markdown', 'Cancelled')).resolves.toBe(false);
    expect([...writes]).toEqual([]);
    expect(dialog).toMatchObject({
      shown: '保存综述',
      name: 'Reading-综述.md',
      extension: 'md',
      filter: '*.md',
    });

    dialog.result = 2;
    const csv =
      '\uFEFF分组,文献\r\nLater,Group paper\r\nLater,Personal paper\r\nLater,No item key\r\n';
    await expect(host.save(review, 'csv', csv)).resolves.toBe(true);
    expect(dialog).toMatchObject({ name: 'Reading-综述.csv', extension: 'csv', filter: '*.csv' });
    expect([...writes]).toEqual([['/tmp/native-picked.csv', csv]]);
    for (const [format, extension, content] of [
      ['latex', 'tex', String.raw`\cite{a_b} & 50\% \\`],
      ['typst', 'typ', '#table(columns: 1, [@a_b])\n'],
      ['markdown', 'md', '| 文献 |\n| :--- |\n| [@a_b] |'],
    ] as const) {
      await expect(host.save(review, format, content)).resolves.toBe(true);
      expect(dialog).toMatchObject({
        name: `Reading-综述.${extension}`,
        extension,
        filter: `*.${extension}`,
      });
      expect(writes.get('/tmp/native-picked.csv')).toBe(content);
    }
  });
});
