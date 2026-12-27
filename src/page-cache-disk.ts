import type { PageRangeIO } from './page-cache-pdf';

const LEGACY_PAGE_CACHE = 'zotero-bases-page-cache-v1';
export const MAX_THUMBNAIL_BYTES = 512 * 1024;
const MAX_DISK_BYTES = 24 * 1024 * 1024;
const MAX_DISK_ENTRIES = 256;
const HEADER_BYTES = 4;
const THUMBNAIL_NAME = /^\d+-[A-Z0-9]{8}-\d+--?\d+\.thumb$/u;

export interface PageFileInfo {
  readonly size: number;
  readonly lastModified: number;
  readonly type: 'regular' | 'directory' | 'other';
}

export interface PageCacheIO extends PageRangeIO {
  exists(path: string): Promise<boolean>;
  move(source: string, destination: string, options: { noOverwrite: true }): Promise<void>;
  getChildren(path: string): Promise<string[]>;
  makeDirectory(path: string, options: { permissions: number }): Promise<void>;
  remove(path: string, options: { ignoreAbsent: true }): Promise<void>;
  setModificationTime(path: string): Promise<number>;
  stat(path: string): Promise<PageFileInfo>;
  write(path: string, bytes: Uint8Array, options: { tmpPath: string }): Promise<number>;
}

export interface PageCachePaths {
  filename(path: string): string;
  join(...parts: string[]): string;
}

function missing(error: unknown): boolean {
  return (
    error !== null && typeof error === 'object' && 'name' in error && error.name === 'NotFoundError'
  );
}

// A checksum catches damaged or interrupted writes without decoding an image on
// every disk hit; a versioned directory keeps the file format private to Bases.
function checksum(bytes: Uint8Array): number {
  let value = 0x811c9dc5;
  for (const byte of bytes) value = Math.imul(value ^ byte, 0x01000193);
  return value >>> 0;
}

export function isThumbnail(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes.length <= MAX_THUMBNAIL_BYTES &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[bytes.length - 2] === 0xff &&
    bytes[bytes.length - 1] === 0xd9
  );
}

