interface FocusSlot {
  lastFocusedElement?: Element | null;
}

export function trackWorkspaceFocus(root: HTMLElement, getSlot: () => FocusSlot | undefined) {
  // Zotero saves a blurred control even if a later render detaches its row.
  const focused = new WeakSet<EventTarget>();
  const remember = (event: FocusEvent) => {
    if (event.target) focused.add(event.target);
  };
  root.addEventListener('focus', remember, true);
  return () => {
    root.removeEventListener('focus', remember, true);
    const slot = getSlot();
    if (slot?.lastFocusedElement && focused.has(slot.lastFocusedElement))
      slot.lastFocusedElement = null;
  };
}
