import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NativeItem, ZoteroData } from '../src/data';
import { createNeoBridge, type NeoCapability, type NeoSource } from '../src/neo';
import { installNeoObservers } from './neo-host-fixture';

type TestItem = Partial<NativeItem> & { id: number };
function item(
  id: number,
  options: {
    key?: string;
    libraryID?: number;
    deleted?: boolean;
    pdf?: boolean;
    children?: number[];
    attachment?: boolean;
  } = {},
): TestItem {
  return {
    id,
    key: options.key,
    libraryID: options.libraryID ?? 1,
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
    [10, item(10, { attachment: true, pdf: true, key: 'PDFONE00' })],
    [11, item(11, { attachment: true, pdf: true, key: 'PDFTWO00' })],
    [12, item(12, { attachment: true, pdf: true, key: 'DELETED0', deleted: true })],
    [13, item(13, { attachment: true, key: 'HTML0000' })],
    [14, item(14, { attachment: true, pdf: true })],
    [15, item(15, { attachment: true, pdf: true, key: 'TRASHED0' })],
    [16, item(16, { attachment: true, pdf: true, key: 'PDFONE00', libraryID: 7 })],
  ]);
  const owner = { closed: false } as Window;
  const main = { closed: false, ZoteroPane: { getSelectedLibraryIDs: () => [1] } };
  const zotero = {
    Items: {
      getAsync: async (ids: number[]) =>
        ids.flatMap((id) => (items.get(id) ? [items.get(id)!] : [])),
      loadDataTypes: async () => {},
    },
    getMainWindow: () => main,
  };
  const source = zotero as typeof zotero & NeoSource;
  return { source, owner, bridge: createNeoBridge(source as unknown as ZoteroData, owner) };
}

