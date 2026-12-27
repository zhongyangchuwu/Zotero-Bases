import { createConfigurationBackup } from './backup';
import { createConfig, decodeSyncSnapshot, SCHEMA_PREF, VIEWS_PREF } from './config';
import type { WorkspaceHost } from './contracts';
import {
  createPropertyValidation,
  createWorkspaceHost,
  type LibraryOwner,
  type Prefs,
  type ZoteroData,
} from './data';
import {
  createGlobalPreferenceStore,
  resolveLanguage,
  type GlobalPreferenceStore,
} from './global-preferences';
import { publishLaunchAPI, type BasesAPIHost, type LaunchRegistration } from './launch';
import type { NeoSource } from './neo';
import {
  registerNeoWorkspace,
  resolveNeoWorkspaceOwner,
  type NeoWorkspaceCommands,
} from './neo-workspace';
import { createNoteLifetime } from './note-lifetime';
import { createPageCache, removePageCache } from './page-cache';
import { createReviewHost, type ReviewZotero } from './review-native';
import { mountPreferences } from './preferences';
import { createSyncController, type SyncPort } from './sync';
import {
  createNativeSyncTransport,
  type NativeSyncIO,
  type NativeSyncPaths,
  type NativeSyncZotero,
} from './sync-native';
import { mountWorkspace } from './workspace';

const NAME = 'Zotero Bases';
const TAB_TYPE = 'zoterobases';
const POPUP_URI = 'chrome://zotero-bases/content/window.xhtml';
const HTML = 'http://www.w3.org/1999/xhtml';
const PANE_ID = 'zotero-bases-prefs';
const PANE_MOUNT = Symbol.for('zotero-bases.mount-preference-pane');
const ADDON_UNINSTALL = 6;
const NATIVE_COLORS = [
  ['background', '--color-background'],
  ['surface', '--material-sidepane'],
  ['text', '--fill-primary'],
  ['muted', '--fill-secondary'],
  ['border', '--color-panedivider'],
  ['accent', '--color-accent'],
  ['selection', '--color-accent10'],
] as const;

type RootData = { readonly id: string; readonly rootURI: string };
interface Tabs {
  readonly numTabs: number;
  readonly selectedID: string;
  readonly selectedIsLibrary: boolean;
  addLibraryTab(options: { select: boolean }): string;
  add(options: { type: string; title: string; data: object; onClose: () => void }): {
    id: string;
    container: Element;
  };
  select(id: string): void;
  close(id: string, options: { skipHistory: boolean }): void;
}
type Main = Window & {
  ZoteroPane: LibraryOwner['ZoteroPane'] & {
    readonly loadedPromise: Promise<void>;
    lastFocusedElement?: Element | null;
    waitForLibraryView(tabID: string): Promise<unknown>;
    openNote(id: number, options: { openInWindow: true }): Promise<unknown>;
  };
  Zotero_Tabs: Tabs;
};
interface MenuContext {
  readonly menuElem: Element;
}
interface WindowObserver {
  observe(subject: object, topic: string): void;
}
interface Popup {
  window: Window;
  ready: Promise<void>;
  detach: () => void;
}
interface NativeTab {
  id: string;
  focus: () => void;
  dispose: () => void;
}
interface Session {
  owner: Main;
  tabs: Tabs;
  host: WorkspaceHost;
  tab?: NativeTab;
  popup?: Popup;
}

declare const Zotero: ReviewZotero &
  NativeSyncZotero &
  NeoSource &
  BasesAPIHost & {
    readonly Prefs: Prefs & { get(name: 'fontSize'): number };
    readonly initializationPromise: Promise<unknown>;
    readonly uiReadyPromise: Promise<unknown>;
    readonly Keys: { getKeyForCommand(command: string): string };
    readonly DragDrop: {
      getDataFromDataTransfer(transfer: DataTransfer): {
        dataType: string;
        data: readonly { path: string }[];
      };
    };
    readonly locale: string;
    getMainWindow(): Window | null;
    getMainWindows(): Window[];
    readonly UIProperties: { registerRoot(root: Element): void };
    launchURL(url: string): void;
    readonly PreferencePanes: {
      register(options: {
        pluginID: string;
        id: string;
        src: string;
        label: string;
      }): Promise<string>;
      unregister(id: string): void;
    };
    readonly Utilities: ZoteroData['Utilities'] & {
      Internal: ZoteroData['Utilities']['Internal'] & { openPreferences(id: string): void };
    };
    [PANE_MOUNT]?: (root: HTMLElement) => void;
    readonly MenuManager: {
      registerMenu(options: {
        menuID: string;
        pluginID: string;
        target: 'main/menubar/tools';
        menus: readonly {
          menuType: 'menuitem';
          onShowing(event: Event, context: MenuContext): void;
          onCommand(event: Event, context: MenuContext): void;
        }[];
      }): string | false;
      unregisterMenu(id: string): boolean;
    };
    logError(error: unknown): void;
  };
