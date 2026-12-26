/* global Zotero, Services, Cu, AddonManager, win, doc, result, shot, check, until, frames, q, get, all, configure, settings, wait */

globalThis.dualReader = async function (h) {
  const { tabs, basesID, press } = h;
  const paper = h.papers.find(({ name }) => name === 'paper-06');
  const readerID = tabs.selectedID;
  const reader = Zotero.Reader.getByTabID(readerID);
  const addon = await AddonManager.getAddonByID('zotero-neo@zotero-neo');
  check(
    addon?.isActive && readerID !== basesID && reader?.itemID === paper.pdf.id,
    '已安装 Neo，当前是从 Bases 打开的 paper-06',
    { readerID, attachment: reader?.itemID, neo: addon?.version },
  );

  const internal = reader._internalReader;
  const frame = internal._primaryView._iframeWindow;
  const pdf = frame.document;
  const chrome = reader._iframeWindow.document;
  const app = frame.PDFViewerApplication;
  const viewer = app.pdfViewer;
  const proxy = app.pdfDocument;
  const root = () => q('#neo-paper-workbench', pdf);
  const neo = (selector) => root() && q(selector, root());
  const visible = (node) => Boolean(node?.getClientRects().length);
  const shown = (selector, parent = pdf) => {
    const node = q(selector, parent);
    return visible(node) ? node : null;
  };
  const ready = () =>
    tabs.selectedID === readerID &&
    root()?.dataset.indexed === 'true' &&
    shown('.paper-launcher', pdf);
  const button = (name) =>
    root() &&
    all('button', root()).find(
      (node) =>
        visible(node) &&
        !node.disabled &&
        !node.closest('[inert]') &&
        (node.getAttribute('aria-label') === name || node.textContent === name),
    );
  const click = async (name) => (await until(() => button(name), `Neo button: ${name}`)).click();
  const tools = async () => {
    if (root()?.dataset.tools !== 'open') await click('Figure tools');
    await until(
      () => root()?.dataset.tools === 'open' && shown('.workbench-toolbar'),
      'Neo figure tools',
    );
  };
  const gallery = async () => {
    await tools();
    if (root().dataset.mode !== 'gallery') await click('Gallery');
    await until(
      () => root().dataset.mode === 'gallery' && shown('.gallery-card canvas')?.width > 10,
      'Neo gallery rendered a real PDF crop',
    );
  };
  const closeTools = async () => {
    if (root()?.dataset.tools === 'open') await click('Close figure tools');
    await until(ready, 'Reader returned to closed figure tools');
  };
  const returnToReader = async () => {
    tabs.select(readerID);
    await until(ready, 'Indexed paper-06 after switching tabs', 12000);
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const basesState = () => ({
    search: get('.zb-search input').value,
    searchVisible: !get('.zb-search').hidden,
    selected: all('[data-select-item]:checked')
      .map((node) => node.dataset.selectItem)
      .sort(),
    selectionCount: q('.zb-bulk strong')?.textContent,
    scope: q('.zb-tree-item[aria-selected="true"]')?.dataset.scope,
    inspector: q('.zb-inspector [data-field="title"]')?.value,
  });
  const screenshot = (name, title) => shot(name, title, '双插件共存');

  await until(ready, 'Indexed Neo workbench in the real PDF frame', 12000);
  await reader._initPromise;
  await viewer.pagesPromise;
  check(
    proxy?.numPages === paper.pages &&
      visible(viewer.container) &&
      frame.getComputedStyle(root()).position === 'fixed',
    'Neo 挂载在原生 PDF 视图中',
    {
      pages: proxy?.numPages,
      pdf: pdf.documentURI,
      reader: chrome.documentURI,
    },
  );
  h.track('Neo workbench first mount', root(), get('#neo-paper-style', pdf));
  const find = () => shown('.find-popup input', chrome);
  const focus = async (node) => {
    node.focus({ preventScroll: true });
    await until(
      () => node.ownerDocument.activeElement === node && node.ownerDocument.hasFocus(),
      `Native focus for ${node.id || node.className}`,
    );
  };

  const themePref = 'browser.theme.toolbar-theme';
  const hadTheme = Services.prefs.prefHasUserValue(themePref);
  const oldTheme = Services.prefs.getIntPref(themePref, 1);
  const { appearance, customCSS } = settings();
  const marker = '--dual-bases-probe';
  const spacing = '2.375px';
  const css = `.zb-reading-title, :root, .neo-sidebar, #sidebarContainer, #viewerContainer, .toolbar,
    .pvi-workbench, .workbench-toolbar, .directory, .hover-preview, .gallery {
      ${marker}: applied; letter-spacing: ${spacing} !important;
    }`;
  const style = (node) => {
    const value = node.ownerDocument.defaultView.getComputedStyle(node);
    return {
      background: value.backgroundColor,
      text: value.color,
      border: value.borderTopColor,
      scheme: value.colorScheme,
      spacing: value.letterSpacing,
      font: value.fontFamily,
      marker: value.getPropertyValue(marker).trim(),
    };
  };
  const sidebar = () => shown('#zv-reader-captions', chrome) || shown('#zv-reader-marks', chrome);
  const pointer = (x, y) =>
    Cu.unwaiveXrays(frame).synthesizeMouseEvent('mousemove', x, y, {
      button: 0,
      clickCount: 0,
    });
  const center = (node) => {
    const bounds = node.getBoundingClientRect();
    return [bounds.left + bounds.width / 2, bounds.top + bounds.height / 2];
  };
  async function preview() {
    viewer.scrollPageIntoView(Cu.cloneInto({ pageNumber: 6 }, frame));
    const marks = '.page[data-page-number="6"] [data-mention]';
    await until(
      () => q('.page[data-page-number="6"] .textLayer span', pdf) && q(marks, pdf),
      'paper-06 page 6 reference and native text layer',
    );
    await frames();
    get(marks, pdf).scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    // Native page layout and sidebar width transitions dispatch scroll events
    // which deliberately cancel a pending preview. Hover only once stationary.
    await wait(350);
    const point = await until(() => {
      for (const mark of all(marks, pdf)) {
        const [x, y] = center(mark);
        const hit = pdf.elementFromPoint(x, y);
        if (
          hit?.closest('.page[data-page-number="6"]') &&
          !hit.closest('.neo-paper-references, a, button, .textAnnotation')
        )
          return [x, y];
      }
      return null;
    }, 'Unobstructed native reference hit point');
    pointer(...center(get('.workbench-toolbar', root())));
    await frames();
    pointer(...point);
    const popup = await until(
      () =>
        visible(neo('.hover-preview')) &&
        neo('.hover-preview canvas')?.width > 10 &&
        neo('.hover-preview'),
      'Neo native hover crop',
    );
    const { left, right, top, bottom } = popup.getBoundingClientRect();
    check(
      left >= 0 && top >= 0 && right <= frame.innerWidth + 1 && bottom <= frame.innerHeight + 1,
      'Neo 浮动预览完整显示',
      { left, right, top, bottom },
    );
    return popup;
  }

  const proof = (result.dualReader = { themes: {} });
  try {
    for (const scheme of ['light', 'dark']) {
      const baseline = {};
      proof.themes[scheme] = baseline;
      for (const mode of ['classic', 'terminal', 'modern', 'custom']) {
        const expected = mode === 'custom' ? 'modern' : mode;
        const custom = mode === 'custom';
        await h.showBases();
        Services.prefs.setIntPref(themePref, scheme === 'dark' ? 0 : 1);
        configure({ appearance: expected, customCSS: custom ? css : '' });
        await until(() => {
          const workspace = q('.zb-workspace');
          const title = workspace && shown('.zb-reading-title', workspace);
          return (
            tabs.selectedID === basesID &&
            title &&
            workspace.dataset.appearance === expected &&
            win.matchMedia(`(prefers-color-scheme: ${scheme})`).matches &&
            style(title).marker === (custom ? 'applied' : '')
          );
        }, `Bases ${mode}/${scheme} visible in Digest`);
        await frames();
        const bases = {
          ...style(get('.zb-workspace')),
          padding: win.getComputedStyle(get('.zb-workspace')).paddingInlineStart,
          paneRadius: win.getComputedStyle(get('.zb-library')).borderTopLeftRadius,
          title: style(get('.zb-reading-title')),
        };
        check(
          !custom || bases.title.spacing === spacing,
          `Bases ${mode}/${scheme} 样式已生效`,
          bases,
        );
        if (custom) await screenshot(`bases-custom-${scheme}`, `Bases 自定义样式 · ${scheme}`);
        const before = basesState();
        await returnToReader();
        // Use Zotero's native sidebar commands; the Neo sections render inside its Outline tab.
        internal.setSidebarView('outline');
        internal.toggleSidebar(true);
        await until(
          () =>
            sidebar()?.dataset.zoteroNeoTheme === scheme &&
            root()?.dataset.zoteroNeoTheme === scheme &&
            frame.getComputedStyle(root()).colorScheme === scheme,
          `Neo sidebar and workbench follow native ${scheme}`,
          12000,
        );
        await tools();
        if (!shown('.directory')) await click('Toggle directory');
        await until(
          () => shown('.directory [data-directory-item]'),
          'Neo figure directory is painted',
        );
        await frames();
        const popup = await preview();
        const active = await until(
          () => q('#outlineView .item.active', chrome),
          'native outline activation',
        );
        check(
          typeof Cu.waiveXrays(active).scrollIntoView === 'function',
          `原生大纲滚动方法可用 · ${mode}/${scheme}`,
        );
        const readerStyles = {
          host: style(doc.documentElement),
          nativeSidebar: style(get('#sidebarContainer', chrome)),
          nativePdf: style(viewer.container),
          sidebar: style(sidebar()),
          workbench: style(root()),
          toolbar: style(get('.workbench-toolbar', root())),
          directory: style(get('.directory', root())),
          preview: style(popup),
        };
        if (mode === 'modern' && scheme === 'light') {
          h.track(
            'Neo reader sidebar and float',
            sidebar(),
            root(),
            popup,
            get('canvas', popup),
            get('.workbench-toolbar', root()),
            get('.directory', root()),
          );
          await screenshot('dual-reader-light', '浅色阅读器 · Neo 侧栏、图表目录与引文预览');
        }
        await gallery();
        readerStyles.gallery = style(get('.gallery', root()));
        baseline[mode] = { bases, reader: readerStyles };
        check(
          Object.values(readerStyles).every(
            (surface) => !surface.marker && surface.spacing !== spacing,
          ) &&
            (!baseline.classic || same(readerStyles, baseline.classic.reader)) &&
            app.pdfDocument === proxy &&
            tabs.selectedID === readerID &&
            same(basesState(), before),
          `Bases ${mode}/${scheme} 不污染 Neo 与原生阅读器`,
          {
            sameReader: app.pdfDocument === proxy,
            before,
            after: basesState(),
            ...(mode === 'classic' ? {} : { readerStyles }),
          },
        );
        if (mode === 'modern' && scheme === 'dark') {
          h.track(
            'Neo gallery',
            get('.gallery', root()),
            get('.gallery-card', root()),
            get('.gallery-card canvas', root()),
          );
          await screenshot('dual-reader-dark-gallery', '深色阅读器 · 同一 PDF 的 Neo 图表画廊');
        }
        await closeTools();
      }
      check(
        new Set(
          ['classic', 'terminal', 'modern'].map((mode) => {
            const measured = baseline[mode].bases;
            return `${measured.background}/${measured.text}/${measured.padding}/${measured.paneRadius}`;
          }),
        ).size === 3,
        `Bases ${scheme} 三套主题的实算样式不同`,
      );
    }
    const light = proof.themes.light.classic;
    const dark = proof.themes.dark.classic;
    check(
      ['sidebar', 'toolbar', 'directory', 'preview', 'gallery'].every(
        (surface) => light.reader[surface].background !== dark.reader[surface].background,
      ) &&
        ['nativeSidebar', 'nativePdf'].some(
          (surface) => !same(light.reader[surface], dark.reader[surface]),
        ) &&
        ['classic', 'terminal', 'modern'].every(
          (mode) =>
            proof.themes.light[mode].bases.background !== proof.themes.dark[mode].bases.background,
        ),
      '同一宿主切换明暗：Bases、Neo 与原生阅读器均取各自的实际配色',
    );
  } finally {
    configure({ appearance, customCSS });
    if (hadTheme) Services.prefs.setIntPref(themePref, oldTheme);
    else Services.prefs.clearUserPref(themePref);
  }

  await h.showBases();
  const beforeKeys = basesState();
  await returnToReader();
  await gallery();
  await click('Figure');
  (await until(() => shown('[data-card="fig-1"]'), 'Figure 1 in the gallery')).click();
  await click('Close inspector');
  const current = () => neo('[data-card][aria-current="true"]')?.dataset.card;
  const cards = all('[data-card]', root()).map((node) => node.dataset.card);
  const initial = current();
  const at = cards.indexOf(initial);
  check(at >= 0 && cards.length > 1, '画廊有可观察的当前图表与相邻图表', {
    initial,
    count: cards.length,
  });
  const next = cards[(at + 1) % cards.length];
  await focus(root());
  press('j');
  await until(() => current() === next, 'Gallery J moved to the next item');
  press('k');
  await until(() => current() === initial, 'Gallery K returned to the original item');
  press('p');
  const pin = await until(
    () =>
      shown(`[data-pin="${initial}"]`) &&
      neo(`[data-pin="${initial}"] canvas`)?.width > 10 &&
      neo(`[data-pin="${initial}"]`),
    'Gallery P pinned the current PDF crop',
  );
  h.track('Neo keyboard pin', pin, get('canvas', pin));
  press('e');
  const handle = await until(
    () =>
      root().classList.contains('editing') &&
      shown('.pvi-editor-subject.is-selected .pvi-editor-handle.top-left'),
    'Gallery E opened the selected crop editor',
  );
  handle.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  h.track('Neo editor handle', handle);
  await screenshot('dual-reader-edit', '实际键盘 E · PDF 原图上的裁切框编辑');
  await focus(root());
  press('e');
  await until(
    () => !root().classList.contains('editing') && !shown('.pvi-editor-handle'),
    'Editor E closed without writing a correction',
  );
  await gallery();
  const selectedCard = await until(
    () => neo('[data-card][aria-current="true"]'),
    'Restored gallery selection',
  );
  const page = Number(get('.card-heading .dim', selectedCard).textContent.match(/\d+/u)?.[0]);
  await focus(root());
  press('g');
  await until(
    () =>
      root().dataset.mode === 'reader' &&
      viewer.currentPageNumber === page &&
      q(`.page[data-page-number="${page}"] .neo-paper-flash span`, pdf),
    'Gallery G jumped to and highlighted the original PDF crop',
  );
  check(Boolean(initial && next && page), '聚焦 Neo：J/K 切换、P 固定、E 开关编辑、G 跳转原图', {
    initial,
    next,
    page,
  });
  get('button[aria-label^="Unpin "]', get(`[data-pin="${initial}"]`, root())).click();
  await until(() => !neo('[data-pin]'), 'Keyboard pin closed');

  await gallery();
  const search = get('.gallery-search', root());
  await focus(search);
  for (const ch of 'jkepg') press(ch);
  await until(
    () =>
      search.value === 'jkepg' &&
      root().dataset.mode === 'gallery' &&
      !root().classList.contains('editing') &&
      !neo('[data-pin]'),
    'Gallery editor keeps shortcut letters as text',
  );
  search.select();
  pdf.execCommand('delete');
  check(!search.value, '画廊搜索框中 J/K/E/P/G 只作为文本输入');
  await closeTools();
  await focus(viewer.container);
  press('f', true);
  await until(
    () => find() && chrome.activeElement === find(),
    'Ctrl+F opened and focused native Reader find',
  );
  for (const ch of 'jkepg') press(ch);
  await until(
    () => find()?.value === 'jkepg' && root().dataset.tools !== 'open',
    'Native find keeps typing out of Neo',
  );
  press('Escape');
  await until(() => !find(), 'Escape closed native Reader find');
  check(same(basesState(), beforeKeys), '原生 Ctrl+F 与 Neo 快捷键不改变后台 Bases', {
    before: beforeKeys,
    after: basesState(),
  });
  await h.showBases();
  await frames();
  check(same(basesState(), beforeKeys), '切回 Bases：搜索、作用域、选中项和检查器保持原样', {
    before: beforeKeys,
    after: basesState(),
  });
  await returnToReader();

  await h.prepareNotes();
  await until(ready, 'Back in paper-06 before opening the export UI', 12000);
  await gallery();
  (await until(() => shown('[data-card="fig-2"]'), 'paper-06 figure 2 card')).click();
  await click('Focus panel c');
  const noteButton = await until(() => {
    const control = neo('.inspector [data-output-panel="(c)"]');
    return visible(control) && !control.disabled && neo('.inspector canvas')?.width > 10 && control;
  }, 'Real one-panel Zotero note control');
  await h.note('single', () => noteButton.click());
  if (button('Close inspector')) await click('Close inspector');
  await closeTools();
  internal.toggleSidebar(false);
  await until(
    () =>
      ready() &&
      !find() &&
      !shown('.hover-preview') &&
      !shown('.inspector') &&
      !shown('dialog[open]') &&
      !shown('.pvi-editor-handle') &&
      internal._state.sidebarOpen === false,
    'Selected Reader returned to an unobstructed PDF',
  );
  h.track(
    'Neo current Reader mount',
    root(),
    get('#neo-paper-style', pdf),
    get('.paper-launcher', root()),
  );
  check(
    tabs.selectedID === readerID && app.pdfDocument === proxy,
    '单图笔记完成后仍选中原生 paper-06，未残留 Neo 浮层',
  );
};