function figuresHost() {
  type Change = { kind: 'ready' | 'retired'; capability: NeoCapability };
  const listeners = new Set<(change: Change) => void>();
  const capabilities = new Map<number, NeoCapability>();
  const host = {
    version: 1,
    getCapability: (id: string, version: number) =>
      id === 'figures.index' ? capabilities.get(version) : undefined,
    onCapabilityChange(id: string, listener: (change: Change) => void) {
      if (id !== 'figures.index') throw new Error(`Unexpected capability subscription: ${id}`);
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    host,
    publish(api: object, version = 1) {
      const capability = {
        id: 'figures.index',
        version,
        providerId: 'neo',
        instanceId: 'neo-1',
        api,
      };
      capabilities.set(version, capability);
      for (const listener of listeners) listener({ kind: 'ready', capability });
      return () => {
        capabilities.delete(version);
        for (const listener of listeners) listener({ kind: 'retired', capability });
      };
    },
  };
}

const HOST_CHANGED = 'zotero-neo-host-changed';
const LEGACY_CHANGED = 'zotero-neo-reader-api-changed';

afterEach(() => vi.unstubAllGlobals());

describe('Neo bridge', () => {
  it('uses a legacy API only in the absence of a host and refuses wrong-library bare keys', async () => {
    const { source, bridge } = fixture();
    const indexFigures = vi.fn();
    expect(bridge.available()).toBe(false);
    expect(await bridge.send('indexFigures', [1])).toBe('unsupported');
    source.Neo = { indexFigures };
    expect(await bridge.send('indexFigures', [1])).toBe('sent');
    expect(indexFigures).toHaveBeenCalledWith(['PDFONE00', 'PDFTWO00']);
    indexFigures.mockClear();
    expect(await bridge.send('indexFigures', [1, 16])).toBe('unsupported');
    expect(indexFigures).not.toHaveBeenCalled();
    source.ZoteroNeo = { host: { version: 2 }, api: { indexFigures } };
    expect(bridge.available()).toBe(false);
    expect(await bridge.send('indexFigures', [1])).toBe('unsupported');
    source.ZoteroNeo.host = figuresHost().host;
    expect(await bridge.send('indexFigures', [1])).toBe('unsupported');
    expect(indexFigures).not.toHaveBeenCalled();
  });

  it('clones only data into the capability compartment and sends unique exact refs with the real owner', async () => {
    const { source, owner, bridge } = fixture();
    const provider = figuresHost();
    const api = {
      enqueueBatchIndex: vi.fn<(request: { window: Window }) => void>(),
      openComparison: vi.fn(),
    };
    provider.publish(api);
    const cloneInto = vi.fn((value: object) => structuredClone(value));
    vi.stubGlobal('Components', { utils: { cloneInto } });
    source.ZoteroNeo = { host: provider.host };

    const items = [
      { libraryID: 1, key: 'PDFONE00' },
      { libraryID: 7, key: 'PDFONE00' },
      { libraryID: 1, key: 'PDFTWO00' },
    ];
    expect(await bridge.send('indexFigures', [1, 2, 3, 10, 16, 1])).toBe('sent');
    expect(cloneInto).toHaveBeenCalledWith({ items, showProgress: true }, api);
    expect(api.enqueueBatchIndex).toHaveBeenCalledWith({
      items,
      showProgress: true,
      window: owner,
    });
    expect(api.enqueueBatchIndex.mock.calls[0]![0].window).toBe(owner);
    expect(await bridge.send('compareFigures', [16])).toBe('sent');
    expect(api.openComparison).toHaveBeenCalledWith({ items: [items[1]], window: owner });
    expect(await bridge.send('compareFigures', [3, 12, 13, 14])).toBe('empty');
    expect(api.openComparison).toHaveBeenCalledTimes(1);
  });

  it('follows host and v1 capability changes, and restores the legacy observer after withdrawal', () => {
    const notify = installNeoObservers();
    const { source, bridge } = fixture();
    const provider = figuresHost();
    const availability: boolean[] = [];
    const dispose = bridge.subscribe(() => availability.push(bridge.available()));
    source.Neo = { indexFigures: vi.fn() };
    notify(LEGACY_CHANGED);
    source.ZoteroNeo = { host: provider.host };
    notify(HOST_CHANGED);
    notify(LEGACY_CHANGED);
    const api = { enqueueBatchIndex: vi.fn(), openComparison: vi.fn() };
    provider.publish(api, 2);
    const retire = provider.publish(api);
    retire();
    source.ZoteroNeo = undefined;
    notify(HOST_CHANGED);
    source.Neo = undefined;
    notify(LEGACY_CHANGED);
    dispose();
    notify(HOST_CHANGED);
    notify(LEGACY_CHANGED);
    expect(availability).toEqual([true, false, true, false, true, false]);
  });

  it('does not redirect an in-flight action to a replacement provider or a legacy API', async () => {
    const { source, bridge } = fixture();
    const provider = figuresHost();
    const api = { enqueueBatchIndex: vi.fn(), openComparison: vi.fn() };
    const retire = provider.publish(api);
    const legacy = vi.fn();
    source.ZoteroNeo = { host: provider.host, api: { indexFigures: legacy } };
    source.Items.loadDataTypes = async () => {
      retire();
      provider.publish(api);
    };
    expect(await bridge.send('indexFigures', [1])).toBe('unsupported');
    expect(api.enqueueBatchIndex).not.toHaveBeenCalled();
    expect(legacy).not.toHaveBeenCalled();
  });

  it('clones legacy keys, propagates real errors, and rechecks an uninstalled legacy API', async () => {
    const { source, bridge } = fixture();
    const indexFigures = vi.fn((_keys: string[]) => {
      throw new Error('failed');
    });
    const api = { indexFigures };
    const cloned = ['CLONED'];
    const cloneInto = vi.fn(() => cloned);
    vi.stubGlobal('Components', { utils: { cloneInto } });
    source.ZoteroNeo = { api };
    await expect(bridge.send('indexFigures', [1])).rejects.toThrow('failed');
    expect(cloneInto).toHaveBeenCalledWith(['PDFONE00', 'PDFTWO00'], api);
    expect(indexFigures).toHaveBeenCalledWith(cloned);

    const getAsync = source.Items.getAsync;
    source.Items.getAsync = async (ids) => {
      const result = await getAsync(ids);
      source.ZoteroNeo = undefined;
      return result;
    };
    expect(await bridge.send('indexFigures', [1])).toBe('unsupported');
    expect(indexFigures).toHaveBeenCalledTimes(1);
  });
});
