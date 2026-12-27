import type { NativeItem, ZoteroData } from './data';

export const NEO_HOST_CHANGED = 'zotero-neo-host-changed';
const LEGACY_API_CHANGED = 'zotero-neo-reader-api-changed';
const FIGURES = 'figures.index';

declare const Services: {
  obs: {
    addObserver(listener: () => void, topic: string): void;
    removeObserver(listener: () => void, topic: string): void;
  };
};

export interface NeoBridge {
  available(): boolean;
  subscribe(listener: () => void): () => void;
  send(action: FigureAction, ids: readonly number[]): Promise<'sent' | 'unsupported' | 'empty'>;
}

type FigureAction = 'indexFigures' | 'compareFigures';
type LegacyApi = Partial<Record<FigureAction, (attachmentKeys: string[]) => unknown>>;
export interface NeoSource {
  ZoteroNeo?: LegacyApi & { host?: unknown; api?: LegacyApi };
  Neo?: LegacyApi;
}

interface ZoteroItemRef {
  readonly libraryID: number;
  readonly key: string;
}

interface FigureOptions {
  readonly items: readonly ZoteroItemRef[];
  window?: Window;
}

interface FiguresApi {
  enqueueBatchIndex(options: FigureOptions & { force?: boolean; showProgress?: boolean }): unknown;
  openComparison(options: FigureOptions & { groupName?: string }): unknown;
}

export interface NeoCapability<Api extends object = object> {
  readonly id: string;
  readonly version: number;
  readonly providerId: string;
  readonly instanceId: string;
  readonly api: Api;
}

export interface NeoHostHeader {
  readonly version: 1;
}

interface JumpHost extends NeoHostHeader {
  jump: {
    navigate(request: {
      sourceWindow: Window;
      source: string;
      target: { libraryID: number; itemID: number; attachmentKey?: string };
    }): Promise<{
      kind: 'completed' | 'unchanged' | 'cancelled' | 'stale' | 'unavailable' | 'failed';
      error?: unknown;
    }>;
  };
}

interface FiguresHost extends NeoHostHeader {
  getCapability(id: string, version: number): NeoCapability<FiguresApi> | undefined;
  onCapabilityChange(
    id: string,
    listener: (event: { kind: 'ready' | 'retired'; capability: NeoCapability }) => void,
  ): () => void;
}

type LegacyMain = Window & {
  ZoteroPane?: { getSelectedLibraryIDs?(): readonly number[] };
};
type FiguresSource = ZoteroData & NeoSource & { getMainWindow?(): Window | null | undefined };

export function hostV1(host: unknown): NeoHostHeader | undefined {
  return (host as Partial<NeoHostHeader> | null)?.version === 1
    ? (host as NeoHostHeader)
    : undefined;
}

/** Only an active workspace tab can be restored as a global history location. */
export async function openWorkspacePDF(
  zotero: ZoteroData & NeoSource,
  owner: Window & { Zotero_Tabs?: { selectedType: string } },
  attachment: NativeItem,
): Promise<boolean> {
  const host = hostV1(zotero.ZoteroNeo?.host) as Partial<JumpHost> | undefined;
  if (!host?.jump || owner.Zotero_Tabs?.selectedType !== 'zoterobases') return false;
  const result = await host.jump.navigate({
    sourceWindow: owner,
    source: 'bases.open-pdf',
    target: {
      libraryID: attachment.libraryID,
      itemID: attachment.id,
      attachmentKey: attachment.key,
    },
  });
  if (result.kind === 'failed') throw result.error;
  // A missing local file still needs Zotero's native download prompt. Do
  // not replay an action after a newer tab selection or host retirement.
  return (
    result.kind !== 'unavailable' ||
    owner.closed ||
    owner.Zotero_Tabs.selectedType !== 'zoterobases'
  );
}

function figuresHost(header: unknown): FiguresHost | undefined {
  const host = hostV1(header) as Partial<FiguresHost> | undefined;
  if (typeof host?.getCapability === 'function' && typeof host.onCapabilityChange === 'function')
    return host as FiguresHost;
}

function figures(host: FiguresHost | undefined): NeoCapability<FiguresApi> | undefined {
  const capability = host?.getCapability(FIGURES, 1);
  return capability?.id === FIGURES && capability.version === 1 ? capability : undefined;
}

function cloneIntoApi<T extends object>(value: T, api: object): T {
  const { Components } = globalThis as typeof globalThis & {
    Components?: {
      utils: {
        cloneInto<U>(object: U, target: object): U;
        waiveXrays?<U>(object: U): U;
      };
    };
  };
  if (!Components) return value;
  const { utils } = Components;
  const cloned = utils.cloneInto(value, api);
  return utils.waiveXrays?.(cloned) ?? cloned;
}

