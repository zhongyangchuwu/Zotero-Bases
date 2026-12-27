// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LibraryScope, Property, Row, WorkspaceHost } from '../src/contracts';
import { writeProperty } from '../src/extra';
import type { Language } from '../src/i18n';
import type { InspectorDetails, InspectorHost, InspectorSection } from '../src/inspector-native';
import { createInspector } from '../src/inspector';

const row: Row = {
  id: 1,
  libraryID: 10,
  collectionIDs: [20],
  title: 'An article',
  creators: '',
  year: '2024',
  source: '',
  type: 'Journal Article',
  itemType: 'journalArticle',
  writable: true,
  filesWritable: true,
  tags: ['reading'],
  pdf: true,
  added: '',
  extra: 'Citation Key: KeepMe\nMemo: Original\nMethods: Old; Survey\nState: Reading\n',
};
const properties: readonly Property[] = [
  { key: 'Memo', type: 'text' },
  { key: 'Score', type: 'number' },
  { key: 'Reviewed', type: 'checkbox' },
  { key: 'State', type: 'single-select', options: ['Reading', 'Done'] },
  { key: 'Methods', type: 'multi-select', options: ['Survey', 'Simulation'] },
  { key: 'Impact', type: 'rating' },
  { key: 'Repository', type: 'url' },
  { key: 'ReadOn', type: 'date' },
];
const scope = (
  collectionID: number,
  libraryID: number,
  name: string,
  writable = true,
): LibraryScope => ({
  id: `${libraryID === 10 ? 'user' : 'group:7'}/KEY${collectionID}`,
  label: `Library / ${name}`,
  name,
  kind: 'collection',
  libraryID,
  collectionID,
  writable,
  filesWritable: writable,
  count: 0,
});
const scopes = [
  scope(20, 10, 'Project'),
  scope(21, 10, 'Archive'),
  scope(22, 11, 'Foreign'),
  scope(23, 10, 'Locked', false),
];
const articleType = { id: 1, label: 'Journal Article' };
const bookType = { id: 2, label: 'Book' };
const author = { firstName: 'Ada', lastName: 'Lovelace', creatorTypeID: 1, fieldMode: 0 };
const group = { firstName: '', lastName: 'Research Group', creatorTypeID: 2, fieldMode: 1 };
const abstract =
  'First paragraph\n\nFull last paragraph, even when the preview would have been truncated.';
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function fixture(language: Language = 'en') {
  let info: Extract<InspectorDetails, { section: 'info' }> = {
    section: 'info',
    writable: true,
    filesWritable: true,
    type: 1,
    types: [articleType, bookType],
    creators: [author, group],
    fields: [
      { key: 'title', label: 'Title', value: 'Native title', editable: true },
      { key: 'abstractNote', label: 'Abstract', value: abstract, editable: true },
      { key: 'DOI', label: 'DOI', value: '10.1000/old', editable: true },
    ],
    roles: [
      { id: 1, label: 'Author' },
      { id: 2, label: 'Editor' },
    ],
  };
  let notes: Extract<InspectorDetails, { section: 'notes' }> = {
    section: 'notes',
    writable: true,
    filesWritable: true,
    notes: [
      {
        id: 41,
        title: 'Research note',
        preview: 'Markup is not interpreted: <img src=example>',
        writable: true,
      },
    ],
  };
  let attachments: Extract<InspectorDetails, { section: 'attachments' }> = {
    section: 'attachments',
    writable: true,
    filesWritable: true,
    attachments: [
      {
        id: 30,
        title: 'Main PDF',
        detail: 'article.pdf',
        kind: 'pdf',
        writable: true,
        filesWritable: true,
      },
      {
        id: 31,
        title: 'Web appendix',
        detail: 'https://example.org/',
        kind: 'link',
        writable: true,
        filesWritable: false,
      },
    ],
  };
  const native = {
    read: vi.fn<InspectorHost['read']>(async (id, section) =>
      section === 'notes'
        ? notes
        : section === 'attachments'
          ? attachments
          : id === 1
            ? info
            : {
                ...info,
                fields: [{ key: 'title', label: 'Title', value: `Item ${id}`, editable: true }],
              },
    ),
    setField: vi.fn<InspectorHost['setField']>(async (_id, key, value) => {
      info = {
        ...info,
        fields: info.fields.map((field) => (field.key === key ? { ...field, value } : field)),
      };
    }),
    changeType: vi.fn<InspectorHost['changeType']>(async (_id, next, _language, confirm) => {
      if (!confirm(['DOI'])) return false;
      info = { ...info, type: next, fields: info.fields.filter(({ key }) => key !== 'DOI') };
      return true;
    }),
    setCreators: vi.fn<InspectorHost['setCreators']>(async (_id, expected, value) => {
      if (JSON.stringify(expected) !== JSON.stringify(info.creators)) throw new Error('stale');
      info = { ...info, creators: value };
    }),
    newNote: vi.fn<InspectorHost['newNote']>(async () => undefined),
    openNote: vi.fn<InspectorHost['openNote']>(async () => undefined),
    trashNote: vi.fn<InspectorHost['trashNote']>(async (_id, noteID) => {
      notes = { ...notes, notes: notes.notes.filter(({ id }) => id !== noteID) };
    }),
    addAttachment: vi.fn<InspectorHost['addAttachment']>(async () => ({
      changed: 1,
      skipped: 1,
      readOnly: 0,
    })),
    openAttachment: vi.fn<InspectorHost['openAttachment']>(async () => undefined),
    showFile: vi.fn<InspectorHost['showFile']>(async () => undefined),
    renameFile: vi.fn<InspectorHost['renameFile']>(async (_id, attachmentID) => {
      attachments = {
        ...attachments,
        attachments: attachments.attachments.map((entry) =>
          entry.id === attachmentID ? { ...entry, detail: 'Renamed.pdf' } : entry,
        ),
      };
    }),
    trashAttachment: vi.fn<InspectorHost['trashAttachment']>(async (_id, attachmentID) => {
      attachments = {
        ...attachments,
        attachments: attachments.attachments.filter(({ id }) => id !== attachmentID),
      };
    }),
    openLink: vi.fn<InspectorHost['openLink']>(),
  } satisfies InspectorHost;
  let entry = row;
  const host = {
    inspector: native,
    settings: () => ({ properties, views: [], active: '' }),
    change: async () => ({ changed: 0, skipped: 0 }),
    scopes: () => scopes,
    initialScope: () => 'all',
    load: async () => ({ rows: [entry], tags: new Set(entry.tags) }),
    setProperty: vi.fn<WorkspaceHost['setProperty']>(async (_id, key, value) => {
      entry = {
        ...entry,
        extra: writeProperty(entry.extra, properties.find((prop) => prop.key === key)!, value),
      };
    }),
    changeTag: vi.fn<WorkspaceHost['changeTag']>(async (_id, tag, add) => {
      entry = {
        ...entry,
        tags: add ? [...new Set([...entry.tags, tag])] : entry.tags.filter((name) => name !== tag),
      };
    }),
    bulk: vi.fn<WorkspaceHost['bulk']>(async (_ids, change) => {
      if (change.kind === 'collection') {
        const id = scopes.find(({ id }) => id === change.scope)!.collectionID!;
        const ids = new Set(entry.collectionIDs);
        if (change.add) ids.add(id);
        else ids.delete(id);
        entry = { ...entry, collectionIDs: [...ids] };
      }
      return { changed: 1, skipped: 0, readOnly: 0 };
    }),
    suggestPropertyKey: () => undefined,
    openItem: vi.fn<WorkspaceHost['openItem']>(async () => undefined),
    subscribe: () => () => undefined,
  } satisfies WorkspaceHost;
  const root = document.createElement('aside');
  root.className = 'zb-inspector';
  document.body.append(root);
  const navigate = vi.fn();
  const error = vi.fn();
  const inspector = createInspector(root, { host, language, navigate, error });
  cleanups.push(inspector.dispose);
  const render = (row = entry, section?: InspectorSection) =>
    inspector.render(row, properties, scopes, section);
  const field = <T extends HTMLElement = HTMLInputElement>(name: string): T =>
    root.querySelector<T>(`[data-field="${name}"]`)!;
  const action = (name: string, parent: ParentNode = root) =>
    parent.querySelector<HTMLButtonElement>(`[data-action="${name}"]`)!;
  const tab = (name: InspectorSection) =>
    root.querySelector<HTMLButtonElement>(`[role="tab"][data-section="${name}"]`)!;
  const currentEntry = () => entry;
  const setInfo = (patch: Partial<typeof info>) => {
    info = { ...info, ...patch };
  };
  return {
    root,
    native,
    host,
    inspector,
    render,
    field,
    action,
    tab,
    navigate,
    error,
    currentEntry,
    setInfo,
  };
}

