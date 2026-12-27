import type { Prefs } from './config';
import type { LibraryScope } from './contracts';
import type { ZoteroData } from './data';
import { messages } from './i18n';
import { libraryScopeID, libraryWritable } from './library-index';
import { betterBibTeXLookup } from './review-citekeys';
import { reviewNote, type ReviewData, type ReviewFormat } from './review-export';
import { createReviewStore, type ReviewStore } from './review-preferences';

export interface ReviewHost {
  readonly store: ReviewStore;
  readonly lookup?: (id: number) => string | undefined;
  save(data: ReviewData, format: ReviewFormat, content: string): Promise<boolean>;
  note(data: ReviewData, scope: LibraryScope): Promise<number>;
}

interface SavePicker {
  readonly modeSave: number;
  readonly returnCancel: number;
  readonly file: string;
  defaultString: string;
  defaultExtension: string;
  init(owner: Window, title: string, mode: number): void;
  appendFilter(title: string, filter: string): void;
  show(): Promise<number>;
}

type ChromeWindow = Window & {
  ChromeUtils: { importESModule(uri: string): { FilePicker: new () => SavePicker } };
  IOUtils: { writeUTF8(path: string, text: string): Promise<number> };
};

export type ReviewZotero = ZoteroData & {
  readonly Prefs: Pick<Prefs, 'get' | 'set'>;
  readonly BetterBibTeX?: unknown;
  readonly Item: new (type: 'note') => {
    libraryID: number;
    setNote(html: string): void;
    addToCollection(id: number): void;
    saveTx(options: { skipSelect: true }): Promise<number | false>;
  };
};

const formats = {
  markdown: { extension: 'md', filter: 'Markdown' },
  latex: { extension: 'tex', filter: 'LaTeX' },
  typst: { extension: 'typ', filter: 'Typst' },
  csv: { extension: 'csv', filter: 'CSV' },
} as const;

const labels = {
  save: ['Save review', '保存综述'],
  review: ['Review', '综述'],
} as const;

function filename(title: string, fallback: string, extension: string): string {
  let name = title
    .trim()
    .replace(/[<>:"/\\|?*\p{Cc}]/gu, '-')
    .slice(0, 80);
  name = name.replace(/[\uD800-\uDBFF]$/u, '').replace(/^\.+|[. ]+$/gu, '');
  if (/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/iu.test(name)) name = `_${name}`;
  return `${name || fallback}.${extension}`;
}

export function createReviewHost(zotero: ReviewZotero, owner: Window): ReviewHost {
  const chrome = owner as ChromeWindow;

  function writableLibrary(id: number) {
    const library = zotero.Libraries.get(id);
    if (
      !library ||
      (library.libraryType !== 'group' &&
        (library.libraryType !== 'user' || id !== zotero.Libraries.userLibraryID))
    ) {
      throw new Error('Library is no longer available');
    }
    if (!libraryWritable(library)) throw new Error('Library is read-only');
    return library;
  }

  return {
    store: createReviewStore(zotero.Prefs),
    get lookup() {
      try {
        return betterBibTeXLookup(zotero.BetterBibTeX);
      } catch {
        // The optional extension's global can disappear during shutdown.
        return undefined;
      }
    },
    async save(data, format, content) {
      const text = messages(labels, data.language);
      const { extension, filter } = formats[format];
      const { FilePicker } = chrome.ChromeUtils.importESModule(
        'chrome://zotero/content/modules/filePicker.mjs',
      );
      const picker = new FilePicker();
      picker.init(owner, text('save'), picker.modeSave);
      picker.defaultString = filename(data.title, text('review'), extension);
      picker.defaultExtension = extension;
      picker.appendFilter(filter, `*.${extension}`);
      if ((await picker.show()) === picker.returnCancel) return false;
      await chrome.IOUtils.writeUTF8(picker.file, content);
      return true;
    },

    async note(data, scope) {
      if (scope.kind === 'trash') throw new Error('Cannot create a review note in Trash');
      const userID = zotero.Libraries.userLibraryID;
      const libraryID = scope.kind === 'all' ? userID : scope.libraryID;
      if (libraryID === undefined) throw new Error('Invalid note destination');
      const root = libraryScopeID(writableLibrary(libraryID));
      let collectionID: number | undefined;
      if (scope.kind === 'collection') {
        if (!scope.id.startsWith(`${root}/`)) throw new Error('Invalid note destination');
        const key = scope.id.slice(root.length + 1);
        if (!/^[a-zA-Z0-9]+$/u.test(key)) throw new Error('Invalid note destination');
        const collection = await zotero.Collections.getByLibraryAndKeyAsync(libraryID, key);
        if (
          !collection ||
          collection.deleted ||
          collection.id !== scope.collectionID ||
          collection.libraryID !== libraryID ||
          collection.key !== key
        ) {
          throw new Error('Collection is no longer available');
        }
        writableLibrary(libraryID);
        collectionID = collection.id;
      } else {
        const expected =
          scope.kind === 'all' ? 'all' : scope.kind === 'unfiled' ? `${root}/@unfiled` : root;
        if (scope.id !== expected) throw new Error('Invalid note destination');
      }

      const html = reviewNote(data, (row) => {
        if (!row.itemKey || row.libraryID === undefined) return '';
        if (row.libraryID === userID) return `zotero://select/library/items/${row.itemKey}`;
        const library = zotero.Libraries.get(row.libraryID);
        if (library && library.libraryType === 'group') {
          return `zotero://select/groups/${library.libraryTypeID}/items/${row.itemKey}`;
        }
        return '';
      });
      const note = new zotero.Item('note');
      note.libraryID = libraryID;
      note.setNote(html);
      if (collectionID !== undefined) note.addToCollection(collectionID);
      const id = await note.saveTx({ skipSelect: true });
      if (id === false) throw new Error('Could not save the review note');
      return id;
    },
  };
}
