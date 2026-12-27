import { Buffer } from 'node:buffer';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ZoteroData } from '../src/data';
import { createPageCache, removePageCache } from '../src/page-cache';
import type { PageCache } from '../src/page-cache';

const PROFILE = '/profile';
const PDF_SIZE = 3 * 1024 * 1024;
const CHUNK = 64 * 1024;
const THUMB_NAME = '/profile/zotero-bases/page-cache-v1';
const LEGACY = '/profile/zotero-bases-page-cache-v1';
const caches: PageCache[] = [];

declare const Promise: PromiseConstructor & {
  withResolvers<T>(): {
    promise: Promise<T>;
    resolve(value: T): void;
    reject(reason: unknown): void;
  };
};

const freshSignal = () => new AbortController().signal;

function installedZotero() {
  const files = new Map<string, { data: Uint8Array; modified: number }>();
  const attachments = new Map<string, { id: number; size: number; modified: number }>();
  const items = new Map<number, object>();
  const reads: { path: string; offset: number; maxBytes: number }[] = [];
  const lookups: number[] = [];
  let time = 100;
  function missing() {
    return new DOMException('Missing file', 'NotFoundError');
  }
  const io = {
    async exists(path: string) {
      return files.has(path) || [...files.keys()].some((entry) => entry.startsWith(`${path}/`));
    },
    async move(from: string, to: string) {
      if (files.has(to)) throw new Error('Cannot replace an existing thumbnail');
      const file = files.get(from);
      if (!file) throw missing();
      files.set(to, file);
      files.delete(from);
    },
    async stat(path: string) {
      const attachment = attachments.get(path);
      if (attachment) {
        return { type: 'regular', size: attachment.size, lastModified: attachment.modified };
      }
      const file = files.get(path);
      if (!file) throw missing();
      return { type: 'regular', size: file.data.length, lastModified: file.modified };
    },
    async read(path: string, { offset = 0, maxBytes }: { offset?: number; maxBytes: number }) {
      reads.push({ path, offset, maxBytes });
      const attachment = attachments.get(path);
      if (attachment) {
        const bytes = new Uint8Array(Math.max(0, Math.min(maxBytes, attachment.size - offset)));
        if (offset === 0) new DataView(bytes.buffer).setUint32(0, attachment.id);
        return bytes;
      }
      const file = files.get(path);
      if (!file) throw missing();
      return file.data.slice(offset, offset + maxBytes);
    },
    async makeDirectory() {},
    async getChildren(path: string) {
      return [...files.keys()].filter((file) => file.startsWith(`${path}/`));
    },
    async setModificationTime(path: string) {
      const file = files.get(path);
      if (!file) throw missing();
      return (file.modified = ++time);
    },
    async remove(path: string) {
      files.delete(path);
    },
    async write(path: string, data: Uint8Array) {
      files.set(path, { data, modified: ++time });
      return data.length;
    },
  };
  vi.stubGlobal('IOUtils', io);
  vi.stubGlobal('PathUtils', {
    filename: (path: string) => path.slice(path.lastIndexOf('/') + 1),
    join: (...parts: string[]) => parts.join('/'),
  });
  const zotero = {
    Profile: { dir: PROFILE },
    Items: {
      async getAsync(id: number) {
        lookups.push(id);
        return items.get(id);
      },
    },
  } as unknown as ZoteroData;
  function attach(id: number, libraryID = 1, key = String(id).padStart(8, '0')) {
    const path = `/attachments/${id}.pdf`;
    const file = { id, size: PDF_SIZE, modified: 1 };
    attachments.set(path, file);
    items.set(id, {
      libraryID,
      key,
      isPDFAttachment: () => true,
      getFilePathAsync: async () => path,
    });
    return { file, path };
  }
  function surface(host = zotero) {
    const rendered: number[] = [];
    const cancelled: number[] = [];
    const pages: number[] = [];
    const workers: FakeWorker[] = [];
    const canvases: { width: number; height: number }[] = [];
    const frames: { removed: boolean }[] = [];
    const blocks = new Map<number, ReturnType<typeof Promise.withResolvers<void>>>();
    const broken = new Set<number>();
    const options = { trailerRange: false, imageBytes: 7 };
    let lastPage = 0;

    class FakeWorker extends EventTarget {
      terminated = false;
      constructor() {
        super();
        workers.push(this);
      }
      terminate() {
        this.terminated = true;
      }
    }
    class FakeRange {
      result = Promise.withResolvers<void>();
      constructor(
        readonly size: number,
        readonly initial: Uint8Array,
      ) {}
      onDataRange() {
        this.result.resolve();
      }
      requestDataRange(_begin: number, _end: number) {}
      abort() {}
    }
    const pdf = {
      PDFDataRangeTransport: FakeRange,
      PDFWorker: { create: () => ({ destroy() {} }) },
      AnnotationMode: { DISABLE: 0 },
      getDocument({ range }: { range: FakeRange }) {
        const id = new DataView(range.initial.buffer, range.initial.byteOffset).getUint32(0);
        return {
          promise: (async () => {
            if (broken.has(id)) throw new Error('Invalid PDF');
            if (options.trailerRange) {
              range.requestDataRange(range.size - CHUNK, range.size);
              await range.result.promise;
            }
            return {
              async getPage(page: number) {
                pages.push(page);
                return {
                  getViewport: ({ scale }: { scale: number }) => ({
                    width: 612 * scale,
                    height: 792 * scale,
                  }),
                  render: () => {
                    rendered.push(id);
                    const block = blocks.get(id);
                    return {
                      promise: (block?.promise ?? Promise.resolve()).then(() => {
                        lastPage = id;
                      }),
                      cancel() {
                        cancelled.push(id);
                        block?.reject(new Error('Render cancelled'));
                      },
                    };
                  },
                };
              },
            };
          })(),
          async destroy() {
            range.abort();
            range.result.resolve();
          },
        };
      },
    };
    const html = {
      defaultView: {
        IOUtils: io,
        Worker: FakeWorker,
        ChromeUtils: { importESModule: () => pdf },
        setTimeout,
        clearTimeout,
      },
      createElementNS() {
        const canvas = {
          width: 0,
          height: 0,
          getContext: () => ({}),
          toBlob(callback: (blob: Blob) => void) {
            const jpeg = new Uint8Array(options.imageBytes);
            jpeg.set([0xff, 0xd8, lastPage % 256]);
            jpeg.set([0xff, 0xd9], options.imageBytes - 2);
            callback(new Blob([jpeg]));
          },
        };
        canvases.push(canvas);
        return canvas;
      },
    };
    const doc = {
      defaultView: { AbortController },
      documentElement: { append() {} },
      createElementNS() {
        const frame = {
          contentDocument: html,
          removed: false,
          setAttribute() {},
          remove() {
            this.removed = true;
          },
        };
        frames.push(frame);
        return frame;
      },
    } as unknown as Document;
    const cache = createPageCache(host, doc);
    caches.push(cache);
    return {
      cache,
      rendered,
      cancelled,
      workers,
      canvases,
      frames,
      pages,
      blocks,
      broken,
      options,
    };
  }
  return { attach, attachments, files, reads, lookups, surface, zotero };
}