function key(control: HTMLElement, value: string, options?: KeyboardEventInit): void {
  control.dispatchEvent(
    new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: value, ...options }),
  );
}
function change(control: HTMLSelectElement | HTMLInputElement, value: string): void {
  control.value = value;
  control.dispatchEvent(new Event('change', { bubbles: true }));
}
async function flush(): Promise<void> {
  // Drain command, refresh, and keyed paint microtasks.
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((accept, fail) => {
    resolve = accept;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe('detail inspector', () => {
  it('keeps focused drafts and selection ranges during notifier refreshes and leaves unrelated fields live', async () => {
    const { render, root, field, native, setInfo } = fixture();
    render();
    await flush();
    const heading = root.querySelector<HTMLElement>('.zb-inspector-title')!;
    expect(heading.title).toBe('Native title');
    const title = field('title');
    const body = root.querySelector<HTMLElement>('[role="tabpanel"]')!;
    expect(title.namespaceURI).toBe('http://www.w3.org/1999/xhtml');
    expect(field<HTMLTextAreaElement>('abstractNote').value).toBe(abstract);
    title.focus();
    title.value = 'Working draft';
    title.setSelectionRange(2, 7);
    body.scrollTop = 44;
    setInfo({
      fields: [
        { key: 'title', label: 'Title', value: 'External title', editable: true },
        { key: 'abstractNote', label: 'Abstract', value: 'A new abstract', editable: true },
      ],
    });
    render();
    await flush();
    expect(heading.title).toBe('External title');
    expect(document.activeElement).toBe(title);
    expect(title.value).toBe('Working draft');
    expect([title.selectionStart, title.selectionEnd]).toEqual([2, 7]);
    expect(body.scrollTop).toBe(44);
    expect(field<HTMLTextAreaElement>('abstractNote').value).toBe('A new abstract');
    key(title, 'Escape');
    await flush();
    expect(native.setField).not.toHaveBeenCalled();
    expect(field('title').value).toBe('External title');
    const abstractInput = field<HTMLTextAreaElement>('abstractNote');
    abstractInput.focus();
    abstractInput.value = 'Line one\nLine two';
    key(abstractInput, 'Enter', { shiftKey: true });
    expect(native.setField).not.toHaveBeenCalled();
    key(abstractInput, 'Enter');
    abstractInput.blur();
    await flush();
    expect(native.setField).toHaveBeenCalledExactlyOnceWith(
      1,
      'abstractNote',
      'Line one\nLine two',
    );
  });

  it('restores the last saved value after overlapping rejected writes without erasing a newer draft', async () => {
    const { render, field, native, error } = fixture();
    const first = deferred<void>();
    const second = deferred<void>();
    native.setField
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);
    render();
    await flush();
    const title = field('title');
    title.focus();
    title.value = 'Rejected first';
    key(title, 'Enter');
    title.value = 'Rejected second';
    key(title, 'Enter');
    first.reject(new Error('First rejected'));
    await flush();
    expect(title.value).toBe('Rejected second');
    second.reject(new Error('Second rejected'));
    await flush();
    expect(title.value).toBe('Native title');
    expect(document.activeElement).toBe(title);
    expect(error).toHaveBeenCalledTimes(2);
  });

  it('preserves section scroll, ignores late detail promises, and discards errors for an old selection', async () => {
    const { render, root, tab, field, action, native, error } = fixture();
    render();
    await flush();
    const body = root.querySelector<HTMLElement>('[role="tabpanel"]')!;
    body.scrollTop = 52;
    tab('info').focus();
    key(tab('info'), 'ArrowRight');
    await flush();
    expect(document.activeElement).toBe(tab('notes'));
    expect(body.dataset.section).toBe('notes');
    const save = deferred<unknown>();
    native.newNote.mockImplementationOnce(() => save.promise);
    action('new-note').click();
    tab('info').click();
    await flush();
    expect(body.scrollTop).toBe(52);
    const stale = deferred<InspectorDetails>();
    native.read.mockImplementationOnce(() => stale.promise);
    render(row, 'attachments');
    render({ ...row, id: 2, title: 'Second item' });
    await flush();
    expect(field('title').value).toBe('Item 2');
    stale.resolve({ section: 'attachments', writable: true, filesWritable: true, attachments: [] });
    save.reject(new Error('Old command failed'));
    await flush();
    expect(field('title').value).toBe('Item 2');
    expect(error).not.toHaveBeenCalled();
    expect(root.querySelector('[data-action="add-attachment"]')).toBeNull();
  });

  it('edits all custom property types without disturbing reserved Extra lines', async () => {
    const { render, field, currentEntry } = fixture();
    render();
    await flush();
    const memo = field('property:Memo');
    memo.focus();
    memo.value = 'Read next chapter';
    memo.blur();
    const score = field('property:Score');
    score.focus();
    score.value = '-0.25';
    key(score, 'Enter');
    field('property:Reviewed').click();
    change(field<HTMLSelectElement>('property:State'), 'Done');
    change(field<HTMLSelectElement>('property:Impact'), '4');
    const methods = field<HTMLElement>('property:Methods');
    const old = Array.from(methods.querySelectorAll('label')).find(
      (label) => label.textContent === 'Old',
    )!;
    old.querySelector('input')!.click();
    const simulation = Array.from(methods.querySelectorAll('label')).find(
      (label) => label.textContent === 'Simulation',
    )!;
    simulation.querySelector('input')!.click();
    const repository = field('property:Repository');
    repository.focus();
    repository.value = 'https://example.org/project';
    key(repository, 'Enter');
    const date = field('property:ReadOn');
    date.focus();
    date.value = '2026-12-26';
    key(date, 'Enter');
    await flush();
    expect(currentEntry().extra.split('\n')).toEqual(
      expect.arrayContaining([
        'Citation Key: KeepMe',
        'Memo: Read next chapter',
        'Score: -0.25',
        'Reviewed: true',
        'State: Done',
        'Methods: Survey; Simulation',
        'Impact: 4',
        'Repository: https://example.org/project',
        'ReadOn: 2026-12-26',
      ]),
    );
    expect(currentEntry().extra).not.toContain('Methods: Old');
  });

  it('changes type only with confirmation and adds, reorders, edits and removes native creators', async () => {
    const { render, root, field, action } = fixture();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render();
    await flush();
    change(field<HTMLSelectElement>('itemType'), '2');
    await flush();
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('DOI'));
    expect(field('itemType').value).toBe('1');
    expect(field('DOI')).not.toBeNull();
    confirm.mockReturnValue(true);
    change(field<HTMLSelectElement>('itemType'), '2');
    await flush();
    expect(field('itemType').value).toBe('2');
    expect(field('DOI')).toBeNull();
    action('add-creator').click();
    change(field<HTMLSelectElement>('newCreatorMode'), '1');
    field('newCreatorLastName').value = 'Collective';
    change(field<HTMLSelectElement>('newCreatorType'), '2');
    key(field('newCreatorLastName'), 'Enter');
    await flush();
    const creatorNames = () =>
      Array.from(
        root.querySelectorAll<HTMLInputElement>('[data-field="creatorLastName"]'),
        ({ value }) => value,
      );
    expect(creatorNames()).toEqual(['Lovelace', 'Research Group', 'Collective']);
    const rows = () => root.querySelectorAll('.zb-inspector-creator');
    action('creator-up', rows()[2]).click();
    await flush();
    expect(creatorNames()).toEqual(['Lovelace', 'Collective', 'Research Group']);
    const last = rows()[1]!.querySelector<HTMLInputElement>('[data-field="creatorLastName"]')!;
    last.focus();
    last.value = 'Renamed collective';
    last.blur();
    await flush();
    expect(creatorNames()).toEqual(['Lovelace', 'Renamed collective', 'Research Group']);
    action('remove-creator', rows()[0]).click();
    await flush();
    expect(creatorNames()).toEqual(['Renamed collective', 'Research Group']);
  });

  it('updates tags and collection membership with stable same-library scope IDs', async () => {
    const { render, native, host, field, action, navigate, currentEntry } = fixture();
    render();
    await flush();
    const tag = field('tag');
    tag.focus();
    tag.value = 'topic/reading';
    key(tag, 'Enter');
    action('remove-tag').click();
    const collection = field<HTMLSelectElement>('collection');
    expect(Array.from(collection.options, ({ value }) => value)).toEqual(['', scopes[1]!.id]);
    action('jump-collection').click();
    expect(navigate).toHaveBeenCalledWith(scopes[0]!.id);
    change(collection, scopes[1]!.id);
    action('remove-collection').click();
    await flush();
    expect(host.bulk).toHaveBeenCalledWith([1], {
      kind: 'collection',
      scope: scopes[1]!.id,
      add: true,
    });
    expect(currentEntry().collectionIDs).toEqual([21]);
    expect(currentEntry().tags).toEqual(['topic/reading']);
    expect(native.setField).not.toHaveBeenCalled();
    render();
    await flush();
    expect(action('jump-collection').textContent).toBe('Archive');
    expect(tag.isConnected).toBe(true);
  });

  it('uses specific child IDs, keeps linked URLs distinct, and handles partial attachment success', async () => {
    const { render, root, tab, native, action } = fixture();
    render(row, 'notes');
    await flush();
    expect(root.textContent).toContain('<img src=example>');
    expect(root.querySelector('img')).toBeNull();
    action('open-note').click();
    action('new-note').click();
    action('trash-note').click();
    await flush();
    expect(native.openNote).toHaveBeenCalledWith(1, 41);
    expect(native.newNote).toHaveBeenCalledWith(1);
    expect(root.textContent).not.toContain('Research note');
    tab('attachments').click();
    await flush();
    const pdf = root.querySelector('[data-child-id="30"]')!;
    const link = root.querySelector('[data-child-id="31"]')!;
    expect(action('show-file', link)).toBeNull();
    expect(action('rename-file', link)).toBeNull();
    action('open-attachment', link).click();
    action('show-file', pdf).click();
    action('rename-file', pdf).click();
    action('add-attachment').click();
    await flush();
    expect(native.openAttachment).toHaveBeenCalledWith(1, 31);
    expect(native.showFile).toHaveBeenCalledWith(1, 30);
    expect(root.textContent).toContain('Renamed.pdf');
    expect(root.querySelector('[role="status"]')!.textContent).toContain('Added 1 · Skipped 1');
  });

  it('offers readonly viewing and safe localization for trash and never reads nonregular metadata', async () => {
    const { render, root, field, tab, host, native, action } = fixture('zh-CN');
    render({ ...row, writable: false, filesWritable: false });
    await flush();
    expect(tab('info').textContent).toBe('信息');
    expect(root.querySelector('input, textarea, select')).toBeNull();
    expect(field<HTMLElement>('title').textContent).toBe('Native title');
    render({ ...row, filesWritable: false }, 'attachments');
    await flush();
    expect(action('add-attachment')).toBeNull();
    expect(action('rename-file')).toBeNull();
    expect(action('trash-attachment', root.querySelector('[data-child-id="31"]')!)).not.toBeNull();
    expect(action('show-file')).not.toBeNull();
    render({ ...row, deleted: true, writable: false }, 'notes');
    await flush();
    expect(action('new-note')).toBeNull();
    expect(action('trash-note')).toBeNull();
    const before = native.read.mock.calls.length;
    render({ ...row, id: 42, deleted: true, writable: false, itemType: 'note', type: '笔记' });
    await flush();
    expect(native.read).toHaveBeenCalledTimes(before);
    expect(root.querySelector<HTMLElement>('[role="tablist"]')!.hidden).toBe(true);
    action('locate-item').click();
    expect(host.openItem).toHaveBeenCalledWith(42, false);
  });
});
