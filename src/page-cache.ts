import type { NativeItem, ZoteroData } from './data';
import { isThumbnail, PageDisk } from './page-cache-disk';
import type { PageCacheIO, PageCachePaths } from './page-cache-disk';
import { MAX_PDF_BYTES, PageRenderer } from './page-cache-pdf';

const MAX_ACTIVE = 2;
const MAX_MEMORY_ENTRIES = 64;
const MAX_MEMORY_BYTES = 8 * 1024 * 1024;
const ATTACHMENT_KEY = /^[A-Z0-9]{8}$/u;
const JPEG_URL_PREFIX = 'data:image/jpeg;base64,';

declare const IOUtils: PageCacheIO;
declare const PathUtils: PageCachePaths;
declare const Promise: PromiseConstructor & {
  withResolvers<T>(): { promise: Promise<T>; resolve(value: T): void };
};

export interface PageThumbnail {
  readonly url: string;
  readonly source: 'memory' | 'disk' | 'render';
}

export interface PageCache {
  get(id: number, signal: AbortSignal): Promise<PageThumbnail | undefined>;
  dispose(): void;
}

type PDFItem = NativeItem & { getFilePathAsync(): Promise<string | false> };
type ProfileZotero = ZoteroData & {
  readonly Profile: { readonly dir: string };
  debug?(message: string): void;
};
type ThumbnailBytes = Uint8Array & { toBase64(): string };
type Finish = (result?: PageThumbnail) => void;

interface Job {
  readonly controller: AbortController;
  readonly subscribers: Set<Finish>;
  run(): Promise<void>;
}

// Disk changes and render capacity are shared across surfaces, while pending
// requests, lifetimes and in-memory URLs belong to the surface that asked.
const sharedDisks = new WeakMap<ZoteroData, PageDisk>();
const queued = new Set<Job>();
let active = 0;

function pump(): void {
  for (const job of queued) {
    if (active >= MAX_ACTIVE) return;
    queued.delete(job);
    active++;
    void job.run().finally(() => {
      active--;
      pump();
    });
  }
}

function profileDisk(zotero: ZoteroData): PageDisk {
  let disk = sharedDisks.get(zotero);
  if (!disk) {
    const native = zotero as ProfileZotero;
    disk = new PageDisk(IOUtils, PathUtils, native.Profile.dir);
    sharedDisks.set(zotero, disk);
  }
  return disk;
}

export async function removePageCache(zotero: ZoteroData): Promise<void> {
  const disk = profileDisk(zotero);
  sharedDisks.delete(zotero);
  await disk.removeCache();
}

export function createPageCache(zotero: ZoteroData, doc: Document): PageCache {
  const jobs = new Map<number, Job>();
  const memory = new Map<string, string>();
  const renderer = new PageRenderer(doc);
  let memoryBytes = 0;
  let disposed = false;

  function store(name: string, url: string): void {
    const previous = memory.get(name);
    if (previous !== undefined) memoryBytes -= previous.length * 2;
    memory.delete(name);
    memory.set(name, url);
    memoryBytes += url.length * 2;
    for (const [old, value] of memory) {
      if (memory.size <= MAX_MEMORY_ENTRIES && memoryBytes <= MAX_MEMORY_BYTES) break;
      memory.delete(old);
      memoryBytes -= value.length * 2;
    }
  }

  async function load(id: number, signal: AbortSignal): Promise<PageThumbnail | undefined> {
    const item = (await zotero.Items.getAsync(id)) as PDFItem | false | undefined;
    if (signal.aborted || !item || item.deleted || !item.isPDFAttachment()) return;
    const { libraryID, key } = item;
    if (!key || !ATTACHMENT_KEY.test(key) || !Number.isSafeInteger(libraryID) || libraryID <= 0) {
      return;
    }
    const path = await item.getFilePathAsync();
    if (!path || signal.aborted) return;
    const { size, lastModified, type } = await IOUtils.stat(path);
    if (signal.aborted || type !== 'regular' || size <= 0 || size > MAX_PDF_BYTES) return;
    const name = `${libraryID}-${key}-${size}-${lastModified}.thumb`;
    const cached = memory.get(name);
    if (cached !== undefined) {
      memory.delete(name);
      memory.set(name, cached);
      return { url: cached, source: 'memory' };
    }

    const disk = profileDisk(zotero);
    let image = await disk.read(name, signal);
    if (signal.aborted) return;
    const source = image ? 'disk' : 'render';
    if (!image) {
      image = await renderer.render(path, size, signal);
      if (signal.aborted || !image || !isThumbnail(image)) return;
      const current = await IOUtils.stat(path);
      if (signal.aborted || current.size !== size || current.lastModified !== lastModified) return;
      await disk.write(name, image, signal);
    }
    if (signal.aborted) return;
    // Stable URLs do not require consumers to lease or revoke an object URL.
    // Eviction therefore cannot break a card that's still displaying the image.
    const bytes = image as ThumbnailBytes;
    const url = JPEG_URL_PREFIX + bytes.toBase64();
    store(name, url);
    return { url, source };
  }

  function forget(id: number, job: Job): void {
    if (jobs.get(id) === job) jobs.delete(id);
    queued.delete(job);
  }

  return {
    get(id, signal) {
      if (disposed || signal.aborted) return Promise.resolve(undefined);
      let job = jobs.get(id);
      if (!job) {
        const created: Job = {
          controller: new doc.defaultView!.AbortController(),
          subscribers: new Set(),
          async run() {
            const result = await load(id, created.controller.signal).catch((error: unknown) => {
              if (!created.controller.signal.aborted) {
                (zotero as ProfileZotero).debug?.(
                  `Bases: thumbnail unavailable for ${id}: ${String(error)}`,
                );
              }
              return undefined;
            });
            forget(id, created);
            for (const finish of created.subscribers) finish(result);
          },
        };
        job = created;
        jobs.set(id, job);
        queued.add(job);
      }
      const pending = job;
      const { promise, resolve } = Promise.withResolvers<PageThumbnail | undefined>();
      function finish(result?: PageThumbnail): void {
        signal.removeEventListener('abort', onAbort);
        pending.subscribers.delete(finish);
        resolve(result);
      }
      function onAbort(): void {
        finish();
        if (pending.subscribers.size) return;
        forget(id, pending);
        pending.controller.abort();
      }
      pending.subscribers.add(finish);
      signal.addEventListener('abort', onAbort, { once: true });
      pump();
      return promise;
    },
    dispose() {
      disposed = true;
      for (const [id, job] of jobs) {
        forget(id, job);
        job.controller.abort();
        for (const finish of job.subscribers) finish();
      }
      renderer.dispose();
      memory.clear();
      memoryBytes = 0;
    },
  };
}