declare const IOUtils: NativeSyncIO;
declare const PathUtils: NativeSyncPaths;
declare const Services: {
  io: { newURI(uri: string): object };
  uuid: { generateUUID(): { toString(): string } };
  ww: {
    openWindow(owner: Window, uri: string, name: string, features: string, args: null): Window;
    registerNotification(observer: WindowObserver): void;
    unregisterNotification(observer: WindowObserver): void;
  };
};
declare const Components: {
  classes: {
    '@mozilla.org/addons/addon-manager-startup;1': {
      getService(type: unknown): {
        registerChrome(uri: object, registrations: string[][]): { destruct(): void };
      };
    };
    '@mozilla.org/widget/clipboardhelper;1': {
      getService(type: unknown): { copyString(text: string): void };
    };
  };
  interfaces: { amIAddonManagerStartup: unknown; nsIClipboardHelper: unknown };
  utils: {
    cloneInto<T>(value: T, target: object): T;
    isDeadWrapper(value: object): boolean;
  };
};

const sessions = new Map<Window, Session>();
let registration: { destruct(): void } | undefined;
let openAtStartup = false;
let notes: ReturnType<typeof createNoteLifetime> | undefined;
let menu: string | undefined;
let librarySync: (SyncPort & { stop(): void }) | undefined;
let launch: LaunchRegistration | undefined;
let neoWorkspace: NeoWorkspaceCommands | undefined;
let paneID: string | undefined;
let paneRegistration = Promise.resolve();
let globalStore: GlobalPreferenceStore | undefined;
const preferenceMounts = new Map<HTMLElement, () => void>();

export function install(): void {
  globalPreferences();
}

function globalPreferences() {
  return (globalStore ??= createGlobalPreferenceStore(Zotero.Prefs));
}

function openPreferences(): void {
  void paneRegistration
    .then(() => {
      if (paneID) Zotero.Utilities.Internal.openPreferences(paneID);
    })
    .catch((error) => Zotero.logError(error));
}

function mountPreferencePane(root: HTMLElement): void {
  if (!registration || preferenceMounts.has(root)) return;
  guarded(() => {
    const sync = startLibrarySync();
    const { validate } = createPropertyValidation(Zotero);
    const unmount = mountPreferences(root, {
      store: globalPreferences(),
      hostLocale: () => Zotero.locale,
      sync,
      backup: createConfigurationBackup(Zotero.Prefs, validate),
    });
    const dispose = () => {
      preferenceMounts.delete(root);
      root.removeEventListener('unload', dispose);
      unmount();
    };
    preferenceMounts.set(root, dispose);
    root.addEventListener('unload', dispose);
  });
}

function startLibrarySync(): SyncPort & { stop(): void } {
  if (librarySync) return librarySync;
  const prefs = Zotero.Prefs;
  const { validate } = createPropertyValidation(Zotero);
  const config = createConfig(prefs, () => 'user', validate, { initializeDefault: false });
  librarySync = createSyncController({
    prefs,
    transport: createNativeSyncTransport(Zotero, IOUtils, PathUtils),
    readSnapshot: () => {
      const { properties, views } = config.settings();
      return { schema: properties, views };
    },
    decodeSnapshot: (value) => decodeSyncSnapshot(value, validate),
    applySnapshot: config.applySync,
    subscribeSettings: (listener) => {
      const schema = prefs.registerObserver(SCHEMA_PREF, listener, true);
      const views = prefs.registerObserver(VIEWS_PREF, listener, true);
      return () => {
        prefs.unregisterObserver(schema);
        prefs.unregisterObserver(views);
      };
    },
    setTimer: (fn, delay) => {
      const id = setTimeout(fn, delay);
      return () => clearTimeout(id);
    },
    logError: (error) => Zotero.logError(error),
  });
  return librarySync;
}

