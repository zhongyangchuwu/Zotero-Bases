import type { Row } from './contracts';
import type { ReviewData } from './review-export';

export type CiteKeys = {
  keys: ReadonlyMap<number, string>;
  fallback: number;
  invalid: number;
};

type Lookup = (id: number) => string | undefined;

type BetterBibTeX = {
  starting?: boolean;
  ready?: boolean | { isFulfilled?(): boolean };
  KeyManager?: { get?(id: number): { citationKey?: unknown } | undefined };
};

function readyManager(runtime: BetterBibTeX) {
  const starting = runtime.starting;
  if (starting === false) return runtime.KeyManager;
  if (starting === true) return;

  const ready = runtime.ready;
  if (ready === true || (typeof ready === 'object' && ready?.isFulfilled?.() === true)) {
    return runtime.KeyManager;
  }
}

export function betterBibTeXLookup(runtime: unknown): Lookup | undefined {
  if (!runtime || typeof runtime !== 'object') return;
  const bbt = runtime as BetterBibTeX;
  try {
    if (typeof readyManager(bbt)?.get !== 'function') return;
  } catch {
    return;
  }

  return (id) => {
    try {
      // The optional plugin can shut down or replace its manager after discovery.
      const manager = readyManager(bbt);
      const get = manager?.get;
      if (typeof get !== 'function') return;
      const key = get.call(manager, id)?.citationKey;
      return typeof key === 'string' ? key : undefined;
    } catch {
      return;
    }
  };
}

const PORTABLE_KEY = /^[A-Za-z0-9_](?:[A-Za-z0-9_.:/+-]*[A-Za-z0-9_])?$/u;

export function isPortableCiteKey(key: unknown): key is string {
  return typeof key === 'string' && PORTABLE_KEY.test(key);
}

const EXTRA_KEY = /^\s*Citation\s+Key\s*[:：](.*)$/iu;
const LINE_BREAK = /\r\n|[\r\n\u0085\u2028\u2029]/u;

function asciiWord(value: string): string | undefined {
  const word = value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .match(/[A-Za-z0-9]+/u)?.[0];
  return word?.slice(0, 24).toLowerCase();
}

function fallbackBase(row: Row): string {
  const firstCreator = row.creators.split(';', 1)[0]!.trim();
  const comma = firstCreator.indexOf(',');
  const surname = comma < 0 ? firstCreator.match(/\S+$/u)?.[0] : firstCreator.slice(0, comma);
  const year = /^(?!0000)\d{4}$/u.test(row.year) ? row.year : 'nd';
  return `${asciiWord(surname ?? '') ?? 'anon'}${year}${asciiWord(row.title) ?? 'untitled'}`;
}

export function resolveCiteKeys(sections: ReviewData['sections'], lookup?: Lookup): CiteKeys {
  const distinct = new Map<number, Row>();
  for (const { rows } of sections) {
    for (const row of rows) {
      if (!distinct.has(row.id)) distinct.set(row.id, row);
    }
  }
  const rows = [...distinct.values()].sort((a, b) => a.id - b.id);
  const keys = new Map<number, string>();
  const used = new Set<string>();
  const invalid = new Set<number>();
  function reserve(id: number, key: string): void {
    keys.set(id, key);
    used.add(key);
  }
  function claim(id: number, key: string): void {
    if (used.has(key)) invalid.add(id);
    else reserve(id, key);
  }

  // Reserve real keys before generating any, with BBT winning over Extra and
  // the stable item ID deciding ties between items with the same source.
  if (lookup) {
    for (const { id } of rows) {
      const key = lookup(id);
      if (key === undefined) continue;
      if (isPortableCiteKey(key)) claim(id, key);
      else invalid.add(id);
    }
  }
  for (const { id, extra } of rows) {
    if (!extra || keys.has(id)) continue;
    for (const line of extra.split(LINE_BREAK)) {
      const match = EXTRA_KEY.exec(line);
      if (!match) continue;
      const key = match[1]!.trim();
      if (isPortableCiteKey(key)) {
        claim(id, key);
        break;
      }
      invalid.add(id);
    }
  }

  const fallback = rows.length - keys.size;
  for (const row of rows) {
    if (keys.has(row.id)) continue;
    const base = fallbackBase(row);
    let key = base;
    if (used.has(key)) {
      const stem = `${base}-${row.id}`;
      key = stem;
      for (let suffix = 2; used.has(key); suffix++) key = `${stem}-${suffix}`;
    }
    reserve(row.id, key);
  }
  return { keys, fallback, invalid: invalid.size };
}
