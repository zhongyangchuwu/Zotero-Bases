import { describe, expect, it, vi } from 'vitest';
import type { NativeItem, ZoteroData } from '../src/data';
import { createNeoBridge } from '../src/neo';

type TestItem = Partial<NativeItem> & { id: number };
function item(
  id: number,
  options: {
    key?: string;
    deleted?: boolean;
    pdf?: boolean;
    children?: number[];
    attachment?: boolean;
  } = {},
): TestItem {
  return {
    id,
    key: options.key,
    deleted: options.deleted ?? false,
    isRegularItem: () => !options.attachment,
    isAttachment: () => !!options.attachment,
    isPDFAttachment: () => !!options.pdf,
    getAttachments: () => options.children ?? [],
  };
}

function fixture() {
  const items = new Map<number, TestItem>([
    [1, item(1, { children: [10, 11, 12, 13] })],
    [2, item(2, { children: [11, 14] })],
    [3, item(3, { deleted: true, children: [15] })],
    [10, item(10, { attachment: true, pdf: true, key: 'PDFONE' })],
    [11, item(11, { attachment: true, pdf: true, key: 'PDFTWO' })],
    [12, item(12, { attachment: true, pdf: true, key: 'DELETED', deleted: true })],
    [13, item(13, { attachment: true, key: 'HTML' })],
    [14, item(14, { attachment: true, pdf: true })],
    [15, item(15, { attachment: true, pdf: true, key: 'TRASHEDPARENT' })],
  ]);
  const zotero = {
    Items: {
      getAsync: async (ids: number[]) =>
        ids.flatMap((id) => (items.get(id) ? [items.get(id)!] : [])),
      loadDataTypes: async () => {},
    },
    ZoteroNeo: undefined as
      | undefined
      | {
          api: {
            indexFigures?: (keys: string[]) => unknown;
            compareFigures?: (keys: string[]) => unknown;
          };
        },
    Neo: undefined as undefined | object,
  };
  return { zotero, bridge: createNeoBridge(zotero as unknown as ZoteroData) };
}

describe('Neo bridge', () => {
  it('tracks installation dynamically and reports incompatible versions', async () => {
    const { zotero, bridge } = fixture();
    expect(bridge.available()).toBe(false);
    expect(await bridge.send('indexFigures', [1])).toBe('unsupported');
    zotero.Neo = { reader: {} };
    expect(bridge.available()).toBe(true);
    expect(await bridge.send('compareFigures', [1])).toBe('unsupported');
    zotero.Neo = undefined;
    expect(bridge.available()).toBe(false);
  });

  it('sends unique active PDF keys across parents and direct attachments', async () => {
    const { zotero, bridge } = fixture();
    const indexFigures = vi.fn((_keys: string[]) => {});
    zotero.ZoteroNeo = { api: { indexFigures } };
    expect(await bridge.send('indexFigures', [1, 2, 3, 10, 1])).toBe('sent');
    expect(indexFigures).toHaveBeenCalledOnce();
    expect(new Set(indexFigures.mock.calls[0]![0])).toEqual(new Set(['PDFONE', 'PDFTWO']));
    expect(await bridge.send('indexFigures', [3, 12, 13, 14])).toBe('empty');
  });

  it('clones attachment keys into the receiving API compartment', async () => {
    const { zotero, bridge } = fixture();
    const indexFigures = vi.fn((_keys: string[]) => {});
    const api = { indexFigures };
    const cloned = ['CLONED'];
    const cloneInto = vi.fn(() => cloned);
    vi.stubGlobal('Components', { utils: { cloneInto } });
    try {
      zotero.ZoteroNeo = { api };
      expect(await bridge.send('indexFigures', [1])).toBe('sent');
      expect(cloneInto).toHaveBeenCalledWith(['PDFONE', 'PDFTWO'], api);
      expect(indexFigures).toHaveBeenCalledWith(cloned);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('propagates dispatch errors and rechecks an uninstalled API after loading', async () => {
    const { zotero, bridge } = fixture();
    zotero.ZoteroNeo = {
      api: {
        indexFigures: () => {
          throw new Error('failed');
        },
      },
    };
    await expect(bridge.send('indexFigures', [1])).rejects.toThrow('failed');
    const getAsync = zotero.Items.getAsync;
    zotero.Items.getAsync = async (ids) => {
      const result = await getAsync(ids);
      zotero.ZoteroNeo = undefined;
      return result;
    };
    expect(await bridge.send('indexFigures', [1])).toBe('unsupported');
  });
});