function language(): 'zh-CN' | 'en' {
  return resolveLanguage('auto', Zotero.locale);
}

function guarded(action: () => void): void {
  try {
    action();
  } catch (error) {
    Zotero.logError(error);
  }
}

function sessionFor(owner: Main): Session {
  let session = sessions.get(owner);
  if (!session) {
    session = {
      owner,
      tabs: owner.Zotero_Tabs,
      host: createWorkspaceHost(Zotero, Zotero.Prefs, owner, Zotero.locale, notes?.track),
    };
    sessions.set(owner, session);
  }
  return session;
}

function mountSurface(session: Session, parent: Element, popOut?: () => void) {
  const root = parent.ownerDocument.createElementNS(HTML, 'div') as HTMLElement;
  root.dataset.zoteroBases = '';
  // Keep wide tables from sizing Zotero's XUL deck, without reanchoring fixed overlays.
  root.style.cssText =
    'flex:1;min-width:0;min-height:0;overflow:auto;width:100%;contain:inline-size style;isolation:isolate;';
  parent.append(root);
  const { owner } = session;
  const pages = createPageCache(Zotero, root.ownerDocument);
  const media = owner.matchMedia('(prefers-color-scheme: dark)');
  // Zotero 11's window-capture handler selects Library before a PDF dragover
  // reaches its original target. Keep the receiving tab under the pointer.
  const keepDropTarget = (event: DragEvent) => {
    if (
      session.tab &&
      session.tabs.selectedIsLibrary &&
      event.dataTransfer?.types.includes('Files')
    ) {
      session.tabs.select(session.tab.id);
    }
  };
  // Zotero selects the destination before detaching the previous reader.
  // Restore keyboard triage only if focus was left in that hidden tab or lost.
  function tabSelectionChanged(event: Event) {
    if (!(event as CustomEvent<{ selected: boolean }>).detail.selected) return;
    const surface = root.querySelector<HTMLElement>(':scope > .zb-workspace[data-triage]');
    if (!surface) return;
    const { activeElement, documentElement, body } = owner.document;
    const focusedTab = activeElement?.closest('tab-content');
    if (
      !activeElement ||
      activeElement === documentElement ||
      activeElement === body ||
      (focusedTab && focusedTab !== parent)
    )
      (
        surface.querySelector<HTMLElement>(
          '.zb-triage-complete:not([hidden]) [data-triage="back"], .zb-reading:not([hidden]) .zb-reading-card',
        ) ?? surface
      ).focus({ preventScroll: true });
  }
  const updateTypography = () => {
    const { fontFamily, fontSize } = owner.getComputedStyle(owner.document.documentElement);
    // Resolve the font scale against the main window's rem, even in the pop-out.
    const size = parseFloat(fontSize) * Zotero.Prefs.get('fontSize');
    root.style.setProperty('--zb-native-font-size', `${size}px`);
    root.style.setProperty('--zb-native-font-family', fontFamily);
  };
  const update = () => {
    const native = owner.getComputedStyle(owner.document.documentElement);
    for (const [name, token] of NATIVE_COLORS) {
      const value = native.getPropertyValue(token).trim();
      if (value) root.style.setProperty(`--zb-native-${name}`, value);
    }
  };
  try {
    update();
    root.addEventListener('UIPropertiesChanged', updateTypography);
    Zotero.UIProperties.registerRoot(root);
    const unmount = mountWorkspace(root, session.host, {
      language: language(),
      neoCommands: neoWorkspace,
      thumbnail: (id, signal) => pages.get(id, signal),
      review: createReviewHost(Zotero, owner),
      async openNote(id) {
        const tracker = notes;
        tracker?.track(await owner.ZoteroPane.openNote(id, { openInWindow: true }));
      },
      popOut,
      sync: librarySync,
      global: globalPreferences(),
      openPreferences,
      copyKeys: {
        citation: Zotero.Keys.getKeyForCommand('copySelectedItemCitationsToClipboard'),
        bibliography: Zotero.Keys.getKeyForCommand('copySelectedItemsToClipboard'),
      },
      droppedFiles(transfer) {
        const drop = Zotero.DragDrop.getDataFromDataTransfer(transfer);
        return drop.dataType === 'application/x-moz-file' ? drop.data.map(({ path }) => path) : [];
      },
      linkActions: {
        open: (url) => guarded(() => Zotero.launchURL(url)),
        copy(text) {
          try {
            const { classes: Cc, interfaces: Ci } = Components;
            Cc['@mozilla.org/widget/clipboardhelper;1']
              .getService(Ci.nsIClipboardHelper)
              .copyString(text);
            return true;
          } catch (error) {
            Zotero.logError(error);
            return false;
          }
        },
      },
    });
    if (popOut) {
      root.addEventListener('dragover', keepDropTarget, true);
      parent.addEventListener('tab-selection-change', tabSelectionChanged);
    }
    media.addEventListener('change', update);
    return {
      focus: () => {
        const surface = root.querySelector<HTMLElement>(':scope > .zb-workspace');
        if (surface && !surface.contains(root.ownerDocument.activeElement))
          surface.focus({ preventScroll: true });
      },
      dispose: () => {
        media.removeEventListener('change', update);
        if (popOut) {
          root.removeEventListener('dragover', keepDropTarget, true);
          parent.removeEventListener('tab-selection-change', tabSelectionChanged);
        }
        root.removeEventListener('UIPropertiesChanged', updateTypography);
        // Zotero restores popup focus from this slot, even after a tab closes.
        // Release only our control, before unmount detaches it from the root.
        if (!owner.closed) {
          const node = owner.ZoteroPane.lastFocusedElement;
          if (node && !Components.utils.isDeadWrapper(node) && root.contains(node))
            owner.ZoteroPane.lastFocusedElement = null;
        }
        unmount();
        pages.dispose();
        root.remove();
      },
    };
  } catch (error) {
    pages.dispose();
    root.remove();
    throw error;
  }
}

