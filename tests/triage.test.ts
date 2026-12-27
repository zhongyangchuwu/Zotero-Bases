import { describe, expect, it } from 'vitest';
import type { Catalog, Row } from '../src/contracts';
import { createTriageStore, TriageQueue } from '../src/triage';
import { preferences } from './settings-fixture';

function paper(id: number, libraryID = 1): Row {
  return {
    id,
    libraryID,
    itemKey: `KEY${id}`,
    title: `Private paper ${id}`,
    extra: 'Citation Key: private',
    pdf: true,
    type: 'journalArticle',
    writable: true,
    creators: '',
    source: '',
    year: '',
    added: '',
    tags: [],
  };
}
function catalog(rows: Row[]): Catalog {
  return { rows, tags: new Set() };
}

describe('local triage snapshots', () => {
  it('restores 5/15 in a new session, ignores new matches, and bypasses a missing sixth paper', () => {
    const { prefs, values } = preferences();
    const rows = Array.from({ length: 15 }, (_, i) => paper(i + 1));
    const queue = new TriageQueue(createTriageStore(prefs));
    queue.start('user/inbox', rows);
    queue.sync(catalog(rows));
    queue.decide('processed');
    queue.decide('skipped');
    queue.decide('processed');
    queue.decide('processed');
    expect(values.size).toBe(1);
    const [name, snapshot] = values.entries().next().value!;
    expect(name).toMatch(/^extensions\.zotero-bases\./);
    expect(snapshot).not.toMatch(/Private paper|Citation Key/);
    const restored = new TriageQueue(createTriageStore(prefs));
    restored.sync(catalog([...rows, paper(16)].reverse()));
    expect(restored.source).toBe('user/inbox');
    expect(restored.current?.id).toBe(5);
    expect(restored.position).toEqual({ current: 5, total: 15, done: false });
    restored.sync(catalog(rows.filter(({ id }) => id !== 6)));
    restored.decide('processed');
    expect(restored.current?.id).toBe(7);
    expect(restored.counts).toEqual({ processed: 4, skipped: 1, unavailable: 1 });
    restored.visit(restored.adjacent(-1)!);
    expect(restored.current?.id).toBe(5);
    expect(restored.mark).toBe('processed');
    restored.leave(true);
    expect(new TriageQueue(createTriageStore(prefs)).position).toBeUndefined();
  });

  it('distinguishes identical item keys across libraries and never binds a deleted item by recycled ID', () => {
    const { prefs } = preferences();
    const queue = new TriageQueue(createTriageStore(prefs));
    const first = paper(1);
    const other = { ...paper(1, 2), id: 12 };
    queue.start('all', [first, other]);
    queue.sync(catalog([other, first]));
    expect(queue.current?.libraryID).toBe(1);
    queue.sync(catalog([{ ...first, itemKey: 'NEW' }, other]));
    expect(queue.current?.id).toBe(12);
    queue.sync(catalog([{ ...other, deleted: true }]));
    expect(queue.position?.done).toBe(true);
    expect(queue.current).toBeUndefined();
    expect(queue.adjacent(-1)).toBeUndefined();
  });

  it('wraps to untouched papers after browsing ahead, then reviews just the skipped papers in order', () => {
    const { prefs } = preferences();
    const queue = new TriageQueue(createTriageStore(prefs));
    const rows = [paper(1), paper(2), paper(3), paper(4)];
    queue.start('all', rows);
    queue.sync(catalog(rows));
    queue.visit(1);
    queue.decide('skipped');
    queue.decide('processed');
    queue.decide('skipped');
    expect(queue.current?.id).toBe(1);
    queue.decide('processed');
    expect(queue.position?.done).toBe(true);
    queue.visit(queue.adjacent(1, true, -1)!);
    expect(queue.current?.id).toBe(2);
    queue.decide('processed');
    expect(queue.current?.id).toBe(4);
    queue.decide('processed');
    expect(queue.position?.done).toBe(true);
    expect(queue.counts).toEqual({ processed: 4, skipped: 0, unavailable: 0 });
  });

  it('never starts a queue from an empty result or the recycle bin', () => {
    const { prefs, values } = preferences();
    const queue = new TriageQueue(createTriageStore(prefs));
    expect(queue.start('all', [])).toBe(false);
    expect(queue.start('user/@trash', [{ ...paper(1), deleted: true }])).toBe(false);
    expect(values.size).toBe(0);
  });

  it.each([
    '{',
    '{"scope":"all","cursor":2,"entries":[{"key":"1/A"}]}',
    '{"scope":"all","cursor":0,"entries":[{"key":"1/A"},{"key":"1/A"}]}',
    '{"scope":"all","cursor":0,"entries":[{"key":"1/A","mark":"unrecognized"}]}',
  ])('recovers from corrupt profile data without blocking a new queue: %s', (raw) => {
    const { prefs } = preferences();
    prefs.set('extensions.zotero-bases.triage.v1', raw, true);
    const store = createTriageStore(prefs);
    const queue = new TriageQueue(store);
    expect(queue.position).toBeUndefined();
    queue.start('all', [paper(1)]);
    const restored = new TriageQueue(store);
    restored.sync(catalog([paper(1)]));
    expect(restored.current?.id).toBe(1);
  });
});
