import type { LaunchRegistration } from './launch';
import {
  hostV1,
  NEO_HOST_CHANGED,
  type NeoCapability,
  type NeoHostHeader,
  type NeoSource,
} from './neo';

const WORKSPACE = 'bases.workspace';
const OPEN = 'bases.open';
const PALETTE = 'bases.commands';

type Cleanup = () => void;
interface CommandContext {
  readonly window: Window;
  readonly surface: string;
  readonly count: number;
}
interface Command {
  readonly id: string;
  readonly title: string;
  readonly surfaces: readonly string[];
  readonly defaultBinding: string;
  isAvailable(context: CommandContext): boolean;
  run(context: CommandContext): void | Promise<void>;
}
interface WorkspaceHost extends NeoHostHeader {
  registerCapability(capability: NeoCapability): Cleanup;
  registerCommand(command: Command): Cleanup;
  attachCommandSurface(surface: string, owner: Window): Cleanup;
  isBindingClaimed(commandId: string, owner: Window): boolean;
  onHandoverChange(listener: () => void): Cleanup;
  dispatchKey(event: KeyboardEvent, context: Omit<CommandContext, 'count'>): boolean;
}

interface WorkspaceSurface {
  openPalette(): void;
  setBindingClaimed(claimed: boolean): void;
}
export interface NeoWorkspaceCommands {
  attach(
    owner: Window,
    surface: WorkspaceSurface,
  ): {
    dispatch(event: KeyboardEvent): boolean;
    dispose(): void;
  };
  dispose(): void;
}
interface WorkspaceIntegration {
  readonly providerId: string;
  readonly instanceId: string;
  readonly api: LaunchRegistration['api'];
  resolveOwner(window: Window, surface: string): Window | undefined;
  open(owner: Window, isAuthorized: () => boolean): Promise<void>;
  report(error: unknown): void;
}

interface Connection {
  readonly host: WorkspaceHost;
  readonly cleanups: Cleanup[];
  readonly surfaces: Map<Window, Cleanup>;
}

declare const Services: {
  obs: {
    addObserver(listener: () => void, topic: string): void;
    removeObserver(listener: () => void, topic: string): void;
  };
};

export function resolveNeoWorkspaceOwner<Main extends Window>(
  window: Window,
  surface: string,
  isMain: (window: Window | null | undefined) => window is Main,
): Main | undefined {
  if (isMain(window)) return window;
  if (surface !== 'reader' || window.closed) return;
  // Reader commands originate from the PDF view, which can be inside a chrome browser.
  const view = window as Window & {
    browsingContext?: { top?: { embedderElement?: { ownerGlobal?: Window } } };
  };
  try {
    const top = view.top;
    if (isMain(top)) return top;
    const chrome = view.browsingContext?.top?.embedderElement?.ownerGlobal;
    if (isMain(chrome)) return chrome;
    const opener = chrome?.opener ?? top?.opener ?? view.opener;
    if (isMain(opener)) return opener;
  } catch {
    // A detached or inaccessible Reader has no command owner.
  }
}

export function registerNeoWorkspace(
  zotero: NeoSource,
  integration: WorkspaceIntegration,
): NeoWorkspaceCommands {
  const mounted = new Map<Window, WorkspaceSurface>();
  let connection: Connection | undefined;
  let disposed = false;

  function updateClaims(): void {
    for (const [owner, surface] of mounted)
      surface.setBindingClaimed(!!connection?.host.isBindingClaimed(PALETTE, owner));
  }

  function disconnect(): void {
    const previous = connection;
    connection = undefined;
    if (previous) {
      for (const release of previous.surfaces.values()) release();
      for (const release of previous.cleanups.reverse()) release();
    }
    updateClaims();
  }

  function attachOwner(current: Connection, owner: Window): void {
    const release = current.host.attachCommandSurface(WORKSPACE, owner);
    if (connection === current && mounted.has(owner)) current.surfaces.set(owner, release);
    else release();
  }

  function refresh(): void {
    const host = hostV1(zotero.ZoteroNeo?.host) as WorkspaceHost | undefined;
    if (disposed || host === connection?.host) return;
    disconnect();
    if (disposed || connection || !host || host !== zotero.ZoteroNeo?.host) return;
    const current: Connection = { host, cleanups: [], surfaces: new Map() };
    connection = current;
    function retain(release: Cleanup): boolean {
      if (connection === current) {
        current.cleanups.push(release);
        return true;
      }
      release();
      return false;
    }
    try {
      const releaseOpen = host.registerCommand({
        id: OPEN,
        title: 'Open Zotero Bases',
        surfaces: ['main', 'reader'],
        defaultBinding: '<leader>ob',
        isAvailable: ({ window, surface }) => !!integration.resolveOwner(window, surface),
        async run({ window, surface }) {
          const owner = integration.resolveOwner(window, surface);
          if (connection === current && owner)
            await integration.open(owner, () => connection === current);
        },
      });
      if (!retain(releaseOpen)) return;
      const releasePalette = host.registerCommand({
        id: PALETTE,
        title: 'Open Bases command palette',
        surfaces: [WORKSPACE],
        defaultBinding: '<C-k>',
        isAvailable: ({ window }) => mounted.has(window),
        run: ({ window }) => {
          if (connection === current) mounted.get(window)?.openPalette();
        },
      });
      if (!retain(releasePalette)) return;
      for (const owner of mounted.keys()) {
        attachOwner(current, owner);
        if (connection !== current) return;
      }
      if (!retain(host.onHandoverChange(updateClaims))) return;
      const releaseCapability = host.registerCapability({
        id: WORKSPACE,
        version: 1,
        providerId: integration.providerId,
        instanceId: integration.instanceId,
        api: integration.api,
      });
      if (!retain(releaseCapability)) return;
      updateClaims();
    } catch (error) {
      if (connection === current) disconnect();
      integration.report(error);
    }
  }

  Services.obs.addObserver(refresh, NEO_HOST_CHANGED);
  refresh();
  return {
    attach(owner, surface) {
      mounted.set(owner, surface);
      if (connection) attachOwner(connection, owner);
      updateClaims();
      const context = { window: owner, surface: WORKSPACE };
      return {
        dispatch(event) {
          return mounted.get(owner) === surface && !!connection?.host.dispatchKey(event, context);
        },
        dispose() {
          if (mounted.get(owner) !== surface) return;
          mounted.delete(owner);
          const current = connection;
          const release = current?.surfaces.get(owner);
          current?.surfaces.delete(owner);
          release?.();
          surface.setBindingClaimed(false);
        },
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      Services.obs.removeObserver(refresh, NEO_HOST_CHANGED);
      disconnect();
      mounted.clear();
    },
  };
}
