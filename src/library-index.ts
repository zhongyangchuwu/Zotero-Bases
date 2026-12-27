import {
  isBibliographicRow,
  type AttachmentKind,
  type Catalog,
  type LibraryScope,
  type Row,
} from './contracts';
import type { NativeCollection, NativeItem, NativeLibrary } from './data';

export function libraryScopeID(library: NativeLibrary): string {
  return library.libraryType === 'user' ? 'user' : `group:${library.libraryTypeID}`;
}

export function libraryWritable(library: NativeLibrary): boolean {
  return library.editable && !library.archived;
}

export function filesWritable(library: NativeLibrary): boolean {
  return libraryWritable(library) && library.filesEditable === true;
}

type ScopeNode = Omit<LibraryScope, 'count'>;
export type LibraryTopology = {
  readonly nodes: ReadonlyMap<string, ScopeNode>;
  readonly collections: ReadonlyMap<number, ScopeNode>;
  readonly roots: ReadonlyMap<number, string>;
  readonly names: ReadonlySet<string>;
};

export function libraryTopology(
  libraries: readonly NativeLibrary[],
  children: (libraryID: number) => readonly NativeCollection[],
): LibraryTopology {
  const nodes = new Map<string, ScopeNode>();
  const collections = new Map<number, ScopeNode>();
  const roots = new Map<number, string>();
  const names = new Set<string>();
  nodes.set('all', {
    id: 'all',
    kind: 'all',
    label: 'All libraries',
    name: 'All libraries',
    writable: false,
    filesWritable: false,
  });
  for (const library of libraries) {
    const { libraryID, name } = library;
    const root = libraryScopeID(library);
    roots.set(libraryID, root);
    const permissions = {
      libraryID,
      writable: libraryWritable(library),
      filesWritable: filesWritable(library),
    };
    nodes.set(root, { id: root, kind: 'library', label: name, name, ...permissions });
    // Zotero provides the collection tree in preorder and excludes trashed subtrees.
    for (const collection of children(libraryID)) {
      if (collection.deleted) continue;
      const parent = collection.parentID ? collections.get(collection.parentID) : undefined;
      if (collection.parentID && !parent) continue;
      const id = `${root}/${collection.key}`;
      const node: ScopeNode = {
        id,
        kind: 'collection',
        name: collection.name,
        label: `${parent?.label ?? name} / ${collection.name}`,
        parent: parent?.id ?? root,
        collectionID: collection.id,
        ...permissions,
      };
      nodes.set(id, node);
      collections.set(collection.id, node);
      names.add(collection.name);
    }
    for (const [kind, virtualName] of [
      ['unfiled', 'Unfiled Items'],
      ['trash', 'Trash'],
    ] as const) {
      const id = `${root}/@${kind}`;
      nodes.set(id, {
        id,
        kind,
        name: virtualName,
        label: `${name} / ${virtualName}`,
        parent: root,
        ...permissions,
      });
    }
  }
  return { nodes, collections, roots, names };
}

export function libraryNavigation(
  topology: LibraryTopology,
  chinese: boolean,
  count: (scope: string) => number,
): LibraryScope[] {
  return Array.from(topology.nodes.values(), (node) => {
    if (chinese) {
      const name =
        node.kind === 'all'
          ? '全部文库'
          : node.kind === 'unfiled'
            ? '未分类条目'
            : node.kind === 'trash'
              ? '回收站'
              : '';
      if (name) {
        const parent = node.parent && topology.nodes.get(node.parent);
        return {
          ...node,
          name,
          label: parent ? `${parent.label} / ${name}` : name,
          count: count(node.id),
        };
      }
    }
    return { ...node, count: count(node.id) };
  });
}

export type MainAttachment = { readonly item: NativeItem; readonly kind: AttachmentKind };

export type AttachmentRead = {
  readonly item: NativeItem;
  readonly lastRead: NativeItem['attachmentLastRead'];
  /** Native zero-based index; null means unread, undefined means not the selected PDF. */
  readonly pageIndex?: number | null;
  readonly annotations?: readonly number[];
};

export type LibraryRow = {
  readonly row: Row & { readonly libraryID: number };
  readonly parentID: NativeItem['parentID'];
  readonly inPublications?: boolean;
  readonly rawCollectionIDs: readonly number[];
  readonly children: readonly number[];
  readonly noteSources: ReadonlySet<number> | undefined;
  readonly reads: readonly AttachmentRead[];
  readonly attachment: MainAttachment | null;
};

export class LibraryIndex {
  private readonly entries = new Map<number, LibraryRow>();
  private readonly buckets = new Map<string, Map<number, Row>>();
  private readonly memberships = new Map<number, readonly string[]>();
  private readonly trashChildren = new Map<number, Set<number>>();
  readonly childParents = new Map<number, number>();
  readonly relatedNotes = new Map<number, Set<number>>();
  readonly reads = new Map<number, AttachmentRead>();

  constructor(private topology: LibraryTopology) {}

  get(id: number): LibraryRow | undefined {
    return this.entries.get(id);
  }

  values(): Iterable<LibraryRow> {
    return this.entries.values();
  }