async function openPopup(session: Session): Promise<void> {
  if (session.popup && !session.popup.window.closed) {
    session.popup.window.focus();
    return session.popup.ready;
  }
  const window = Services.ww.openWindow(
    session.owner,
    POPUP_URI,
    '_blank',
    'chrome,dialog=no,centerscreen,resizable,titlebar,close,width=1120,height=750',
    null,
  );
  let dispose: (() => void) | undefined;
  let observing = false;
  let resolveReady!: () => void;
  let rejectReady!: (error: unknown) => void;
  const ready = new Promise<void>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  const entry: Popup = {
    window,
    ready,
    detach: () => {
      if (session.popup === entry) session.popup = undefined;
      if (observing) {
        observing = false;
        guarded(() => Services.ww.unregisterNotification(observer));
      }
      window.removeEventListener('DOMContentLoaded', mount);
      dispose?.();
      dispose = undefined;
      rejectReady(new Error('The Zotero Bases window closed before it finished opening'));
    },
  };
  function mount(): void {
    const document = window.document;
    if (session.popup !== entry || document.documentURI !== POPUP_URI || !document.body || dispose)
      return;
    document.documentElement.lang = language();
    try {
      const { focus, dispose: unmount } = mountSurface(session, document.body);
      dispose = unmount;
      const tab = session.tab;
      if (tab) closeTab(session.tabs, tab.id);
      window.focus();
      focus();
      resolveReady();
    } catch (error) {
      rejectReady(error);
      guarded(entry.detach);
      guarded(() => window.close());
    }
  }
  const observer: WindowObserver = {
    observe(subject, topic) {
      if (topic === 'domwindowclosed' && subject === window) guarded(entry.detach);
    },
  };
  session.popup = entry;
  try {
    Services.ww.registerNotification(observer);
    observing = true;
    window.addEventListener('DOMContentLoaded', mount);
    mount();
  } catch (error) {
    rejectReady(error);
    guarded(entry.detach);
    guarded(() => window.close());
  }
  return ready;
}

function closeTab(tabs: Tabs, id: string): void {
  // When Bases is the only tab, keep its owner open for the pop-out and library actions.
  if (tabs.numTabs === 1) tabs.addLibraryTab({ select: false });
  tabs.close(id, { skipHistory: true });
}