export function createNeoBridge(zotero: FiguresSource, owner: Window): NeoBridge {
  const legacy = () => {
    const namespace = zotero.ZoteroNeo ?? zotero.Neo;
    return zotero.ZoteroNeo?.api ?? namespace;
  };

  return {
    available() {
      const header = zotero.ZoteroNeo?.host;
      if (header === undefined) return !!legacy();
      const api = figures(figuresHost(header))?.api;
      return (
        typeof api?.enqueueBatchIndex === 'function' && typeof api.openComparison === 'function'
      );
    },
    subscribe(listener) {
      let header: unknown;
      let removeSource: (() => void) | undefined;
      function followHost(): void {
        const next = zotero.ZoteroNeo?.host;
        if (removeSource && next === header) return;
        removeSource?.();
        removeSource = undefined;
        header = next;
        const host = figuresHost(next);
        if (host) {
          removeSource = host.onCapabilityChange(FIGURES, ({ capability }) => {
            if (zotero.ZoteroNeo?.host === host && capability.version === 1) listener();
          });
        } else if (next === undefined) {
          const observeLegacy = () => {
            if (zotero.ZoteroNeo?.host === undefined) listener();
          };
          Services.obs.addObserver(observeLegacy, LEGACY_API_CHANGED);
          removeSource = () => Services.obs.removeObserver(observeLegacy, LEGACY_API_CHANGED);
        }
      }
      function observeHost(): void {
        followHost();
        listener();
      }
      followHost();
      Services.obs.addObserver(observeHost, NEO_HOST_CHANGED);
      return () => {
        Services.obs.removeObserver(observeHost, NEO_HOST_CHANGED);
        removeSource?.();
        removeSource = undefined;
        header = undefined;
      };
    },
    async send(action, ids) {
      const header = zotero.ZoteroNeo?.host;
      const host = figuresHost(header);
      const capability = figures(host);
      const modern = capability?.api;
      const old = header === undefined ? legacy() : undefined;
      const index = action === 'indexFigures';
      const dispatch = modern
        ? index
          ? modern.enqueueBatchIndex
          : modern.openComparison
        : old?.[action];
      if (typeof dispatch !== 'function' || owner.closed) return 'unsupported';
      if (!ids.length) return 'empty';
      const isCurrent = () =>
        !owner.closed &&
        zotero.ZoteroNeo?.host === header &&
        (host ? figures(host) === capability : legacy() === old && old?.[action] === dispatch);
      try {
        const items = await zotero.Items.getAsync([...new Set(ids)]);
        if (!isCurrent()) return 'unsupported';
        const parents = items.filter((item) => !item.deleted && item.isRegularItem());
        if (parents.length) {
          await zotero.Items.loadDataTypes(parents, ['childItems']);
          if (!isCurrent()) return 'unsupported';
        }
        const attachmentIDs = new Set<number>();
        const attachments: NativeItem[] = [];
        for (const item of items) {
          if (item.deleted) continue;
          if (item.isAttachment()) attachments.push(item);
          else if (item.isRegularItem()) {
            for (const id of item.getAttachments(false)) attachmentIDs.add(id);
          }
        }
        if (attachmentIDs.size) {
          attachments.push(...(await zotero.Items.getAsync([...attachmentIDs])));
          if (!isCurrent()) return 'unsupported';
        }
        const refs = new Map<string, ZoteroItemRef>();
        for (const item of attachments) {
          const { libraryID, key } = item;
          if (
            item.deleted ||
            !item.isPDFAttachment() ||
            !Number.isSafeInteger(libraryID) ||
            libraryID < 1 ||
            !key ||
            !/^[A-Z0-9]{8}$/u.test(key)
          )
            continue;
          refs.set(`${libraryID}:${key}`, { libraryID, key });
        }
        if (!refs.size) return 'empty';
        if (modern) {
          const items = [...refs.values()];
          const request: FigureOptions & { showProgress?: boolean } = cloneIntoApi(
            index ? { items, showProgress: true } : { items },
            modern,
          );
          // Clone data only: a real chrome window must retain its identity across compartments.
          request.window = owner;
          if (index) await modern.enqueueBatchIndex(request);
          else await modern.openComparison(request);
        } else if (old) {
          // Legacy Neo resolves bare keys against the active Main's selected library.
          const main = (zotero.getMainWindow?.() ?? owner) as LegacyMain;
          const libraries = main.ZoteroPane?.getSelectedLibraryIDs?.();
          const keys: string[] = [];
          if (main.closed || libraries?.length !== 1) return 'unsupported';
          for (const { libraryID, key } of refs.values()) {
            if (libraries[0] !== libraryID) return 'unsupported';
            keys.push(key);
          }
          await old[action]!.call(old, cloneIntoApi(keys, old));
        }
        return isCurrent() ? 'sent' : 'unsupported';
      } catch (error) {
        if (!isCurrent()) return 'unsupported';
        throw error;
      }
    },
  };
}
