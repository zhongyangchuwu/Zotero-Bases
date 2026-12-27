import type { Prefs } from './config';
import type { BulkResult, Catalog, LibraryScope, Row, WorkspaceHost } from './contracts';

const PREF = 'extensions.zotero-bases.triage.v1';

type Mark = 'processed' | 'skipped' | 'trashed';
interface Entry {
  key: string;
  mark?: Mark;
}
type Reversal =
  | { kind: 'tag'; tag: string }
  | { kind: 'move'; added?: string; removed?: string }
  | { kind: 'trash'; scope: string };
interface Decision {
  index: number;
  before?: Mark;
  reversal?: Reversal;
}
interface Snapshot {
  scope: string;
  entries: Entry[];
  cursor: number;
  last?: Decision;
}

export interface TriageStore {
  read(): Snapshot | undefined;
  write(snapshot: Snapshot | undefined): void;
}

function validMark(value: unknown): boolean {
  return value === undefined || value === 'processed' || value === 'skipped' || value === 'trashed';
}

function validDecision(last: Decision, entries: Entry[]): boolean {
  if (
    !last ||
    !Number.isInteger(last.index) ||
    !entries[last.index]?.mark ||
    !validMark(last.before)
  )
    return false;
  const change = last.reversal;
  if (change === undefined) return true;
  if (change?.kind === 'trash')
    return entries[last.index]!.mark === 'trashed' && typeof change.scope === 'string';
  if (change?.kind === 'tag') return typeof change.tag === 'string' && !!change.tag;
  return (
    change?.kind === 'move' &&
    !!(change.added || change.removed) &&
    (change.added === undefined || typeof change.added === 'string') &&
    (change.removed === undefined || typeof change.removed === 'string')
  );
}

export function createTriageStore(prefs: Pick<Prefs, 'get' | 'set'>): TriageStore {
  return {
    read() {
      const raw = prefs.get(PREF, true);
      if (!raw || typeof raw !== 'string') return;
      let state: Snapshot;
      try {
        state = JSON.parse(raw);
      } catch {
        return;
      }
      if (!state || typeof state.scope !== 'string' || !Array.isArray(state.entries)) return;
      const { cursor, entries, last } = state;
      if (!entries.length || !Number.isInteger(cursor) || cursor < 0 || cursor > entries.length)
        return;
      const seen = new Set<string>();
      for (const entry of entries) {
        if (
          !entry ||
          typeof entry.key !== 'string' ||
          !entry.key ||
          seen.has(entry.key) ||
          !validMark(entry.mark)
        )
          return;
        seen.add(entry.key);
      }
      if (last !== undefined && !validDecision(last, entries)) delete state.last;
      return state;
    },
    write(snapshot) {
      prefs.set(PREF, snapshot ? JSON.stringify(snapshot) : '', true);
    },
  };
}

// A local item ID alone can be reused after a library restore. Native keys are library-scoped.
function identity(row: Row): string {
  return row.itemKey ? `${row.libraryID}/${row.itemKey}` : `#${row.id}`;
}

function requireSuccess(result: BulkResult): boolean {
  if (result.skipped) throw new Error('Item unavailable');
  return result.changed === 1;
}

/** Only the order, decisions and the exact inverse of the last action survive a restart.
 * Rows are rebound from the live all-libraries catalog, not the original collection:
 * moving a paper must not change the queue or make the move impossible to undo. */
export class TriageQueue {
  private state: Snapshot | undefined;
  private catalog?: Catalog;
  private readonly rows = new Map<string, Row>();

  constructor(private readonly store: TriageStore) {
    this.state = store.read();
  }

  get position() {
    const state = this.state;
    if (!state) return;
    const total = state.entries.length;
    return { current: Math.min(state.cursor + 1, total), total, done: state.cursor === total };
  }

  get counts() {
    let processed = 0;
    let skipped = 0;
    let unavailable = 0;
    for (const entry of this.state!.entries) {
      if (entry.mark === 'skipped') skipped++;
      else if (entry.mark) processed++;
      else if (!this.rows.has(entry.key)) unavailable++;
    }
    return { processed, skipped, unavailable };
  }

  get current() {
    const entry = this.state?.entries[this.state.cursor];
    return entry && entry.mark !== 'trashed' ? this.rows.get(entry.key) : undefined;
  }

  get mark() {
    return this.state?.entries[this.state.cursor]?.mark;
  }

  get canUndo() {
    return !!this.state?.last;
  }

  get source() {
    return this.state?.scope;
  }

  start(scope: string, rows: readonly Row[]): boolean {
    if (this.state) return true;
    const entries: Entry[] = [];
    for (const row of rows) if (!row.deleted) entries.push({ key: identity(row) });
    if (!entries.length) return false;
    const state = { scope, entries, cursor: 0 };
    this.store.write(state);
    this.state = state;
    return true;
  }

