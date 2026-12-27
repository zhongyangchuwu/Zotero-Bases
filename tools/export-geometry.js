/* global doc */
// Uses the same live-frame measurements as polishGeometry; never changes focus or scroll.
globalThis.exportGeometry = function () {
  return globalThis.polishGeometry('review-export', (geometry) => {
    const {
      workspace,
      panel,
      viewport,
      control,
      epsilon,
      select,
      style,
      rect,
      client,
      overhang,
      scrolls,
      painted,
      clipFrame,
      inspect,
      required,
      controlBox,
      overlaps,
      textPoints,
      color,
      paint,
      contrast,
      sample,
      sampleRing,
    } = geometry;
    const menu = workspace.querySelector('.zb-popover.zb-review-menu');
    required('overflow', '.zb-panel', painted(panel));
    required('overflow', '.zb-popover.zb-review-menu', painted(menu));
    if (!painted(panel) || !painted(menu)) return;
    for (const selector of [
      '.zb-review-title',
      '.zb-review-columns',
      '.zb-review-preview',
      '.zb-review-summary',
      '[data-export="format"]',
    ]) {
      required('clip', selector, painted(menu.querySelector(selector)));
    }

    for (const [node, frame, name] of [
      [panel, viewport, 'window'],
      [panel, client(workspace), 'workspace'],
      [menu, viewport, 'window'],
      [menu, client(workspace), 'workspace'],
    ]) {
      const outside = overhang(rect(node), frame);
      inspect('overflow', node, outside > epsilon ? { frame: name, outside } : undefined);
    }
    const cut = overhang(rect(menu), clipFrame(menu.parentElement));
    inspect('clip', menu, cut > epsilon ? { outside: cut, reason: 'Menu is clipped' } : undefined);

    const controls = select(menu, control).filter(painted);
    required('clip', 'review menu controls', controls.length > 0);
    for (const node of controls) controlBox(node, menu);
    overlaps(controls);

    const scrollRegions = '.zb-review-columns, .zb-review-preview';
    for (const node of select(menu, '*')) {
      if (!painted(node)) continue;
      const css = style(node);
      // These regions deliberately scroll; inputs also scroll their own values.
      const allowedX = node.matches(scrollRegions) && scrolls(css.overflowX);
      const excess = node.scrollWidth - node.clientWidth;
      if (
        !allowedX &&
        !node.matches('input, select, textarea') &&
        node.clientWidth > 0 &&
        excess > epsilon
      ) {
        inspect('overflow', node, { clientWidth: node.clientWidth, scrollWidth: node.scrollWidth });
      }
      if (
        node.matches(
          'label, .zb-review-title, .zb-review-hint, .zb-review-feedback, .zb-review-summary, .zb-review-column',
        )
      ) {
        controlBox(node, menu);
      }
      if (node.matches(scrollRegions)) controlBox(node, menu, true);
    }
    for (const row of select(menu, '.zb-review-column')) {
      if (painted(row)) {
        overlaps(Array.from(row.children));
        const label = row.querySelector('label');
        if (label) overlaps(Array.from(label.children));
      }
    }
    overlaps(Array.from(menu.children));

    const badge = '[class*="badge"], .zb-review-counts';
    let textSamples = 0;
    for (const node of select(menu, '*')) {
      if (
        !painted(node) ||
        node.closest(':disabled') ||
        node.closest('label')?.querySelector(':disabled')
      )
        continue;
      const points = textPoints(node);
      if (!points.length) continue;
      const placeholder = node.matches('input, textarea') && !node.value;
      const css = placeholder
        ? doc.defaultView.getComputedStyle(node, '::placeholder')
        : style(node);
      let foreground = color(css.color);
      if (placeholder && foreground) {
        foreground = foreground
          .slice(0, 3)
          .concat(foreground[3] * (Number.parseFloat(css.opacity) || 0));
      }
      let minimum = Infinity;
      for (const [x, y] of points) {
        const ratio = foreground && contrast(paint(node, x, y, foreground), paint(node, x, y));
        if (!Number.isFinite(ratio)) {
          minimum = undefined;
          break;
        }
        minimum = Math.min(minimum, ratio);
      }
      const category = node.closest(badge) ? 'badge' : 'text';
      if (category === 'text') textSamples++;
      sample(category, node, minimum, 4.5);
    }
    required('contrast', 'review menu text', textSamples > 0);

    const focused = doc.activeElement;
    if (
      focused &&
      menu.contains(focused) &&
      painted(focused) &&
      focused.matches(':focus-visible')
    ) {
      sampleRing(focused);
    }
  });
};
