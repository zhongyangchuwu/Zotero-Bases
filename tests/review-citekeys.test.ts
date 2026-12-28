import { describe, expect, it, vi } from 'vitest';
import type { Row } from '../src/contracts';
import { betterBibTeXLookup, resolveCiteKeys } from '../src/review-citekeys';

function paper(id: number, fields: Partial<Row> = {}): Row {
  return {
    id,
    title: 'Review methods',
    creators: 'Alice García; John Doe',
    year: '2024',
    source: '',
    type: 'Journal Article',
    writable: true,
    tags: [],
    pdf: false,
    added: '',
    extra: '',
    ...fields,
  };
}

function fromExtra(id: number, key: string): Row {
  return paper(id, { extra: `Citation Key: ${key}` });
}

describe('Better BibTeX citation lookup', () => {
  it('ignores an absent plugin and never queries a manager while it is starting', () => {
    const get = vi.fn(() => ({ citationKey: 'premature' }));
    const KeyManager = { get };

    expect(betterBibTeXLookup(undefined)).toBeUndefined();
    expect(betterBibTeXLookup({ ready: true })).toBeUndefined();
    expect(betterBibTeXLookup({ starting: true, ready: true, KeyManager })).toBeUndefined();
    expect(betterBibTeXLookup({ ready: Promise.resolve(true), KeyManager })).toBeUndefined();
    expect(betterBibTeXLookup({ ready: { isFulfilled: () => false }, KeyManager })).toBeUndefined();
    expect(get).not.toHaveBeenCalled();
  });

  it('uses the actual synchronous KeyManager getter with its receiver after startup', () => {
    const KeyManager = Object.freeze({
      keys: new Map([[12, { citationKey: 'foo_bar' }]]),
      get(id: number) {
        return this.keys.get(id);
      },
    });
    const runtime = Object.freeze({
      starting: false,
      KeyManager,
      get ready(): never {
        throw new Error('The current API uses starting; do not await ready');
      },
    });

    const lookup = betterBibTeXLookup(runtime);
    expect(lookup?.(12)).toBe('foo_bar');
    expect(lookup?.(13)).toBeUndefined();
    expect(betterBibTeXLookup({ ready: true, KeyManager })?.(12)).toBe('foo_bar');
    expect(betterBibTeXLookup({ ready: { isFulfilled: () => true }, KeyManager })?.(12)).toBe(
      'foo_bar',
    );
  });

  it('falls back when a readiness getter throws or the runtime changes after discovery', () => {
    expect(
      betterBibTeXLookup({
        get starting(): never {
          throw new Error('stale runtime');
        },
      }),
    ).toBeUndefined();

    const get = vi.fn(() => ({ citationKey: 'live' }));
    const runtime: { starting: boolean; KeyManager?: { get(id: number): unknown } } = {
      starting: false,
      KeyManager: { get },
    };
    const lookup = betterBibTeXLookup(runtime);
    expect(lookup?.(1)).toBe('live');

    runtime.starting = true;
    expect(lookup?.(1)).toBeUndefined();
    expect(get).toHaveBeenCalledTimes(1);
    runtime.starting = false;
    delete runtime.KeyManager;
    expect(lookup?.(1)).toBeUndefined();
    runtime.KeyManager = {
      get() {
        throw new Error('closed manager');
      },
    };
    const result = resolveCiteKeys([{ rows: [fromExtra(1, 'extra_key')] }], lookup);
    expect(result.keys.get(1)).toBe('extra_key');
    expect(result.invalid).toBe(0);

    runtime.KeyManager = { get: () => ({ citationKey: true }) };
    expect(lookup?.(1)).toBeUndefined();
  });
});