  private withCollections(entry: LibraryRow): LibraryRow {
    const ids: number[] = [];
    const names = new Set<string>();
    for (const id of entry.rawCollectionIDs) {
      const collection = this.topology.collections.get(id);
      if (!collection || collection.libraryID !== entry.row.libraryID) continue;
      ids.push(id);
      names.add(collection.name);
    }
    const collections = Array.from(names).sort();
    const row = entry.row;
    if (
      row.collectionIDs?.length === ids.length &&
      row.collectionIDs.every((id, i) => ids[i] === id) &&
      row.collections?.length === collections.length &&
      row.collections.every((name, i) => collections[i] === name)
    )
      return entry;
    return { ...entry, row: { ...row, collectionIDs: ids, collections } };
  }

  private publish(id: number): void {
    const entry = this.entries.get(id);
    const scopes: string[] = [];
    if (entry) {
      const root = this.topology.roots.get(entry.row.libraryID)!;
      if (entry.row.deleted) {
        const parent = entry.parentID ? this.entries.get(entry.parentID) : undefined;
        if (!entry.parentID || (parent && !parent.row.deleted)) scopes.push(`${root}/@trash`);
      } else {
        scopes.push('all', root);
        for (const collectionID of entry.row.collectionIDs!) {
          scopes.push(this.topology.collections.get(collectionID)!.id);
        }
        if (!entry.row.collectionIDs!.length && !entry.inPublications)
          scopes.push(`${root}/@unfiled`);
      }
    }
    for (const scope of this.memberships.get(id) ?? []) {
      if (scopes.includes(scope)) continue;
      const bucket = this.buckets.get(scope)!;
      bucket.delete(id);
      if (!bucket.size) this.buckets.delete(scope);
    }
    // Project the combined count without mutating the underlying child count.
    const related = this.relatedNotes.get(id);
    const row =
      entry && related && isBibliographicRow(entry.row)
        ? { ...entry.row, notesCount: String(Number(entry.row.notesCount) + related.size) }
        : entry?.row;
    for (const scope of scopes) {
      let bucket = this.buckets.get(scope);
      if (!bucket) this.buckets.set(scope, (bucket = new Map()));
      bucket.set(id, row!);
    }
    if (scopes.length) this.memberships.set(id, scopes);
    else this.memberships.delete(id);
  }

  replace(
    ids: ReadonlySet<number>,
    replacements: readonly LibraryRow[],
    topology?: LibraryTopology,
  ): void {
    const affected = new Set<number>();
    const touch = (id: number) => {
      affected.add(id);
      for (const child of this.trashChildren.get(id) ?? []) affected.add(child);
    };
    for (const id of ids) {
      const old = this.entries.get(id);
      if (!old) continue;
      touch(id);
      this.entries.delete(id);
      if (old.parentID) {
        const siblings = this.trashChildren.get(old.parentID)!;
        siblings.delete(id);
        if (!siblings.size) this.trashChildren.delete(old.parentID);
      }
      for (const child of old.children) {
        if (this.childParents.get(child) === id) this.childParents.delete(child);
      }
      if (old.noteSources)
        for (const source of old.noteSources) {
          const notes = this.relatedNotes.get(source)!;
          notes.delete(id);
          if (!notes.size) this.relatedNotes.delete(source);
          affected.add(source);
        }
      for (const { item, annotations } of old.reads) {
        this.reads.delete(item.id);
        for (const annotation of annotations ?? []) {
          if (this.childParents.get(annotation) === item.id) this.childParents.delete(annotation);
        }
      }
    }
    if (topology) {
      this.topology = topology;
      for (const [id, old] of this.entries) {
        const updated = this.withCollections(old);
        if (updated === old) continue;
        this.entries.set(id, updated);
        affected.add(id);
      }
    }
    for (const entry of replacements) {
      const id = entry.row.id;
      touch(id);
      this.entries.set(id, this.withCollections(entry));
      if (entry.parentID) {
        let siblings = this.trashChildren.get(entry.parentID);
        if (!siblings) this.trashChildren.set(entry.parentID, (siblings = new Set()));
        siblings.add(id);
      }
      for (const child of entry.children) this.childParents.set(child, id);
      if (entry.noteSources)
        for (const source of entry.noteSources) {
          let notes = this.relatedNotes.get(source);
          if (!notes) this.relatedNotes.set(source, (notes = new Set()));
          notes.add(id);
          affected.add(source);
        }
      for (const read of entry.reads) {
        this.reads.set(read.item.id, read);
        for (const annotation of read.annotations ?? [])
          this.childParents.set(annotation, read.item.id);
      }
    }
    for (const id of affected) this.publish(id);
  }

  catalog(scope: string, tags: ReadonlySet<string>, chinese: boolean): Catalog {
    if (!this.topology.nodes.has(scope)) throw new Error('Library scope is no longer available');
    return {
      rows: Array.from(this.buckets.get(scope)?.values() ?? []),
      tags,
      collections: this.topology.names,
      navigation: libraryNavigation(
        this.topology,
        chinese,
        (id) => this.buckets.get(id)?.size ?? 0,
      ),
    };
  }
}