export class PageDisk {
  readonly #root: string;
  readonly #legacyDirectory: string;
  readonly #directory: string;
  readonly #tempPath: string;
  readonly #entries = new Map<string, number>();
  #bytes = 0;
  #initialized = false;
  #pending: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly io: PageCacheIO,
    private readonly paths: PageCachePaths,
    profile: string,
  ) {
    this.#root = paths.join(profile, 'zotero-bases');
    this.#legacyDirectory = paths.join(profile, LEGACY_PAGE_CACHE);
    this.#directory = paths.join(this.#root, 'page-cache-v1');
    this.#tempPath = paths.join(this.#directory, 'write.tmp');
  }

  read(name: string, signal: AbortSignal): Promise<Uint8Array | undefined> {
    return this.#enqueue(signal, async () => {
      const size = this.#entries.get(name);
      if (size === undefined) return;
      const path = this.paths.join(this.#directory, name);
      let bytes: Uint8Array;
      try {
        bytes = await this.io.read(path, { maxBytes: MAX_THUMBNAIL_BYTES + HEADER_BYTES + 1 });
      } catch (error) {
        if (missing(error)) this.#forget(name, size);
        return;
      }
      if (signal.aborted) return;
      const image = bytes.subarray(HEADER_BYTES);
      if (
        bytes.length !== size ||
        !isThumbnail(image) ||
        new DataView(bytes.buffer, bytes.byteOffset, HEADER_BYTES).getUint32(0) !== checksum(image)
      ) {
        await this.#remove(name, size);
        return;
      }
      this.#entries.delete(name);
      this.#entries.set(name, size);
      await this.io.setModificationTime(path).catch(() => {});
      return image;
    });
  }

  write(name: string, image: Uint8Array, signal: AbortSignal): Promise<void> {
    return this.#enqueue(signal, async () => {
      const bytes = new Uint8Array(HEADER_BYTES + image.length);
      new DataView(bytes.buffer).setUint32(0, checksum(image));
      bytes.set(image, HEADER_BYTES);
      const previous = this.#entries.get(name);
      if (previous !== undefined) await this.#remove(name, previous);
      await this.#prune(bytes.length, 1);
      if (signal.aborted) return;
      try {
        await this.io.write(this.paths.join(this.#directory, name), bytes, {
          tmpPath: this.#tempPath,
        });
      } catch (error) {
        await this.io.remove(this.#tempPath, { ignoreAbsent: true });
        throw error;
      }
      this.#entries.set(name, bytes.length);
      this.#bytes += bytes.length;
    });
  }

  async removeCache(): Promise<void> {
    // Surfaces have been disposed, but a native file write can still be in flight.
    await this.#pending;
    await this.#retireDirectory(this.#legacyDirectory);
    await this.#retireDirectory(this.#directory);
    if (await this.io.exists(this.#root)) {
      const children = await this.io.getChildren(this.#root);
      if (!children.length) await this.io.remove(this.#root, { ignoreAbsent: true });
    }
  }

  // Only move files this cache owns. Interrupted upgrades can leave both locations populated.
  async #retireDirectory(directory: string, migrate = false): Promise<void> {
    if (!(await this.io.exists(directory))) return;
    let empty = true;
    for (const path of await this.io.getChildren(directory)) {
      const name = this.paths.filename(path);
      if (THUMBNAIL_NAME.test(name)) {
        if (migrate) {
          const destination = this.paths.join(this.#directory, name);
          if (!(await this.io.exists(destination))) {
            await this.io.move(path, destination, { noOverwrite: true });
            continue;
          }
        }
        await this.io.remove(path, { ignoreAbsent: true });
      } else if (name === 'write.tmp') {
        await this.io.remove(path, { ignoreAbsent: true });
      } else {
        empty = false;
      }
    }
    if (empty) await this.io.remove(directory, { ignoreAbsent: true });
  }

  #enqueue<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T | undefined> {
    const operation = this.#pending.then(async () => {
      if (signal.aborted) return;
      if (!this.#initialized) await this.#initialize();
      if (!signal.aborted) return work();
    });
    const result = operation.catch(() => undefined);
    this.#pending = result;
    return result;
  }

  async #initialize(): Promise<void> {
    await this.io.makeDirectory(this.#root, { permissions: 0o700 });
    await this.io.makeDirectory(this.#directory, { permissions: 0o700 });
    await this.#retireDirectory(this.#legacyDirectory, true);
    await this.io.remove(this.#tempPath, { ignoreAbsent: true });
    const files: { name: string; size: number; lastModified: number }[] = [];
    for (const path of await this.io.getChildren(this.#directory)) {
      const name = this.paths.filename(path);
      if (!THUMBNAIL_NAME.test(name)) continue;
      const stat = await this.io.stat(path).catch(() => undefined);
      if (stat?.type === 'regular') {
        files.push({ name, size: stat.size, lastModified: stat.lastModified });
      }
    }
    files.sort((a, b) => a.lastModified - b.lastModified);
    this.#entries.clear();
    this.#bytes = 0;
    for (const { name, size } of files) {
      this.#entries.set(name, size);
      this.#bytes += size;
    }
    await this.#prune(0, 0);
    this.#initialized = true;
  }

  async #prune(bytes: number, count: number): Promise<void> {
    for (const [name, size] of this.#entries) {
      if (this.#bytes + bytes <= MAX_DISK_BYTES && this.#entries.size + count <= MAX_DISK_ENTRIES) {
        break;
      }
      await this.#remove(name, size);
    }
  }

  async #remove(name: string, size: number): Promise<void> {
    await this.io.remove(this.paths.join(this.#directory, name), { ignoreAbsent: true });
    this.#forget(name, size);
  }

  #forget(name: string, size: number): void {
    this.#entries.delete(name);
    this.#bytes -= size;
  }
}
