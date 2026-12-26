// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type { ZoteroData } from '../src/data';
import { createNoteLifetime } from '../src/note-lifetime';

function fixture() {
  type Notifier = ZoteroData['Notifier'];
  const observers = new Set<Parameters<Notifier['registerObserver']>[0]>();
  const lifetime = createNoteLifetime({
    registerObserver(observer) {
      observers.add(observer);
      return 'notes';
    },
    unregisterObserver() {
      observers.clear();
    },
  });
  function close(...tabs: string[]) {
    for (const observer of observers) observer.notify('close', 'tab', tabs);
  }
  function tab(tabID: string) {
    const container = document.body.appendChild(document.createElement('div'));
    container.id = tabID;
    const editor = container.appendChild(document.createElement('note-editor'));
    editor.className = 'note-tab';
    const field = editor.appendChild(document.createElement('input'));
    const events: string[] = [];
    field.addEventListener('blur', () => events.push('blur'));
    const destroy = vi.fn(() => events.push(editor.isConnected ? 'connected' : 'detached'));
    Object.assign(editor, { destroy });
    return { container, field, events, instance: { tabID, _window: window } };
  }
  return { lifetime, close, tab, observers };
}
afterEach(() => document.body.replaceChildren());

it('blurs and destroys the requested editor before removal, without closing unrelated native tabs', () => {
  const { lifetime, close, tab, observers } = fixture();
  const first = tab('new');
  const second = tab('existing');
  const other = tab('unrelated');
  lifetime.track(first.instance);
  lifetime.track(second.instance);
  lifetime.track(first.instance);
  first.field.focus();
  close('unrelated', 'new');
  first.container.remove();
  close('new');
  expect(first.events).toEqual(['blur', 'connected']);
  expect(other.events).toEqual([]);
  expect(second.events).toEqual([]);
  lifetime.unload(window);
  expect(second.events).toEqual(['connected']);
  expect(observers.size).toBe(0);
});

it('relinquishes a still-open editor on plugin disable and ignores late open results', () => {
  const { lifetime, close, tab, observers } = fixture();
  const note = tab('editing');
  lifetime.track(note.instance);
  note.field.focus();
  lifetime.dispose();
  lifetime.track(note.instance);
  close('editing');
  expect(document.activeElement).toBe(note.field);
  expect(note.events).toEqual([]);
  expect(observers.size).toBe(0);
});