function openTab(session: Session): void {
  const { owner } = session;
  const { id, container } = session.tabs.add({
    type: TAB_TYPE,
    title: NAME,
    data: Components.utils.cloneInto({}, owner),
    onClose: () => {
      const tab = session.tab;
      session.tab = undefined;
      if (tab) guarded(tab.dispose);
    },
  });
  try {
    const { focus, dispose } = mountSurface(
      session,
      container,
      () => void openPopup(session).catch((error) => Zotero.logError(error)),
    );
    session.tab = { id, focus, dispose };
    owner.focus();
    session.tabs.select(id);
    focus();
  } catch (error) {
    guarded(() => closeTab(session.tabs, id));
    throw error;
  }
}

function focusSession(session: Session): true | Promise<void> | undefined {
  if (session.owner.closed) return;
  if (session.popup && !session.popup.window.closed) {
    session.popup.window.focus();
    return session.popup.ready;
  }
  if (!session.tab) return;
  session.owner.focus();
  session.tabs.select(session.tab.id);
  session.tab.focus();
  return true;
}

function focusExisting(owner?: Window): true | Promise<void> | undefined {
  const preferred = owner && sessions.get(owner);
  const focused = preferred && focusSession(preferred);
  if (focused) return focused;
  for (const session of sessions.values()) {
    if (session === preferred) continue;
    const focused = focusSession(session);
    if (focused) return focused;
  }
  return undefined;
}

function isMain(window: Window | null | undefined): window is Main {
  return !!window && !window.closed && !!(window as Partial<Main>).ZoteroPane?.loadedPromise;
}

function focusOwnedSession(owner?: Window): true | Promise<void> | undefined {
  const session = owner && sessions.get(owner);
  return session ? focusSession(session) : undefined;
}

function closeSession(owner: Window, nativeClose: boolean): void {
  const session = sessions.get(owner);
  if (!session) return;
  sessions.delete(owner);
  const tab = session.tab;
  session.tab = undefined;
  if (tab) {
    guarded(tab.dispose);
    if (nativeClose && !owner.closed) guarded(() => closeTab(session.tabs, tab.id));
  }
  const popup = session.popup;
  if (popup) {
    guarded(popup.detach);
    if (!popup.window.closed) guarded(() => popup.window.close());
  }
}

export function startup({ id, rootURI }: RootData, reason: number): void {
  if (registration) return;
  const chrome = Components.classes['@mozilla.org/addons/addon-manager-startup;1'].getService(
    Components.interfaces.amIAddonManagerStartup,
  );
  const registered = chrome.registerChrome(Services.io.newURI(`${rootURI}manifest.json`), [
    ['content', 'zotero-bases', 'content/'],
  ]);
  try {
    const menuID = Zotero.MenuManager.registerMenu({
      pluginID: id,
      menuID: 'workspace',
      target: 'main/menubar/tools',
      menus: [
        {
          menuType: 'menuitem',
          onShowing: (_, { menuElem }) => menuElem.setAttribute('label', NAME),
          onCommand: (_, { menuElem }) => {
            const owner = menuElem.ownerDocument.defaultView;
            if (owner && registration === registered)
              void launch?.api.open({ window: owner }).catch((error) => Zotero.logError(error));
          },
        },
      ],
    });
    if (!menuID) throw new Error('Zotero refused the Bases Tools menu');
    menu = menuID;
    registration = registered;
    notes = createNoteLifetime(Zotero.Notifier);
    Zotero[PANE_MOUNT] = mountPreferencePane;
    const defaultMode = () => globalPreferences().read().openMode;
    async function openIn(
      owner: Window,
      mode: 'tab' | 'window',
      findExisting: typeof focusExisting,
      isAuthorized?: () => boolean,
    ): Promise<void> {
      if (!isMain(owner)) throw new Error('Cannot open Zotero Bases in this window');
      await owner.ZoteroPane.loadedPromise;
      if (isAuthorized && !isAuthorized()) return;
      if (owner.closed || registration !== registered)
        throw new Error('Cannot open Zotero Bases in this window');
      const tabs = owner.Zotero_Tabs;
      if (tabs.selectedIsLibrary) await owner.ZoteroPane.waitForLibraryView(tabs.selectedID);
      if (isAuthorized && !isAuthorized()) return;
      if (owner.closed || registration !== registered)
        throw new Error('Cannot open Zotero Bases in this window');
      const focused = findExisting(owner);
      if (focused) {
        if (focused !== true) await focused;
        return;
      }
      const session = sessionFor(owner);
      startLibrarySync();
      if (mode === 'tab') openTab(session);
      else await openPopup(session);
    }
    launch = publishLaunchAPI(Zotero, {
      ready: Zotero.initializationPromise,
      focusExisting,
      resolveOwner: (requested) => {
        const owner = isMain(requested) ? requested : Zotero.getMainWindow();
        return isMain(owner) ? owner : null;
      },
      defaultMode,
      open: (owner, mode) => openIn(owner, mode, focusExisting),
    });
    neoWorkspace = registerNeoWorkspace(Zotero, {
      providerId: id,
      instanceId: Services.uuid.generateUUID().toString(),
      api: launch.api,
      resolveOwner: (window, surface) => resolveNeoWorkspaceOwner(window, surface, isMain),
      async open(owner, isAuthorized) {
        await Zotero.initializationPromise;
        if (registration === registered && isAuthorized())
          await openIn(owner, defaultMode(), focusOwnedSession, isAuthorized);
      },
      report: (error) => Zotero.logError(error),
    });
    paneRegistration = paneRegistration
      .then(async () => {
        if (registration !== registered) return;
        const pane = await Zotero.PreferencePanes.register({
          id: PANE_ID,
          pluginID: id,
          src: `${rootURI}content/preferences.xhtml`,
          label: NAME,
        });
        if (registration === registered) paneID = pane;
        else Zotero.PreferencePanes.unregister(pane);
      })
      .catch((error) => Zotero.logError(error));
    // Opening later main windows (including note editors) must never steal focus.
    openAtStartup = reason === 1 && globalPreferences().read().openOnStartup;
    // The first window can finish loading before Zotero starts active extensions.
    if (openAtStartup) {
      const window = Zotero.getMainWindow();
      if (window) onMainWindowLoad({ window });
    }
    void Zotero.initializationPromise
      .then(() => {
        if (registration === registered) guarded(startLibrarySync);
      })
      .catch((error) => Zotero.logError(error));
  } catch (error) {
    if (registration === registered) shutdown();
    else guarded(() => registered.destruct());
    throw error;
  }
}