describe('review citation resolution', () => {
  it('prefers BBT, then Extra, then the Zotero item key instead of the native citation column', () => {
    const rows = [
      paper(1, { itemKey: 'ABCDEF23', extra: 'Citation Key: extra_ignored' }),
      paper(2, {
        itemKey: 'ABCDEF24',
        citationKey: 'native_ignored',
        extra: 'Citation Key: extra_key',
      }),
      paper(3, { itemKey: 'FSHVY3H8', citationKey: 'native_also_ignored' }),
    ];
    const lookup = betterBibTeXLookup({
      starting: false,
      KeyManager: { get: (id: number) => (id === 1 ? { citationKey: 'foo_bar' } : undefined) },
    });
    const result = resolveCiteKeys([{ rows }], lookup);

    expect(result.keys.get(1)).toBe('foo_bar');
    expect(result.keys.get(2)).toBe('extra_key');
    expect(result.keys.get(3)).toBe('FSHVY3H8');
    expect(result).toMatchObject({ fallback: 1, invalid: 0 });
  });

  it('parses the first valid standalone Extra line with mixed whitespace and colons', () => {
    const extra =
      'Memo: Citation Key: not_a_field\r\nCitation\r\nKey: not_on_one_line\r\n' +
      'Citation Key:\r\nnot_the_value\n' +
      'Citation Key: 中文键\u0085　ciTATION\u00a0Key\u2003：\tfoo.bar/vol:part-1+en_2　' +
      '\u2028Citation Key: later_key';
    const result = resolveCiteKeys([{ rows: [paper(1, { extra })] }]);

    expect(result.keys.get(1)).toBe('foo.bar/vol:part-1+en_2');
    expect(result).toMatchObject({ fallback: 0, invalid: 1 });
  });

  it.each([
    'a,b',
    'a@b',
    '<tag>',
    String.raw`bad}\input{file}`,
    'a|b',
    'a\u0000b',
    'a\u200bb',
    'a\nb',
    'ok\n',
    '中文',
    '-leading',
    'trailing.',
  ])('rejects the unsafe Better BibTeX key %j', (unsafe) => {
    const result = resolveCiteKeys([{ rows: [fromExtra(1, 'extra_key')] }], () => unsafe);
    expect(result.keys.get(1)).toBe('extra_key');
    expect(result).toMatchObject({ fallback: 0, invalid: 1 });
  });

  it('generates portable, unique keys even when authors, dates and titles are missing', () => {
    const rows = [
      paper(1, { creators: '', year: '', title: '' }),
      paper(2, { creators: '王小明', year: '0000', title: '相关研究' }),
      paper(3, { creators: '', year: '', title: '' }),
    ];
    const result = resolveCiteKeys([{ rows }]);

    expect(result).toMatchObject({ fallback: 3, invalid: 0 });
    const keys = [...result.keys.values()];
    expect(keys.every((key) => /^[A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)*$/u.test(key))).toBe(true);
    expect(new Set(keys).size).toBe(3);
    expect(resolveCiteKeys([{ rows: [...rows].reverse() }])).toEqual(result);
  });

  it('gives real keys precedence over generated bases and generated suffixes', () => {
    const first = paper(1);
    const second = paper(2);
    const base = resolveCiteKeys([{ rows: [first] }]).keys.get(1)!;
    const realBase = fromExtra(3, base);
    const suffix = resolveCiteKeys([{ rows: [first, realBase] }]).keys.get(1)!;
    const rows = [first, second, realBase, fromExtra(4, suffix)];
    const result = resolveCiteKeys([{ rows }]);

    expect(result.keys.get(3)).toBe(base);
    expect(result.keys.get(4)).toBe(suffix);
    expect(new Set(result.keys.values()).size).toBe(4);
    expect(result).toMatchObject({ fallback: 2, invalid: 0 });
    expect(resolveCiteKeys([{ rows: [...rows].reverse() }])).toEqual(result);
  });

  it('resolves explicit collisions by source and item ID, counting each invalid item once', () => {
    const rows = [
      fromExtra(1, 'shared_runtime'),
      fromExtra(2, 'shared_extra'),
      paper(3),
      paper(4, { extra: 'Citation Key: malformed,key\nCitation Key: alternate' }),
      fromExtra(5, 'shared_extra'),
    ];
    const lookup = (id: number) => (id === 3 || id === 4 ? 'shared_runtime' : undefined);
    const result = resolveCiteKeys([{ rows }], lookup);

    expect(result.keys.get(2)).toBe('shared_extra');
    expect(result.keys.get(3)).toBe('shared_runtime');
    expect(result.keys.get(4)).toBe('alternate');
    expect(new Set(result.keys.values()).size).toBe(5);
    expect(result).toMatchObject({ fallback: 2, invalid: 3 });
    expect(resolveCiteKeys([{ rows: [...rows].reverse() }], lookup)).toEqual(result);
  });

  it('preserves an exact native fallback through invalid Extra, grouping and collisions', () => {
    const fallback = paper(3, { itemKey: 'FSHVY3H8', extra: 'Citation Key: bad,key' });
    const explicit = fromExtra(1, 'FSHVY3H8');
    const alone = resolveCiteKeys([{ rows: [fallback] }]);
    expect(alone.keys.get(3)).toBe('FSHVY3H8');
    expect(alone).toMatchObject({ fallback: 1, invalid: 1 });

    const grouped = resolveCiteKeys([{ rows: [fallback, explicit] }, { rows: [fallback] }]);
    expect([...grouped.keys]).toEqual([
      [1, 'FSHVY3H8'],
      [3, 'FSHVY3H8'],
    ]);
    expect(resolveCiteKeys([{ rows: [explicit, fallback] }])).toEqual(grouped);
  });

  it('resolves repeated grouped rows once without modifying rows, groups or Extra', () => {
    const withInvalidExtra = Object.freeze(fromExtra(1, 'bad,key'));
    const withValidExtra = Object.freeze(fromExtra(2, 'extra_key'));
    const sections = Object.freeze([
      Object.freeze({ label: 'Second', rows: Object.freeze([withValidExtra, withInvalidExtra]) }),
      Object.freeze({ label: 'First', rows: Object.freeze([withInvalidExtra, withValidExtra]) }),
    ]);
    const lookup = vi.fn(() => undefined);
    const result = resolveCiteKeys(sections, lookup);

    expect(lookup).toHaveBeenCalledTimes(2);
    expect(result.keys.get(2)).toBe('extra_key');
    expect(result.keys.size).toBe(2);
    expect(result).toMatchObject({ fallback: 1, invalid: 1 });
    expect(withInvalidExtra.extra).toBe('Citation Key: bad,key');
    expect(withValidExtra.extra).toBe('Citation Key: extra_key');
  });
});
