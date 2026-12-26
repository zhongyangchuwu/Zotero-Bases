import type { NativeItem, ZoteroData } from './data';

const API_CHANGED = 'zotero-neo-reader-api-changed';

declare const Services: {
  obs: {
    addObserver(listener: () => void, topic: string): void;
    removeObserver(listener: () => void, topic: string): void;
  };
};

export interface NeoBridge {
  available(): boolean;
  subscribe(listener: () => void): () => void;
  send(
    action: 'indexFigures' | 'compareFigures',
    ids: readonly number[],
  ): Promise<'sent' | 'unsupported' | 'empty'>;
}

type NeoAction = (attachmentKeys: string[]) => unknown;
type NeoNamespace = {
  api?: Partial<Record<'indexFigures' | 'compareFigures', NeoAction>>;
} & Partial<Record<'indexFigures' | 'compareFigures', NeoAction>>;

type NeoZotero = ZoteroData & { ZoteroNeo?: NeoNamespace; Neo?: NeoNamespace };

export function createNeoBridge(zotero: ZoteroData): NeoBridge {
  const host = zotero as NeoZotero;
  const namespace = () => host.ZoteroNeo ?? host.Neo;
  return {
    available: () => !!namespace(),
    subscribe(listener) {
      Services.obs.addObserver(listener, API_CHANGED);
      return () => Services.obs.removeObserver(listener, API_CHANGED);
    },
    async send(action, ids) {
      const neo = namespace();
      const api = neo?.api ?? neo;
      if (!api || typeof api[action] !== 'function') return 'unsupported';
      if (!ids.length) return 'empty';
      const items = await zotero.Items.getAsync([...new Set(ids)]);
      const parents = items.filter((item) => !item.deleted && item.isRegularItem());
      if (parents.length) await zotero.Items.loadDataTypes(parents, ['childItems']);
      const attachmentIDs = new Set<number>();
      const attachments: NativeItem[] = [];
      for (const item of items) {
        if (item.deleted) continue;
        if (item.isAttachment()) attachments.push(item);
        else if (item.isRegularItem()) {
          for (const id of item.getAttachments(false)) attachmentIDs.add(id);
        }
      }
      if (attachmentIDs.size)
        attachments.push(...(await zotero.Items.getAsync([...attachmentIDs])));
      const keys = [
        ...new Set(
          attachments
            .filter((item) => !item.deleted && item.isPDFAttachment() && item.key)
            .map((item) => item.key!),
        ),
      ];
      if (!keys.length) return 'empty';
      // Recheck after async item loading: the add-on may have been disabled or replaced.
      const current = namespace();
      const currentApi = current?.api ?? current;
      const send = currentApi?.[action];
      if (!currentApi || typeof send !== 'function') return 'unsupported';
      const components = (
        globalThis as typeof globalThis & {
          Components?: { utils: { cloneInto<T>(value: T, target: object): T } };
        }
      ).Components;
      const argument = components ? components.utils.cloneInto(keys, currentApi) : keys;
      await send.call(currentApi, argument);
      return 'sent';
    },
  };
}
