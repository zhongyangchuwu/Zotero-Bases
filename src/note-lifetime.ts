import type { ZoteroData } from './data';

type NoteEditor = HTMLElement & { destroy(): void };
interface NativeEditor {
  tabID: string;
  _window: Window;
}

/** Only track editors returned by a Bases open request. Zotero 11 removes the
 * iframe before destroy() in disconnectedCallback; tab-close fires while the
 * controller and its original docshell are still connected. */
export function createNoteLifetime(notifier: ZoteroData['Notifier']) {
  const editors = new Map<string, NoteEditor>();
  let observer: string | undefined;
  let disposed = false;

  function release() {
    if (observer !== undefined && !editors.size) {
      notifier.unregisterObserver(observer);
      observer = undefined;
    }
  }
  function close(id: string) {
    const editor = editors.get(id);
    if (!editor) return;
    editors.delete(id);
    release();
    if (!editor.isConnected) return;
    const focused = editor.ownerDocument.activeElement as HTMLElement | null;
    if (focused && editor.contains(focused)) focused.blur();
    editor.destroy();
  }
  return {
    track(instance: unknown) {
      if (disposed || !instance) return;
      const { tabID, _window } = instance as NativeEditor;
      const editor = _window?.document
        .getElementById(tabID)
        ?.querySelector<NoteEditor>('note-editor.note-tab');
      if (!editor) return;
      editors.set(tabID, editor);
      observer ??= notifier.registerObserver(
        {
          notify(action, type, ids) {
            if (action === 'close' && type === 'tab') {
              for (const id of ids.flat()) close(String(id));
            }
          },
        },
        ['tab'],
        'zotero-bases-notes',
        1,
      );
    },
    unload(window: Window) {
      for (const [id, editor] of editors) {
        if (editor.ownerDocument.defaultView === window) close(id);
      }
    },
    dispose() {
      disposed = true;
      // The user may still be editing in Zotero when the extension is disabled.
      editors.clear();
      release();
    },
  };
}
