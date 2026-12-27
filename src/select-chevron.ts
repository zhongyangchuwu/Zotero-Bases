export function withChevron(field: HTMLSelectElement): HTMLSpanElement {
  const wrapper = field.ownerDocument.createElementNS('http://www.w3.org/1999/xhtml', 'span');
  wrapper.className = 'zb-select-chevron';
  wrapper.append(field);
  return wrapper;
}