export function onMainWindowLoad({ window }: { window: Window }): void {
  if (!openAtStartup || !isMain(window)) return;
  openAtStartup = false;
  const current = registration;
  void Zotero.uiReadyPromise
    .then(() => {
      if (registration === current && !window.closed) return launch?.api.open({ window });
    })
    .catch((error) => {
      if (registration === current) Zotero.logError(error);
    });
}

export function onMainWindowUnload({ window }: { window: Window }): void {
  notes?.unload(window);
  closeSession(window, false);
}

export function shutdown(): void {
  openAtStartup = false;
  notes?.dispose();
  notes = undefined;
  // Command withdrawal synchronously refreshes an open Neo palette. It must
  // not rediscover this retiring instance as a legacy Bases installation.
  launch?.dispose();
  launch = undefined;
  const previousNeo = neoWorkspace;
  neoWorkspace = undefined;
  if (previousNeo) guarded(previousNeo.dispose);
  if (Zotero[PANE_MOUNT] === mountPreferencePane) delete Zotero[PANE_MOUNT];
  for (const dispose of preferenceMounts.values()) guarded(dispose);
  const pane = paneID;
  paneID = undefined;
  if (pane) guarded(() => Zotero.PreferencePanes.unregister(pane));
  globalStore = undefined;
  const previous = menu;
  menu = undefined;
  if (previous) {
    guarded(() => void Zotero.MenuManager.unregisterMenu(previous));
    // Explicit unregister leaves previously shown Tools menu nodes cached in Zotero 11.
    guarded(() => {
      for (const owner of Zotero.getMainWindows()) {
        for (const item of owner.document.querySelectorAll('.zotero-custom-menu-item')) {
          if (item.classList.contains(previous)) item.remove();
        }
      }
    });
  }
  for (const owner of sessions.keys()) closeSession(owner, true);
  const sync = librarySync;
  librarySync = undefined;
  if (sync) guarded(() => sync.stop());
  const chrome = registration;
  registration = undefined;
  if (chrome) guarded(() => chrome.destruct());
}

// Zotero may uninstall a disabled extension or call both hooks for an active one.
export async function uninstall(_data: RootData, reason: number): Promise<void> {
  shutdown();
  // Zotero also calls uninstall before replacing the extension during an update.
  if (reason === ADDON_UNINSTALL) await removePageCache(Zotero);
}
