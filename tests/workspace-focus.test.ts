// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { trackWorkspaceFocus } from '../src/workspace-focus';

function workspace() {
  const root = document.createElement('section');
  const table = root.appendChild(document.createElement('table'));
  const row = table.insertRow();
  const cell = row.insertCell();
  cell.tabIndex = 0;
  const outside = document.createElement('button');
  document.body.append(root, outside);
  const slot: { lastFocusedElement: Element | null } = { lastFocusedElement: null };
  const onBlur = (event: FocusEvent) => {
    slot.lastFocusedElement = event.target as Element;
  };
  document.addEventListener('blur', onBlur, true);
  const retire = trackWorkspaceFocus(root, () => slot);
  return {
    root,
    row,
    cell,
    outside,
    slot,
    retire,
    dispose() {
      document.removeEventListener('blur', onBlur, true);
      retire();
      root.remove();
      outside.remove();
    },
  };
}

it('releases the native focus slot even after a focused row has been virtualized away', () => {
  const w = workspace();
  try {
    w.cell.focus();
    w.outside.focus();
    w.row.remove();
    expect(w.slot.lastFocusedElement).toBe(w.cell);
    expect(w.root.contains(w.cell)).toBe(false);
    w.retire();
    expect(w.slot.lastFocusedElement).toBeNull();
  } finally {
    w.dispose();
  }
});

it('leaves the native focus slot alone when it points outside the retiring workspace', () => {
  const w = workspace();
  try {
    w.outside.focus();
    w.cell.focus();
    expect(w.slot.lastFocusedElement).toBe(w.outside);
    w.retire();
    expect(w.slot.lastFocusedElement).toBe(w.outside);
  } finally {
    w.dispose();
  }
});