// Zotero provides this Gecko API, but Node 24 does not. Supply it only for
// the mocked host, keeping the cache's native encoding path under test.
const nativeBase64 = 'toBase64' in Uint8Array.prototype;
beforeAll(() => {
  if (nativeBase64) return;
  Object.defineProperty(Uint8Array.prototype, 'toBase64', {
    configurable: true,
    value(this: Uint8Array) {
      return Buffer.from(this.buffer, this.byteOffset, this.byteLength).toString('base64');
    },
  });
});

afterAll(() => {
  if (!nativeBase64) Reflect.deleteProperty(Uint8Array.prototype, 'toBase64');
});

afterEach(() => {
  for (const cache of caches.splice(0)) cache.dispose();
  vi.unstubAllGlobals();
});

describe('gallery first-page cache', () => {
  it('uses sparse reads, reports cache provenance, and invalidates changed or missing files', async () => {
    const host = installedZotero();
    const { file, path } = host.attach(1, 1, 'ATTACH01');
    host.attach(2, 8, 'ATTACH01');
    const first = host.surface();
    first.options.trailerRange = true;
    const rendered = await first.cache.get(1, freshSignal());
    expect(rendered).toEqual({
      url: expect.stringMatching(/^data:image\/jpeg;base64,/u),
      source: 'render',
    });
    expect(first.pages).toEqual([1]);
    expect(host.reads.filter((read) => read.path === path)).toEqual([
      { path, offset: 0, maxBytes: CHUNK },
      { path, offset: PDF_SIZE - CHUNK, maxBytes: CHUNK },
    ]);
    expect(first.workers.every(({ terminated }) => terminated)).toBe(true);
    expect(first.canvases[0]).toMatchObject({ width: 0, height: 0 });
    await expect(first.cache.get(1, freshSignal())).resolves.toEqual({
      ...rendered,
      source: 'memory',
    });
    first.cache.dispose();

    const reopened = host.surface({ ...host.zotero });
    await expect(reopened.cache.get(1, freshSignal())).resolves.toEqual({
      ...rendered,
      source: 'disk',
    });
    await expect(reopened.cache.get(2, freshSignal())).resolves.toMatchObject({ source: 'render' });
    file.modified++;
    await expect(reopened.cache.get(1, freshSignal())).resolves.toMatchObject({ source: 'render' });
    file.size++;
    await expect(reopened.cache.get(1, freshSignal())).resolves.toMatchObject({ source: 'render' });
    host.attachments.delete(path);
    await expect(reopened.cache.get(1, freshSignal())).resolves.toBeUndefined();
  });

  it('migrates old previews without rerendering, replacing newer files or moving unrelated data', async () => {
    const host = installedZotero();
    host.attach(1);
    host.attach(2);
    const first = host.surface();
    const image = await first.cache.get(1, freshSignal());
    await first.cache.get(2, freshSignal());
    first.cache.dispose();
    const file = `${THUMB_NAME}/1-00000001-${PDF_SIZE}-1.thumb`;
    const duplicate = `${THUMB_NAME}/1-00000002-${PDF_SIZE}-1.thumb`;
    const saved = host.files.get(file)!;
    host.files.delete(file);
    host.files.set(file.replace(THUMB_NAME, LEGACY), saved);
    host.files.set(duplicate.replace(THUMB_NAME, LEGACY), saved);
    const unrelated = `${LEGACY}/notes.txt`;
    host.files.set(unrelated, saved);
    const reopened = host.surface({ ...host.zotero });
    await expect(reopened.cache.get(1, freshSignal())).resolves.toEqual({
      ...image,
      source: 'disk',
    });
    await expect(reopened.cache.get(2, freshSignal())).resolves.toMatchObject({ source: 'disk' });
    expect(reopened.rendered).toEqual([]);
    expect(host.files.get(duplicate)).not.toBe(saved);
    expect([...host.files.keys()].sort()).toEqual([file, duplicate, unrelated].sort());
    await removePageCache({ ...host.zotero });
    expect([...host.files.keys()]).toEqual([unrelated]);
  });

  it('removes only generated previews and interrupted writes when uninstalled after a restart', async () => {
    const host = installedZotero();
    const { path } = host.attach(1);
    const { cache } = host.surface();
    await cache.get(1, freshSignal());
    cache.dispose();
    const bytes = host.files.values().next().value!;
    host.files.set(`${THUMB_NAME}/write.tmp`, bytes);
    const unrelated = `${THUMB_NAME}/user.thumb`;
    host.files.set(unrelated, bytes);
    await removePageCache({ ...host.zotero });
    expect([...host.files.keys()]).toEqual([unrelated]);
    expect(host.attachments.has(path)).toBe(true);
  });

  it('deduplicates concurrent consumers and immediately discards aborted queued work', async () => {
    const host = installedZotero();
    for (let id = 1; id <= 4; id++) host.attach(id);
    const { cache, rendered, blocks, cancelled } = host.surface();
    const firstBlock = Promise.withResolvers<void>();
    const secondBlock = Promise.withResolvers<void>();
    blocks.set(1, firstBlock);
    blocks.set(2, secondBlock);
    const stale = new AbortController();
    const queued = new AbortController();
    const one = cache.get(1, stale.signal);
    const same = cache.get(1, freshSignal());
    const two = cache.get(2, freshSignal());
    const three = cache.get(3, queued.signal);
    const four = cache.get(4, freshSignal());
    await vi.waitFor(() => expect([...rendered].sort()).toEqual([1, 2]));
    expect(host.lookups).toEqual([1, 2]);
    stale.abort();
    queued.abort();
    await expect(one).resolves.toBeUndefined();
    await expect(three).resolves.toBeUndefined();
    expect(cancelled).toEqual([]);
    firstBlock.resolve(undefined);
    await expect(same).resolves.toMatchObject({ source: 'render' });
    await expect(four).resolves.toMatchObject({ source: 'render' });
    expect(host.lookups).toEqual([1, 2, 4]);
    secondBlock.resolve(undefined);
    await expect(two).resolves.toMatchObject({ source: 'render' });
  });

  it('releases capacity when a surface closes without cancelling work in another surface', async () => {
    const host = installedZotero();
    for (let id = 1; id <= 4; id++) host.attach(id);
    const first = host.surface();
    const other = host.surface();
    first.blocks.set(1, Promise.withResolvers<void>());
    const stillNeeded = Promise.withResolvers<void>();
    other.blocks.set(2, stillNeeded);
    const one = first.cache.get(1, freshSignal());
    const two = other.cache.get(2, freshSignal());
    const three = first.cache.get(3, freshSignal());
    const four = other.cache.get(4, freshSignal());
    await vi.waitFor(() => {
      expect(first.rendered).toEqual([1]);
      expect(other.rendered).toEqual([2]);
    });
    first.cache.dispose();
    await expect(one).resolves.toBeUndefined();
    await expect(three).resolves.toBeUndefined();
    await expect(four).resolves.toMatchObject({ source: 'render' });
    expect(first.cancelled).toEqual([1]);
    expect(first.workers[0]?.terminated).toBe(true);
    expect(first.frames[0]?.removed).toBe(true);
    expect(other.frames[0]?.removed).toBe(false);
    expect(other.cancelled).toEqual([]);
    stillNeeded.resolve(undefined);
    await expect(two).resolves.toMatchObject({ source: 'render' });
  });

  it('returns no cover for a broken PDF and replaces corrupted cached bytes', async () => {
    const host = installedZotero();
    host.attach(1);
    host.attach(2);
    const first = host.surface();
    first.broken.add(2);
    await expect(first.cache.get(2, freshSignal())).resolves.toBeUndefined();
    expect(first.workers[0]?.terminated).toBe(true);
    const cover = await first.cache.get(1, freshSignal());
    const corrupt = host.files.values().next().value!;
    // Keep the JPEG markers and length intact; the payload checksum must catch this.
    corrupt.data[6] = 255;
    const reopened = host.surface({ ...host.zotero });
    await expect(reopened.cache.get(1, freshSignal())).resolves.toEqual(cover);
    expect(reopened.rendered).toEqual([1]);
    const final = host.surface({ ...host.zotero });
    await expect(final.cache.get(1, freshSignal())).resolves.toEqual({ ...cover, source: 'disk' });
  });

  it('does not publish a thumbnail if the attachment changes during rendering', async () => {
    const host = installedZotero();
    const { file } = host.attach(1);
    const { cache, rendered, blocks } = host.surface();
    const blocker = Promise.withResolvers<void>();
    blocks.set(1, blocker);
    const cover = cache.get(1, freshSignal());
    await vi.waitFor(() => expect(rendered).toEqual([1]));
    file.modified++;
    blocker.resolve(undefined);
    await expect(cover).resolves.toBeUndefined();
    expect(host.files.size).toBe(0);
    await expect(cache.get(1, freshSignal())).resolves.toMatchObject({ source: 'render' });
  });

  it('evicts the least recently used memory entry while its disk copy remains usable', async () => {
    const host = installedZotero();
    const { cache } = host.surface();
    for (let id = 1; id <= 64; id++) {
      host.attach(id);
      await cache.get(id, freshSignal());
    }
    const retained = await cache.get(1, freshSignal());
    expect(retained?.source).toBe('memory');
    host.attach(65);
    await cache.get(65, freshSignal());
    await expect(cache.get(1, freshSignal())).resolves.toEqual(retained);
    await expect(cache.get(2, freshSignal())).resolves.toMatchObject({ source: 'disk' });
  });

  it('caps the number of disk entries and preserves a recently used cover across reopening', async () => {
    const host = installedZotero();
    const first = host.surface();
    for (let id = 1; id <= 257; id++) host.attach(id);
    for (let id = 1; id <= 256; id++) await first.cache.get(id, freshSignal());
    const use = host.surface();
    await expect(use.cache.get(1, freshSignal())).resolves.toMatchObject({ source: 'disk' });
    const reopened = host.surface({ ...host.zotero });
    await expect(reopened.cache.get(257, freshSignal())).resolves.toMatchObject({
      source: 'render',
    });
    expect(host.files.size).toBe(256);
    await expect(reopened.cache.get(1, freshSignal())).resolves.toMatchObject({ source: 'disk' });
    await expect(reopened.cache.get(2, freshSignal())).resolves.toMatchObject({ source: 'render' });
  });

  it('caps disk bytes even if the number of thumbnails is below the entry limit', async () => {
    const host = installedZotero();
    host.attach(1);
    host.attach(52);
    const first = host.surface();
    first.options.imageBytes = 500_000;
    await first.cache.get(1, freshSignal());
    const file = host.files.values().next().value!;
    // Simulate an over-budget directory left by an older run before requesting another cover.
    for (let id = 2; id <= 51; id++) {
      const key = String(id).padStart(8, '0');
      host.files.set(`${THUMB_NAME}/1-${key}-${PDF_SIZE}-1.thumb`, {
        ...file,
        modified: file.modified + id,
      });
    }
    const reopened = host.surface({ ...host.zotero });
    reopened.options.imageBytes = 500_000;
    await expect(reopened.cache.get(52, freshSignal())).resolves.toMatchObject({
      source: 'render',
    });
    const totalBytes = [...host.files.values()].reduce((sum, file) => sum + file.data.length, 0);
    expect(totalBytes).toBeLessThanOrEqual(24 * 1024 * 1024);
    await expect(reopened.cache.get(1, freshSignal())).resolves.toMatchObject({ source: 'render' });
  });
});