  leave(reset: boolean) {
    if (reset) {
      this.store.write(undefined);
      this.state = undefined;
    }
    this.catalog = undefined;
    this.rows.clear();
  }

  sync(catalog: Catalog) {
    if (catalog !== this.catalog) {
      this.catalog = catalog;
      this.rows.clear();
      for (const row of catalog.rows) if (!row.deleted) this.rows.set(identity(row), row);
    }
    const state = this.state!;
    if (state.cursor < state.entries.length && !this.current) {
      this.seekPending();
      this.store.write(state);
    }
  }

  private seekPending() {
    const state = this.state!;
    const { entries, cursor } = state;
    // Arrow navigation can leave untouched papers before the current one.
    for (let offset = 1; offset <= entries.length; offset++) {
      const index = (cursor + offset) % entries.length;
      const entry = entries[index]!;
      if (!entry.mark && this.rows.has(entry.key)) {
        state.cursor = index;
        return;
      }
    }
    state.cursor = entries.length;
  }

  adjacent(step: -1 | 1, skippedOnly = false, from = this.state!.cursor): number | undefined {
    const { entries } = this.state!;
    for (let i = from + step; i >= 0 && i < entries.length; i += step) {
      const entry = entries[i]!;
      if (entry.mark === 'trashed' || (skippedOnly && entry.mark !== 'skipped')) continue;
      if (this.rows.has(entry.key)) return i;
    }
  }

  visit(index: number) {
    const state = this.state!;
    state.cursor = index;
    this.store.write(state);
  }

  decide(mark: Mark, reversal?: Reversal) {
    const state = this.state!;
    const entry = state.entries[state.cursor]!;
    state.last = { index: state.cursor, before: entry.mark, reversal };
    const revisiting = entry.mark === 'skipped';
    entry.mark = mark;
    const next = revisiting ? this.adjacent(1, true) : undefined;
    if (next !== undefined) state.cursor = next;
    else this.seekPending();
    this.store.write(state);
  }

  async tag(host: WorkspaceHost, value: string) {
    const row = this.current!;
    const tag = value.trim().normalize('NFC');
    const changed = requireSuccess(await host.bulk([row.id], { kind: 'tag', tag, add: true }));
    this.decide('processed', changed ? { kind: 'tag', tag } : undefined);
  }

  async move(host: WorkspaceHost, destination: LibraryScope) {
    const row = this.current!;
    const source = this.catalog?.navigation?.find((scope) => scope.id === this.source);
    const removed =
      source?.kind === 'collection' && row.collectionIDs?.includes(source.collectionID!)
        ? source.id
        : undefined;
    const added = row.collectionIDs?.includes(destination.collectionID!)
      ? undefined
      : destination.id;
    const changed = requireSuccess(
      await host.bulk([row.id], {
        kind: 'collection',
        scope: destination.id,
        add: true,
        removeFrom: removed,
      }),
    );
    // A pre-existing destination is not ours to remove. Undo only changed memberships.
    this.decide(
      'processed',
      changed && (added || removed) ? { kind: 'move', added, removed } : undefined,
    );
  }

  async trash(host: WorkspaceHost) {
    const row = this.current!;
    const trash = this.catalog?.navigation?.find(
      (scope) => scope.kind === 'trash' && scope.libraryID === row.libraryID,
    );
    if (!trash || !host.lifecycle || !requireSuccess(await host.lifecycle.trash([row.id])))
      throw new Error('Could not move item to trash');
    this.decide('trashed', { kind: 'trash', scope: trash.id });
  }

  async undo(host: WorkspaceHost) {
    const state = this.state!;
    const { index, before, reversal } = state.last!;
    const entry = state.entries[index]!;
    if (reversal?.kind === 'trash') {
      const trash = this.catalog?.navigation?.find((scope) => scope.id === reversal.scope);
      if (!trash || !host.lifecycle) throw new Error('Trash unavailable');
      const catalog = await host.load(trash.id, { incremental: true });
      const row = catalog.rows.find((candidate) => identity(candidate) === entry.key);
      if (!row || !requireSuccess(await host.lifecycle.restore([row.id], trash)))
        throw new Error('Could not restore item');
    } else if (reversal) {
      const row = this.rows.get(entry.key);
      if (!row) throw new Error('Item unavailable');
      requireSuccess(
        await host.bulk(
          [row.id],
          reversal.kind === 'tag'
            ? { kind: 'tag', tag: reversal.tag, add: false }
            : {
                kind: 'collection',
                scope: reversal.removed ?? reversal.added!,
                add: !!reversal.removed,
                removeFrom: reversal.removed ? reversal.added : undefined,
              },
        ),
      );
    }
    entry.mark = before;
    state.cursor = index;
    delete state.last;
    this.store.write(state);
  }
}
