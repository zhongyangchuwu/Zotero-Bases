/* global win, doc */
// This probe observes the live frame without scrolling, focusing, or changing the UI.
globalThis.polishGeometry = function (view, probe) {
  const counts = probe
    ? { overflow: 0, clip: 0, overlap: 0, contrast: 0 }
    : { overflow: 0, clip: 0, overlap: 0, occlusion: 0, contrast: 0, progress: 0 };
  const ratios = probe ? { text: null, badge: null, ring: null } : {};
  const violations = [];
  const result = probe ? { counts, ratios, violations } : { view, counts, ratios, violations };
  const workspace = doc.querySelector('.zb-workspace');
  const epsilon = 1;
  const control = 'button, input:not([type="hidden"]), select, textarea, a[href], [role="button"]';
  const item = 'tr[data-item-id], .zb-reading-card[data-item-id], .zb-board-card[data-item-id]';
  const scrollX = '.zb-tablist, .zb-quick-chips, .zb-table-wrap, .zb-board, .zb-inspector-tabs';
  const layout = {
    table: '.zb-table-wrap',
    digest: '.zb-reading[data-layout="digest"]',
    gallery: '.zb-reading[data-layout="gallery"]',
    board: '.zb-board',
    triage: '.zb-reading[data-layout="digest"]',
  };
  const styles = new WeakMap();
  const bounds = new WeakMap();
  const visibility = new WeakMap();
  const clipped = new WeakMap();
  const n = (value) => Number.parseFloat(value) || 0;
  const round = (value) => Math.round(value * 100) / 100;
  const select = (root, selector) => Array.from(root.querySelectorAll(selector));
  const style = (node) => {
    if (!styles.has(node)) styles.set(node, win.getComputedStyle(node));
    return styles.get(node);
  };
  const rect = (node) => {
    if (!bounds.has(node)) bounds.set(node, node.getBoundingClientRect());
    return bounds.get(node);
  };
  const box = (left, top, right, bottom) => ({
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
  });
  const viewport = box(
    0,
    0,
    doc.documentElement.clientWidth || win.innerWidth,
    doc.documentElement.clientHeight || win.innerHeight,
  );
  const client = (node) => {
    const { left, top } = rect(node);
    const x = left + node.clientLeft;
    const y = top + node.clientTop;
    return box(x, y, x + node.clientWidth, y + node.clientHeight);
  };
  const intersect = (a, b, x = true, y = true) =>
    box(
      x ? Math.max(a.left, b.left) : a.left,
      y ? Math.max(a.top, b.top) : a.top,
      x ? Math.min(a.right, b.right) : a.right,
      y ? Math.min(a.bottom, b.bottom) : a.bottom,
    );
  const show = (r) => r.width > 0.25 && r.height > 0.25;
  const overhang = (r, frame) =>
    Math.max(
      0,
      frame.left - r.left,
      r.right - frame.right,
      frame.top - r.top,
      r.bottom - frame.bottom,
    );
  const clips = (axis) => /^(auto|scroll|hidden|clip|overlay)$/.test(axis);
  const scrolls = (axis) => /^(auto|scroll|overlay)$/.test(axis);
  const visible = (node) => {
    if (!node) return false;
    if (!visibility.has(node)) {
      let shown = show(rect(node)) && style(node).visibility === 'visible';
      for (let at = node; at && shown; at = at.parentElement) shown = n(style(at).opacity) > 0;
      visibility.set(node, shown);
    }
    return visibility.get(node);
  };
  function clipFrame(node) {
    if (!node) return viewport;
    if (!clipped.has(node)) {
      const css = style(node);
      const x = clips(css.overflowX);
      const y = clips(css.overflowY);
      const frame = clipFrame(node.parentElement);
      clipped.set(node, x || y ? intersect(frame, client(node), x, y) : frame);
    }
    return clipped.get(node);
  }
  const painted = (node) =>
    visible(node) && show(intersect(rect(node), clipFrame(node.parentElement)));
  function label(node) {
    if (typeof node === 'string') return node;
    const type = node.localName + (node.classList[0] ? `.${node.classList[0]}` : '');
    const name =
      node.getAttribute('aria-label') ||
      node.getAttribute('title') ||
      node.dataset?.field ||
      node.dataset?.column ||
      node.textContent?.trim().replace(/\s+/g, ' ');
    const row = node.closest(item)?.dataset.itemId;
    return `${type}${name ? ` “${name.slice(0, 64)}”` : ''}${row ? ` #${row}` : ''}`;
  }
  function inspect(kind, target, detail) {
    counts[kind]++;
    if (detail) violations.push({ kind, target: label(target), detail });
  }
  function required(kind, target, found) {
    if (!found) inspect(kind, target, 'No visible sample');
  }
  if (!visible(workspace)) {
    inspect('overflow', '.zb-workspace', 'Workspace is not visible');
    return result;
  }

  function overflow(node, parent) {
    const r = rect(node);
    const frame = parent ? client(parent) : viewport;
    const outside = Math.max(frame.left - r.left, r.right - frame.right);
    const scroll = node.scrollWidth - node.clientWidth;
    const allowed = node.matches(scrollX) && scrolls(style(node).overflowX);
    inspect(
      'overflow',
      node,
      outside > epsilon || (!allowed && scroll > epsilon)
        ? {
            outside: round(Math.max(0, outside)),
            clientWidth: node.clientWidth,
            scrollWidth: node.scrollWidth,
          }
        : undefined,
    );
  }
  function controlBox(node, region, scrollContent = false) {
    const r = rect(node);
    let compare = r;
    let frame = client(region);
    if (node === region) frame = rect(region);
    for (let at = node.parentElement; at; at = at.parentElement) {
      const css = style(at);
      const scrolledX =
        at.matches(scrollX) && scrolls(css.overflowX) && at.scrollWidth > at.clientWidth + epsilon;
      const scrolledY = scrolls(css.overflowY) && at.scrollHeight > at.clientHeight + epsilon;
      if (scrolledX || scrolledY) {
        compare = intersect(compare, client(at), scrolledX, scrolledY);
        if (!show(compare)) return;
      }
      if (region.contains(at)) {
        const x = clips(css.overflowX) && !scrolledX;
        const y = clips(css.overflowY) && !scrolledY;
        if (x || y) frame = intersect(frame, client(at), x, y);
      }
    }
    const outside = overhang(compare, frame);
    const css = style(node);
    // Text inputs scroll their value; explicit ellipses/clamps are not clipped controls.
    const editable = node.matches('input, textarea, select');
    const truncation =
      clips(css.overflowX) && (css.textOverflow.includes('ellipsis') || n(css.webkitLineClamp) > 0);
    const oversizedLabel =
      !scrollContent &&
      !editable &&
      !truncation &&
      node.clientWidth > 0 &&
      (node.scrollWidth - node.clientWidth > epsilon ||
        node.scrollHeight - node.clientHeight > epsilon);
    inspect(
      'clip',
      node,
      outside > epsilon || oversizedLabel
        ? {
            region: label(region),
            outside: round(outside),
            ...(oversizedLabel
              ? {
                  labelWidth: node.scrollWidth,
                  labelHeight: node.scrollHeight,
                  clientWidth: node.clientWidth,
                  clientHeight: node.clientHeight,
                }
              : {}),
          }
        : undefined,
    );
  }
  function overlaps(nodes, compare = () => true) {
    const entries = nodes
      .filter(painted)
      .map((node) => [node, intersect(rect(node), clipFrame(node.parentElement))]);
    for (let i = 0; i < entries.length; i++) {
      const [a, ar] = entries[i];
      for (let j = i + 1; j < entries.length; j++) {
        const [b, br] = entries[j];
        if (a.contains(b) || b.contains(a) || !compare(a, b)) continue;
        const r = intersect(ar, br);
        inspect(
          'overlap',
          a,
          r.width > epsilon && r.height > epsilon
            ? {
                with: label(b),
                width: round(r.width),
                height: round(r.height),
              }
            : undefined,
        );
      }
    }
  }
  function group(node) {
    const children = select(node, control).filter(visible);
    for (const child of children) controlBox(child, node);
    overlaps(children);
  }
  function wrapping(node) {
    const css = style(node);
    if (!painted(node) || css.flexWrap === 'nowrap' || !css.flexDirection.startsWith('row')) return;
    const children = Array.from(node.children).filter(
      (child) => visible(child) && !/absolute|fixed/.test(style(child).position),
    );
    if (children.length < 2) return;
    const available = node.clientWidth - n(css.paddingLeft) - n(css.paddingRight);
    const rows = [];
    let used = 0;
    let expanded = 0;
    for (const child of children) {
      const css = style(child);
      const r = rect(child);
      const y = (r.top + r.bottom) / 2;
      if (!rows.some((row) => y >= row.top && y <= row.bottom)) rows.push(r);
      const intrinsic =
        child.matches('.zb-search') && css.minWidth.endsWith('px') ? n(css.minWidth) : r.width;
      used += intrinsic + n(css.marginLeft) + n(css.marginRight);
      expanded += Math.max(0, r.width - intrinsic);
    }
    const gaps = children.length - 1;
    inspect(
      'overflow',
      node,
      rows.length > 1 && used + gaps <= available + epsilon
        ? {
            reason: 'Controls wrap despite fitting with smaller gaps or less flexible space',
            rows: rows.length,
            available: round(available),
            controls: round(used),
            gap: css.columnGap,
            flexibleSpace: round(expanded),
          }
        : undefined,
    );
  }

  const top = workspace.querySelector('.zb-top');
  const panel = workspace.querySelector('.zb-panel');
  const body = layout[view] ? workspace.querySelector(layout[view]) : null;
  const triage = view === 'triage';
  const complete = triage && painted(workspace.querySelector('.zb-triage-complete'));
  const empty = Boolean(
    body && select(body, '.zb-empty, .zb-reading-message, .zb-board-message-text').some(painted),
  );
  const populated = !complete && !empty;
  const triageBar = workspace.querySelector('.zb-triage-bar');
  if (!probe) {
    required('overflow', '.zb-top', painted(top));
    required('overflow', '.zb-panel', painted(panel));
    required('overflow', layout[view] || view, complete || painted(body));
    overflow(workspace);
    if (visible(panel)) overflow(panel, panel.parentElement);
    for (const node of select(
      workspace,
      '.zb-top, .zb-toolbar, .zb-quick, .zb-summary, .zb-triage-actions, .zb-triage-complete, .zb-triage-feedback',
    )) {
      if (!visible(node)) continue;
      overflow(node, node.parentElement);
      group(node);
      wrapping(node);
    }
    for (const row of select(workspace, '.zb-quick-chips, .zb-triage-complete-actions')) {
      if (!visible(row)) continue;
      overflow(row, row.parentElement);
      wrapping(row);
    }
    const quick = workspace.querySelector('.zb-quick');
    const triageActions = workspace.querySelector('.zb-triage-actions');
    if (triage) {
      required('clip', '.zb-triage-bar', painted(triageBar));
      required('overlap', '.zb-triage-actions', painted(triageActions));
      if (visible(triageBar)) {
        overflow(triageBar, top);
        overlaps(Array.from(triageBar.children));
      }
    } else {
      required('clip', '.zb-top controls', visible(top) && select(top, control).some(painted));
      required(
        'clip',
        '.zb-quick controls',
        visible(quick) && select(quick, control).some(painted),
      );
    }
    for (const pane of select(workspace, '.zb-library, .zb-inspector')) {
      if (!painted(pane)) continue;
      overflow(pane, pane.parentElement);
      group(pane);
      for (const row of select(pane, '.zb-inspector-body, .zb-inspector-banner, .zb-tree-node')) {
        if (!painted(row)) continue;
        overflow(row, row.parentElement);
        if (!row.matches('.zb-inspector-body')) overlaps(Array.from(row.children));
      }
    }
    overlaps(
      select(
        workspace,
        '.zb-shell > .zb-panel, .zb-shell > .zb-shell-side:not([data-position="overlay"])',
      ),
    );

    if (visible(body)) {
      overflow(body, body.parentElement);
      const items = select(body, item).filter(painted);
      required('clip', `${view} rows or cards`, !populated || items.length > 0);
      overlaps(items);
      if (view === 'table') {
        for (const cell of select(
          body,
          'th, tbody tr[data-item-id] > td, tbody tr.zb-group > td',
        )) {
          if (!painted(cell)) continue;
          group(cell);
          if (!clips(style(cell).overflowX) && cell.scrollWidth - cell.clientWidth > epsilon) {
            inspect('overflow', cell, {
              clientWidth: cell.clientWidth,
              scrollWidth: cell.scrollWidth,
            });
          }
        }
      } else {
        for (const lane of select(body, '.zb-board-lane-scroll, .zb-board-lane-toggle')) {
          if (!painted(lane)) continue;
          overflow(lane, lane.parentElement);
          if (lane.matches('button')) overlaps(Array.from(lane.children));
        }
        for (const card of items) {
          overflow(card, card.parentElement);
          group(card);
          const scroller = card.closest('.zb-board-lane-scroll, .zb-reading');
          const height = rect(card).height;
          inspect(
            'clip',
            card,
            scroller &&
              height > scroller.clientHeight + epsilon &&
              !card.querySelector('.zb-reading-abstract-expanded')
              ? {
                  reason: 'Unexpanded card is taller than its viewport',
                  height: round(height),
                  viewportHeight: scroller.clientHeight,
                }
              : undefined,
          );
          const title = card.querySelector('.zb-reading-title, .zb-board-card-title');
          const selectItem = card.querySelector('.zb-reading-select, .zb-card-select');
          if (title && selectItem) overlaps([title, selectItem]);
        }
      }
    }
  }

  // Gecko resolves CSS variables, light-dark() and color-mix() in computed styles.
  // Keep precision for sRGB CSSOM values; let Gecko convert any other color space.
  const colors = new Map();
  const transparent = [0, 0, 0, 0];
  let context;
  const limit = (value) => Math.max(0, Math.min(1, value));
  function color(value) {
    if (colors.has(value)) return colors.get(value);
    let rgba;
    if (value === 'transparent') rgba = transparent;
    else if (/^(?:rgba?\(|color\(srgb\s)/i.test(value)) {
      const rgb = /^rgb/i.test(value);
      const parts = value
        .slice(value.indexOf('(') + 1, -1)
        .trim()
        .replace(/^srgb\s+/i, '')
        .split(/[\s,/]+/);
      if (
        parts.length >= 3 &&
        parts.length <= 4 &&
        parts.every((part) => Number.isFinite(parseFloat(part)))
      ) {
        rgba = parts
          .slice(0, 3)
          .map((part) => limit(n(part) / (part.endsWith('%') ? 100 : rgb ? 255 : 1)));
        rgba.push(
          parts[3] === undefined ? 1 : limit(n(parts[3]) / (parts[3].endsWith('%') ? 100 : 1)),
        );
      }
    } else if (value && win.CSS.supports('color', value)) {
      if (context === undefined) {
        const canvas = doc.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
        canvas.width = canvas.height = 1;
        context = canvas.getContext('2d', { willReadFrequently: true });
      }
      if (context) {
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = value;
        context.fillRect(0, 0, 1, 1);
        rgba = Array.from(context.getImageData(0, 0, 1, 1).data, (channel) => channel / 255);
      }
    }
    colors.set(value, rgba);
    return rgba;
  }
  function composite(front, back) {
    if (!front[3]) return back;
    if (front[3] === 1 || !back[3]) return front;
    const underneath = back[3] * (1 - front[3]);
    const alpha = front[3] + underneath;
    return [0, 1, 2].map((i) => (front[i] * front[3] + back[i] * underneath) / alpha).concat(alpha);
  }
  function splitLayers(value) {
    const parts = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < value.length; i++) {
      if (value[i] === '(') depth++;
      else if (value[i] === ')') depth--;
      else if (value[i] === ',' && !depth) {
        parts.push(value.slice(start, i).trim());
        start = i + 1;
      }
    }
    parts.push(value.slice(start).trim());
    return parts;
  }
  const layers = new Map();
  function gradient(value, node, x, y) {
    // Current text surfaces use solid fills or two-stop gradients (frozen rows and fallback covers).
    if (!layers.has(value)) {
      let layer;
      if (value.startsWith('linear-gradient(')) {
        const parts = splitLayers(value.slice(16, -1));
        const angle = parts.length === 3 && parts[0].endsWith('deg') ? n(parts.shift()) : 180;
        const stops = parts.map((part) => color(part.replace(/\s+-?\d+(?:\.\d+)?%$/, '')));
        if (stops.length === 2 && stops.every(Boolean)) layer = { angle, stops };
      }
      layers.set(value, layer);
    }
    const layer = layers.get(value);
    if (!layer) return;
    const {
      angle,
      stops: [first, last],
    } = layer;
    if (first === last) return first;
    const r = rect(node);
    const dx = Math.sin((angle * Math.PI) / 180);
    const dy = -Math.cos((angle * Math.PI) / 180);
    const length = Math.abs(dx) * r.width + Math.abs(dy) * r.height;
    const p = limit(
      0.5 + ((x - (r.left + r.right) / 2) * dx + (y - (r.top + r.bottom) / 2) * dy) / length,
    );
    const a = first[3] * (1 - p);
    const b = last[3] * p;
    return a + b
      ? [0, 1, 2].map((i) => (a * first[i] + b * last[i]) / (a + b)).concat(a + b)
      : transparent;
  }
  function paint(node, x, y, ink = transparent, noOwnBackground = false) {
    for (let at = node; at; at = at.parentElement) {
      const css = style(at);
      if (!(at === node && noOwnBackground) && ink[3] < 1) {
        const background = color(css.backgroundColor);
        if (!background) return;
        let local = background;
        if (css.backgroundImage !== 'none') {
          const images = splitLayers(css.backgroundImage);
          for (let i = images.length - 1; i >= 0; i--) {
            if (images[i] === 'none') continue;
            const fill = gradient(images[i], at, x, y);
            if (!fill) return;
            local = composite(fill, local);
          }
        }
        ink = composite(ink, local);
      }
      const opacity = n(css.opacity);
      if (opacity < 1) ink = ink.slice(0, 3).concat(ink[3] * opacity);
    }
    return ink[3] >= 0.999 ? ink : undefined;
  }
  function contrast(a, b) {
    if (!a || !b) return;
    const luminance = (rgb) =>
      [0.2126, 0.7152, 0.0722].reduce((total, weight, i) => {
        const channel = rgb[i];
        return (
          total +
          weight * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
        );
      }, 0);
    const l1 = luminance(a);
    const l2 = luminance(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  function sample(category, node, ratio, minimum) {
    if (!Number.isFinite(ratio)) {
      inspect('contrast', node, { category, reason: 'Could not resolve the painted colors' });
      return;
    }
    ratios[category] = Math.min(ratios[category] ?? Infinity, ratio);
    inspect(
      'contrast',
      node,
      ratio < minimum ? { category, ratio: round(ratio), minimum } : undefined,
    );
  }

  function pointsOn(node, r) {
    if (!show(r)) return [];
    const y = (r.top + r.bottom) / 2;
    const fractions = r.width > 4 ? [0.2, 0.5, 0.8] : [0.5];
    return fractions
      .map((fraction) => [r.left + r.width * fraction, y])
      .filter(([x, y]) => {
        const hit = doc.elementFromPoint(x, y);
        return (
          hit &&
          (node.contains(hit) || (hit.contains(node) && style(node).pointerEvents === 'none'))
        );
      });
  }
  const badge =
    '.zb-tool-badge, .zb-quick-chip, .zb-cell-pill, .zb-type-badge, .zb-reading-field, .zb-reading-cover-kicker, .zb-inspector-badge, .zb-inspector-pill, .zb-board-lane-chip, .zb-triage-actions kbd';
  const text = [
    '.zb-top button',
    '.zb-toolbar :is(button, select, input:not([type="checkbox"]))',
    '.zb-quick button',
    '.zb-triage-bar :is(strong, button, .zb-triage-counts)',
    '.zb-triage-actions button',
    '.zb-triage-feedback',
    '.zb-triage-complete > *',
    '.zb-triage-complete',
    '.zb-triage-complete button',
    '.zb-table-status',
    '.zb-table-status > *',
    '.zb-metrics',
    '.zb-summary :is(button, select)',
    '.zb-table-wrap :is(th button, tr[data-item-id] td, .zb-cell-button, .zb-group-toggle, .zb-group-metrics, .zb-empty)',
    '.zb-creator-first, .zb-creator-tail, .zb-reading-year, .zb-reading-cover-status',
    '.zb-reading :is(.zb-reading-title, .zb-reading-about, .zb-reading-authors, .zb-reading-venue, .zb-reading-abstract, .zb-reading-group-name, .zb-reading-group-count, .zb-reading-group-aggregate, .zb-reading-message, .zb-reading-cover-title, .zb-reading-cover-venue)',
    '.zb-board :is(.zb-board-card-title, .zb-board-card-value, .zb-board-lane-label, .zb-board-lane-count, .zb-board-message-text, .zb-board-lane-empty)',
    '.zb-inspector :is(.zb-inspector-title, .zb-inspector-subtitle, .zb-inspector-group-title, .zb-inspector-caption, .zb-inspector-value, .zb-inspector-empty, .zb-inspector-muted, .zb-inspector-link, button, input:not([type="checkbox"]), textarea, select)',
    '.zb-library :is(.zb-tree-name, .zb-tree-count, .zb-tree-filter)',
  ].join(', ');
  const badgeInk = `${badge}, :is(${badge}) :is(span, button)`;
  const range = doc.createRange();
  function textPoints(node) {
    if (node.matches('input, textarea, select')) {
      const text = node.matches('select')
        ? node.selectedOptions[0]?.textContent
        : node.value || node.placeholder;
      return text ? pointsOn(node, intersect(rect(node), clipFrame(node.parentElement))) : [];
    }
    const points = [];
    const frame = intersect(rect(node), clipFrame(node.parentElement));
    for (const child of node.childNodes) {
      if (child.nodeType !== 3 || !child.textContent.trim()) continue;
      if (!/[\p{L}\p{N}]/u.test(child.textContent) && !node.matches('kbd')) continue;
      range.selectNodeContents(child);
      for (const r of range.getClientRects()) points.push(...pointsOn(node, intersect(r, frame)));
    }
    return points;
  }
  if (probe) {
    probe({
      workspace,
      panel,
      viewport,
      control,
      epsilon,
      select,
      style,
      rect,
      client,
      intersect,
      show,
      overhang,
      clips,
      scrolls,
      visible,
      painted,
      clipFrame,
      label,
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
    });
    return result;
  }
  let itemText = 0;
  for (const node of select(workspace, `${text}, ${badgeInk}`)) {
    if (!painted(node) || node.closest(':disabled')) continue;
    const points = textPoints(node);
    if (!points.length) continue;
    const placeholder = node.matches('input, textarea') && !node.value;
    const css = placeholder ? win.getComputedStyle(node, '::placeholder') : style(node);
    let fg = color(css.color);
    if (placeholder && fg) fg = fg.slice(0, 3).concat(fg[3] * n(css.opacity));
    const category = node.closest(badge) ? 'badge' : 'text';
    if (category === 'text' && node.closest(item)) itemText++;
    let minimum = Infinity;
    for (const [x, y] of points) {
      const ratio = fg && contrast(paint(node, x, y, fg), paint(node, x, y));
      if (!Number.isFinite(ratio)) {
        minimum = undefined;
        break;
      }
      minimum = Math.min(minimum, ratio);
    }
    sample(category, node, minimum, 4.5);
  }
  required('contrast', `${view} text`, ratios.text !== undefined);
  required('contrast', `${view} item text`, !populated || itemText > 0);
  required('contrast', `${view} badges`, !populated || ratios.badge !== undefined);

  function occlusion(node) {
    const r = rect(node);
    const frame = clipFrame(node.parentElement);
    const scrollableWidth = node.closest(scrollX) && r.width > frame.width;
    const frameCut = overhang(scrollableWidth ? intersect(r, frame, true, false) : r, frame);
    const portion = intersect(r, frame);
    const blockers = new Set();
    let tested = 0;
    // Test near the top edge as well as the middle; a sticky header can hide a title
    // while the row or card still has a large visible click target.
    const insetX = Math.min(4, portion.width / 4);
    const insetY = Math.min(4, portion.height / 4);
    for (const x of [
      portion.left + insetX,
      (portion.left + portion.right) / 2,
      portion.right - insetX,
    ]) {
      for (const y of [
        portion.top + insetY,
        (portion.top + portion.bottom) / 2,
        portion.bottom - insetY,
      ]) {
        if (!show(portion) || x >= frame.right || y >= frame.bottom) continue;
        tested++;
        const hit = doc.elementFromPoint(x, y);
        if (!hit || !node.contains(hit)) blockers.add(hit ? label(hit) : 'no hit');
      }
    }
    inspect(
      'occlusion',
      node,
      frameCut > epsilon || blockers.size || !tested
        ? {
            clippedByViewport: round(frameCut),
            blockers: Array.from(blockers),
            points: tested,
          }
        : undefined,
    );
  }
  const active = doc.activeElement;
  let focused = active && workspace.contains(active) ? active : undefined;
  if (focused?.matches('.zb-table-wrap'))
    focused = focused.querySelector('[data-active-cell]') ?? focused;
  if (focused?.matches('.zb-tree-item'))
    focused = focused.querySelector(':scope > .zb-tree-node') ?? focused;
  const current =
    body?.querySelector('[data-current][data-item-id]') ??
    (body && select(body, '[data-selected="true"][data-item-id]').find(painted));
  if (visible(focused)) occlusion(focused);
  else required('occlusion', `${view} focused item`, !populated);
  if (current && !current.contains(focused)) {
    const anchor = current.matches('tr')
      ? current.querySelector('td[data-column="title"]')
      : current.querySelector('.zb-reading-title, .zb-board-card-title');
    if (visible(anchor)) occlusion(anchor);
    else required('occlusion', `${view} current item title`, false);
  }
  function sampleRing(focused) {
    const css = style(focused);
    const draw = color(css.outlineColor);
    const width = n(css.outlineWidth);
    if (!draw?.[3] || width <= 0 || /none|hidden/.test(css.outlineStyle)) {
      inspect('contrast', focused, { category: 'ring', reason: 'No visible focus outline' });
    } else {
      const r = rect(focused);
      const frame = clipFrame(focused.parentElement);
      const edge = n(css.outlineOffset) + width / 2;
      const cx = (r.left + r.right) / 2;
      const cy = (r.top + r.bottom) / 2;
      const measurements = [];
      for (const [x, y] of [
        [r.left - edge, cy],
        [r.right + edge, cy],
        [cx, r.top - edge],
        [cx, r.bottom + edge],
      ]) {
        if (x < frame.left || x >= frame.right || y < frame.top || y >= frame.bottom) continue;
        const hit = doc.elementFromPoint(x, y);
        if (!hit || !workspace.contains(hit)) continue;
        // Outside the focused box, only a genuinely adjacent surface is a ring backdrop.
        // An intersecting sticky cell or pane paints over the outline instead.
        if (
          !focused.contains(hit) &&
          !hit.contains(focused) &&
          hit.closest('.zb-shell-side, th, [data-frozen], .zb-floating')
        )
          continue;
        const bg = paint(hit, x, y);
        if (bg) measurements.push(contrast(composite(draw, bg), bg));
      }
      if (measurements.length < 2) {
        inspect('contrast', focused, {
          category: 'ring',
          reason: 'Fewer than two outline edges are visible',
          visibleEdges: measurements.length,
        });
      }
      if (measurements.length) sample('ring', focused, Math.min(...measurements), 3);
    }
  }
  if (populated && visible(focused)) sampleRing(focused);
  else required('contrast', `${view} focus ring`, !populated);

  function progress(node, percent, fill) {
    const r = rect(node);
    const css = style(node);
    const resolve = (value, basis) => (value.endsWith('%') ? (n(value) * basis) / 100 : n(value));
    const contentWidth =
      r.width -
      n(css.borderInlineStartWidth) -
      n(css.borderInlineEndWidth) -
      n(css.paddingInlineStart) -
      n(css.paddingInlineEnd);
    const contentHeight =
      r.height -
      n(css.borderBlockStartWidth) -
      n(css.borderBlockEndWidth) -
      n(css.paddingBlockStart) -
      n(css.paddingBlockEnd);
    const fillWidth =
      resolve(fill.inlineSize, contentWidth) +
      (fill.boxSizing === 'border-box'
        ? 0
        : n(fill.borderInlineStartWidth) +
          n(fill.borderInlineEndWidth) +
          n(fill.paddingInlineStart) +
          n(fill.paddingInlineEnd));
    const fillHeight =
      resolve(fill.blockSize, contentHeight) +
      (fill.boxSizing === 'border-box'
        ? 0
        : n(fill.borderBlockStartWidth) +
          n(fill.borderBlockEndWidth) +
          n(fill.paddingBlockStart) +
          n(fill.paddingBlockEnd));
    const offset = (start, end, basis) =>
      start === 'auto' ? -resolve(end, basis) : resolve(start, basis);
    const start =
      n(css.borderInlineStartWidth) +
      n(css.paddingInlineStart) +
      n(fill.marginInlineStart) +
      offset(fill.insetInlineStart, fill.insetInlineEnd, contentWidth);
    const top =
      r.top +
      n(css.borderBlockStartWidth) +
      n(css.paddingBlockStart) +
      n(fill.marginBlockStart) +
      offset(fill.insetBlockStart, fill.insetBlockEnd, contentHeight);
    const left = css.direction === 'rtl' ? r.right - start - fillWidth : r.left + start;
    const segment = box(left, top, left + fillWidth, top + fillHeight);
    const exposed = intersect(intersect(segment, r), clipFrame(node.parentElement));
    const points = pointsOn(node, exposed);
    const paintedWidth = points.length ? exposed.width : 0;
    const isStart = percent > 0 && Math.abs(percent - 1) < 0.01;
    const full = Math.abs(percent - 100) < 0.01;
    const physicalPixel = 1 / (win.devicePixelRatio || 1);
    const generated =
      !['none', 'normal'].includes(fill.content) &&
      fill.display !== 'none' &&
      fill.visibility === 'visible' &&
      n(fill.opacity) > 0;
    const fails =
      Math.abs(r.height - 2) > 0.1 ||
      (percent > 0 && (!generated || Math.abs(fillHeight - 2) > 0.1)) ||
      (!percent && fillWidth > 0.1) ||
      (percent > 0 && paintedWidth <= 0) ||
      (isStart && paintedWidth + 0.02 < physicalPixel) ||
      (full && (Math.abs(start) > 0.1 || Math.abs(start + fillWidth - r.width) > 0.1)) ||
      (!isStart && !full && Math.abs(fillWidth - (contentWidth * percent) / 100) > epsilon);
    inspect(
      'progress',
      node,
      fails
        ? {
            percent,
            trackWidth: round(r.width),
            trackHeight: round(r.height),
            fillWidth: round(fillWidth),
            fillHeight: round(fillHeight),
            visibleWidth: round(paintedWidth),
            start: round(start),
            ...(isStart ? { minimumWidth: round(physicalPixel) } : {}),
          }
        : undefined,
    );
    if (percent > 0 && generated && paintedWidth > 0) {
      const [x, y] = points[0];
      const fg = color(fill.backgroundColor);
      const behind = paint(node, x, y, transparent, true);
      const trackColor = paint(node, x, y);
      const ink = fg && paint(node, x, y, fg.slice(0, 3).concat(fg[3] * n(fill.opacity)));
      sample(
        'bar',
        node,
        ink && trackColor && behind && Math.min(contrast(ink, trackColor), contrast(ink, behind)),
        3,
      );
    }
  }
  let start = false;
  let full = false;
  let positive = false;
  if (body) {
    for (const node of select(body, '.zb-reading-progress').filter(painted)) {
      if (!pointsOn(node, intersect(rect(node), clipFrame(node.parentElement))).length) continue;
      const percent = n(style(node).getPropertyValue('--zb-reading-percent'));
      positive ||= percent > 0;
      start ||= Math.abs(percent - 1) < 0.01;
      full ||= Math.abs(percent - 100) < 0.01;
      progress(node, percent, win.getComputedStyle(node, '::before'));
    }
  }
  const readingProgress = populated && ['table', 'digest', 'triage'].includes(view);
  required('progress', `${view} 1% reading progress`, !readingProgress || start);
  required('progress', 'table 100% reading progress', view !== 'table' || !populated || full);
  required(
    'contrast',
    `${view} reading progress fill`,
    !(readingProgress || positive) || ratios.bar !== undefined,
  );
  if (triage)
    required('progress', '.zb-triage-bar progress', painted(triageBar?.querySelector('progress')));
  return result;
};
