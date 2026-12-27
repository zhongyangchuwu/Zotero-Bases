/* global AddonManager, Zotero, Services, IOUtils, Cu, Cc, Ci, owner, win, doc, plan, result, q, all, get, check, until, wait, frames, shot, input, change, scope, scopeID, collection, article, dbValue, members, inTrash, row, cell, roots, externalListeners, configure, current, line */
// Only the acceptance add-on loads this probe. All mutations other than fixture setup
// and the explicit external Notifier cases go through the rendered workspace.
globalThis.triageAudit = async function () {
  const files = '/run/triage-fixture.json';
  const schema = 'extensions.zotero-bases.schema.v1';
  const views = 'extensions.zotero-bases.views.v1';
  const readingGroup = '阅读进度';
  const triageGroup = '文献分诊';
  const paperSelector = '.zb-reading-card[data-item-id]';
  const barSelector = '.zb-reading-progress';
  const triageSelector = '.zb-triage-bar';
  const pickerSelector = '.zb-triage-picker input';
  const entry = (name) => get(`[data-action="${name}"]`);
  const control = (name) => get(`[data-triage="${name}"]`);
  const workspace = () => get('.zb-workspace');
  const active = () => workspace().hasAttribute('data-triage');
  const cards = () => all(paperSelector).map((node) => Number(node.dataset.itemId));
  const rows = () => all('tr[data-item-id]').map((node) => Number(node.dataset.itemId));
  const status = () => get('.zb-table-status').textContent;
  const toolbar = (name) => get(`button[aria-haspopup="dialog"][title="${name}"]`);
  const label = (selector, text) => {
    const node = all(selector).find((candidate) => candidate.textContent.trim() === text);
    if (!node) throw new Error(`No ${text} matching ${selector}`);
    return node;
  };
  const sameIDs = (actual, expected) => actual.join(',') === expected.join(',');
  const view = () => {
    const { active, views: saved } = JSON.parse(Zotero.Prefs.get(views, true));
    return saved.find(({ id }) => id === active);
  };
  const extra = async (id) => (await dbValue(id, 'extra')) ?? null;
  const stats = () => get('.zb-metrics').textContent;
  const choose = (name, value) => change(get(`select[aria-label="${name}"]`), value);
  const press = nativeKeyboard();

  async function click(node) {
    node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    await frames();
    const rect = node.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    if (!node.contains(doc.elementFromPoint(x, y)))
      throw new Error(`Control is obscured: ${node.outerHTML.slice(0, 300)}`);
    const window = Cu.unwaiveXrays(win);
    window.synthesizeMouseEvent('mousedown', x, y, { button: 0, clickCount: 1 });
    window.synthesizeMouseEvent('mouseup', x, y, { button: 0, clickCount: 1 });
  }

  async function layout(name) {
    if (workspace().dataset.layout !== name) {
      await click(toolbar('View actions'));
      await click(get(`[data-layout-choice="${name}"]`));
    }
    await until(
      () => workspace().dataset.layout === name && (name === 'table' ? rows() : cards()).length,
      `open ${name} layout`,
    );
    await frames();
  }

  async function focusCard(id, label) {
    await until(
      () => active() && q(triageSelector)?.getClientRects().length && sameIDs(cards(), [id]),
      label,
    );
    await frames();
    const progress = get(triageSelector);
    return { item: cards()[0], progress: progress.innerText.trim() };
  }

  function checkpoint(state, position, processed, skipped, length = 15) {
    const { progress } = state;
    const count = (label) =>
      Number(progress.match(new RegExp(`(\\d+)\\s+${label}\\b`, 'i'))?.[1] ?? 0);
    check(
      progress.includes(`${position}/${length}`) &&
        count('processed') === processed &&
        count('skipped') === skipped,
      `分诊进度 ${position}/${length} · ${processed} 已处理 · ${skipped} 已跳过`,
      state,
    );
  }

  async function paletteTriage(position) {
    workspace().focus({ preventScroll: true });
    press('k', true);
    const field = await until(() => q('.zb-command-input'), 'Ctrl+K command palette');
    input(field, 'triage');
    const command = get('.zb-command-choice[aria-selected="true"]');
    check(
      command.dataset.command === 'triage' &&
        doc.activeElement === field &&
        /resume triage/i.test(command.textContent) &&
        command.textContent.includes(`${position}/15`),
      'Ctrl+K 可在视图中找到分诊命令',
      command.textContent,
    );
    await shot('triage-palette', 'Ctrl+K · 分诊当前视图', triageGroup);
    press('Enter');
  }

  async function seedTriage() {
    const inbox = await collection('Triage intake');
    const destination = await collection('XT Reviewed reading');
    const elsewhere = await collection('External distractors');
    const ids = [];
    const distractors = [];
    const suffixes = [
      'Coastal biodiversity baseline',
      'Sampling restoration sites',
      'Species-area estimates',
      'Recruitment in floodplains',
      'Bird occupancy in urban greenways',
      'Intercept surveys across seasons',
      'Measuring canopy density',
      'Repeatability of transect counts',
      'Tidal wetland field protocol',
      'Effort corrections for acoustic surveys',
      'Tracking habitat fragments',
      'Comparative site surveys',
      'Tree diversity across parks',
      'Habitat resilience indicators',
      'Landscape restoration synthesis',
    ];
    await Zotero.DB.executeTransaction(async () => {
      for (const [index, suffix] of suffixes.entries()) {
        const title = `Screening ${String(index + 1).padStart(2, '0')} · ${suffix}`;
        const item = article(title, index, index === 2 ? [inbox.id, elsewhere.id] : [inbox.id]);
        if (index === 2 || index === 4)
          item.setField(
            'extra',
            `Citation Key: screening${index + 1}\nArchive note: keep this line`,
          );
        await item.save({ skipSelect: true });
        ids.push(item.id);
      }
      for (const [title, parent] of [
        ['A local non-match', inbox],
        ['Another local non-match', inbox],
        ['Screening 00 · Wrong collection', elsewhere],
        ['Screening 99 · Wrong collection', elsewhere],
      ]) {
        const item = article(title, 0, [parent.id]);
        await item.save({ skipSelect: true });
        distractors.push(item.id);
      }
    });
    const pdfs = {};
    const reading = [
      [0, null, 14],
      [1, 0, 14],
      [2, 13, 14],
      [4, 8, 14],
      [7, 6, 11],
      [8, 4, null],
    ];
    const limit = Zotero.Prefs.get('fulltext.pdfMaxPages');
    for (const [index, pageIndex, total] of reading) {
      const id = ids[index];
      if (total === null) Zotero.Prefs.set('fulltext.pdfMaxPages', 0);
      try {
        const pdf = await Zotero.Attachments.importFromFile({
          file: `/run/reading-${total ?? 14}.pdf`,
          parentItemID: id,
          saveOptions: { skipSelect: true },
        });
        if (pageIndex !== null) await pdf.setAttachmentLastPageIndex(pageIndex);
        pdfs[id] = pdf.id;
      } finally {
        if (total === null) Zotero.Prefs.set('fulltext.pdfMaxPages', limit);
      }
    }
    const note = new Zotero.Item('note');
    note.libraryID = Zotero.Libraries.userLibraryID;
    note.parentID = ids[4];
    note.setNote('<p>Compare the ninth-page figures with the study protocol.</p>');
    await note.saveTx({ skipSelect: true });
    const pdf = await Zotero.Items.getAsync(pdfs[ids[4]]);
    const other = await Zotero.Items.getAsync(pdfs[ids[1]]);
    for (let index = 0; index < 10; index++) await annotation(pdf, index, 8);
    for (let index = 0; index < 2; index++) await annotation(other, index, 0);
    // importFromFile awaits Zotero's normal full-text indexing.
    const evidence = await Promise.all(
      Object.entries(pdfs).map(async ([id, file]) => {
        const attachment = await Zotero.Items.getAsync(file);
        const indexed = await Zotero.Fulltext.getPages(file);
        return {
          item: Number(id),
          pdf: file,
          pageIndex: attachment.getAttachmentLastPageIndex(),
          total: indexed?.total ?? null,
        };
      }),
    );
    check(
      evidence.every(
        (entry, index) =>
          entry.pageIndex === reading[index][1] && entry.total === reading[index][2],
      ),
      '原生 PDF 索引与附属阅读状态：未读、部分阅读、读完与页数未知',
      { evidence, note: note.id },
    );
    const extras = Object.fromEntries(
      await Promise.all(
        [...ids, ...distractors, ...Object.values(pdfs), note.id].map(async (id) => [
          id,
          await extra(id),
        ]),
      ),
    );
    return {
      ids,
      inbox: inbox.id,
      scope: scopeID(inbox),
      destination: destination.id,
      elsewhere: elsewhere.id,
      pdfs,
      extras,
    };
  }

  async function unchangedExtra({ extras }, erased) {
    const surviving = Object.keys(extras)
      .map(Number)
      .filter((id) => id !== erased);
    const actual = await Promise.all(surviving.map(extra));
    const custom = JSON.parse(Zotero.Prefs.get(schema, true));
    check(
      !custom.length && surviving.every((id, index) => actual[index] === extras[id]),
      '不新增自定义属性，原有 Extra 逐字保留，空值没有被填充',
      { compared: surviving.length, reserved: actual.filter(Boolean), properties: custom.length },
    );
  }

  async function filterCollection(fixture) {
    const { scope: id, ids } = fixture;
    await until(() => scope(id), 'collection created through Zotero');
    await click(line(id));
    await until(() => current(id) && status() === '17 items', '17 native collection members');
    await click(toolbar('Filters'));
    await click(get('[data-add-condition="-1"]'));
    choose('Filter condition · 1', 'contains');
    input(get('input[aria-label="Filter value · 1"]'), 'Screening ');
    press('Escape');
    const savedFilter = () =>
      view().scope === id && view().filters.some(({ value }) => value.trim() === 'Screening');
    await until(
      () => sameIDs(rows(), ids) && status() === 'Matched 15 / 17 items' && savedFilter(),
      'saved collection filter',
    );
    check(savedFilter(), '通过文库树与视图筛选得到按标题排序的 15 条，排除集合内外干扰项', {
      scope: id,
      ids: rows(),
      count: status(),
    });
  }

  async function addColumn(name, search) {
    await click(toolbar('Columns'));
    input(get('.zb-column-search'), search);
    const checkbox = get('.zb-column-rule input[type="checkbox"]', get('.zb-column-pane'));
    check(!checkbox.checked && !checkbox.disabled, `无需自定义属性即可启用 ${search}`);
    await click(checkbox);
    // First Escape clears the column search, the second closes the pane.
    press('Escape');
    press('Escape');
    await until(() => q(`[data-header-column="${name}"]`), `${name} column visible`);
  }

  async function sort(name, direction) {
    await click(get(`[data-header-column="${name}"]`));
    await click(label('.zb-popover:not([hidden]) button', `Sort ${direction}`));
    await until(
      () => q(`th[aria-sort="${direction}"] [data-header-column="${name}"]`),
      `${name} ${direction}`,
    );
  }

  function measureBar(parent, name) {
    const bar = get(barSelector, parent);
    const rect = bar.getBoundingClientRect();
    const title = bar.title;
    const percent = parseFloat(bar.style.getPropertyValue('--zb-reading-percent'));
    check(
      rect.height === 2 &&
        rect.width > 0 &&
        /^Page 9\s*\/\s*14\s*·\s*64%$/.test(title) &&
        Math.abs(percent - (9 / 14) * 100) < 0.001,
      `${name} · 2px 原生读进度，悬浮提示 9/14 页与 64%`,
      { height: rect.height, width: rect.width, title, percent },
    );
  }

  async function toggleProgress() {
    await click(toolbar('Columns'));
    await click(entry('reading-progress'));
    press('Escape');
  }

  async function readingFlow(fixture) {
    const { ids, pdfs } = fixture;
    const [unread, started, finished, noPdf, reading, , , near, unknown] = ids;
    const progress = (id) => cell(id, 'readingProgress').textContent.trim();
    await addColumn('readingProgress', 'Reading progress');
    await addColumn('annotationsCount', 'Annotations');
    check(
      progress(unread) === '0%' &&
        progress(started) === '7%' &&
        progress(finished) === '100%' &&
        !progress(noPdf) &&
        progress(reading) === '64%' &&
        progress(near) === '64%' &&
        progress(unknown) === '—' &&
        cell(reading, 'notesCount').textContent.trim() === '1',
      '可选原生列：已读、未读、无 PDF 分开，并独立保留笔记计数',
      [unread, started, finished, noPdf, reading, near, unknown].map(progress),
    );
    measureBar(cell(reading, 'title'), '表格标题');
    check(get(barSelector, row(unread)).title === 'Not started', '未读 PDF 明确提示尚未开始阅读');
    const unknownBar = get(barSelector, row(unknown));
    check(
      /Page 5.*Total pages unknown/.test(unknownBar.title) &&
        !unknownBar.style.getPropertyValue('--zb-reading-percent') &&
        !q(barSelector, row(noPdf)),
      '总页数未知仍显示真实当前页，无 PDF 不生成进度条',
      unknownBar.title,
    );
    await shot('reading-table', '表格 · 原生进度、注释及笔记', readingGroup);
    await toggleProgress();
    await until(
      () => !q(barSelector) && view().hideReadingProgress === true,
      'hide table progress',
    );
    check(
      cell(reading, 'readingProgress').textContent.trim() === '64%',
      '显示开关只隐藏微进度条，不移除数值列',
    );
    await toggleProgress();
    await until(() => q(barSelector, row(reading)), 'restore table progress');
    await sort('readingProgress', 'ascending');
    const withPdf = [unread, started, near, reading, finished];
    check(
      sameIDs(
        rows().filter((id) => withPdf.includes(id)),
        withPdf,
      ),
      '进度按原始精度排序：7/11 和 9/14 均显示 64%，但较小值先于标题排序',
      rows(),
    );
    choose('Statistics', 'mean:readingProgress');
    check(stats().includes('Avg 47%'), '进度均值包含未读 0，排除无 PDF 和未知总页数', stats());
    await sort('annotationsCount', 'descending');
    check(
      sameIDs(rows().slice(0, 2), [reading, started]) &&
        cell(reading, 'annotationsCount').textContent.trim() === '10' &&
        cell(started, 'annotationsCount').textContent.trim() === '2',
      '注释列按数值排序：真实 10 条在 2 条之前',
      rows()
        .slice(0, 2)
        .map((id) => [id, cell(id, 'annotationsCount').textContent]),
    );
    choose('Statistics', 'sum:annotationsCount');
    check(stats().includes('Sum 12'), '全视图注释求和为 12', stats());
    const pdf = await Zotero.Items.getAsync(pdfs[reading]);
    const added = await annotation(pdf, 10, 8);
    const nativeCount = await Zotero.DB.valueQueryAsync(
      'SELECT COUNT(*) FROM itemAnnotations WHERE parentItemID=?',
      [pdf.id],
    );
    await until(
      () =>
        cell(reading, 'annotationsCount').textContent.trim() === '11' && stats().includes('Sum 13'),
      'annotation Notifier refreshes the parent row and aggregate',
    );
    check(nativeCount === 11, '外部 Zotero 注释写入通过 Notifier 更新行与合计', {
      annotation: added.id,
      nativeCount,
      stats: stats(),
    });
    const quick = (name) => click(get(`[data-quick="${name}"]`));
    await quick('unread');
    await until(() => sameIDs(rows(), [unread]), 'Unread filters only untouched PDFs');
    check(status() === 'Matched 1 / 17 items', '未读胶囊排除无 PDF 与读过第 1 页', rows());
    await quick('clear');
    await until(() => rows().length === ids.length, 'clear unread filter');
    await quick('reading');
    await until(
      () => sameIDs(rows(), [reading, started, near, unknown]),
      'Reading filters include known partial and unknown total',
    );
    check(
      status() === 'Matched 4 / 17 items',
      '在读胶囊保留总页数未知，排除未读、无 PDF 与最后一页',
      rows(),
    );
    await shot('reading-filter', '在读 · 从原生页码筛选记录', readingGroup);
    const turning = await Zotero.Items.getAsync(pdfs[started]);
    await turning.setAttachmentLastPageIndex(13);
    await until(() => sameIDs(rows(), [reading, near, unknown]), 'last page leaves Reading');
    await turning.setAttachmentLastPageIndex(0);
    await until(
      () => sameIDs(rows(), [reading, started, near, unknown]) && progress(started) === '7%',
      'return to first page rejoins Reading',
    );
    check(
      get(barSelector, row(started)).title === 'Page 1/14 · 7%',
      '原生页码变更自动更新阅读中胶囊、进度列和微条',
      rows(),
    );
    await quick('clear');
    await sort('title', 'ascending');
    await layout('digest');
    const digestCard = () => q(`${paperSelector}[data-item-id="${reading}"]`);
    await until(digestCard, 'digest renders the ninth-page card');
    measureBar(digestCard(), '摘要流');
    await toggleProgress();
    await until(() => !q(barSelector, digestCard()), 'hide digest progress');
    await toggleProgress();
    await until(() => q(barSelector, digestCard()), 'restore digest progress');
    digestCard().scrollIntoView({ block: 'center' });
    await frames();
    for (const appearance of ['classic', 'terminal', 'modern']) {
      let light;
      for (const scheme of ['light', 'dark']) {
        Services.prefs.setIntPref('browser.theme.toolbar-theme', scheme === 'light' ? 1 : 0);
        configure({ appearance });
        await until(
          () =>
            workspace().dataset.appearance === appearance &&
            win.matchMedia(`(prefers-color-scheme: ${scheme})`).matches,
          `${appearance}/${scheme} applied to the workspace`,
        );
        await frames();
        const color = win.getComputedStyle(workspace()).backgroundColor;
        if (scheme === 'light') light = color;
        check(scheme === 'light' || color !== light, `${appearance} / ${scheme} 背景配色`, color);
        measureBar(digestCard(), `${appearance} / ${scheme}`);
        const { top, bottom } = get(barSelector, digestCard()).getBoundingClientRect();
        const viewport = get('.zb-reading').getBoundingClientRect();
        check(
          top >= viewport.top && bottom <= viewport.bottom,
          '截图中的第 9 页进度条位于可见摘要流内',
          { top, bottom, viewportTop: viewport.top, viewportBottom: viewport.bottom },
        );
        await shot(
          `triage-${appearance}-${scheme}`,
          `${appearance} · ${scheme === 'light' ? '浅色' : '深色'}摘要流`,
          '主题对照',
        );
      }
    }
    Services.prefs.setIntPref('browser.theme.toolbar-theme', 1);
  }

  async function firstPass(fixture) {
    const { ids, destination, inbox, elsewhere } = fixture;
    const [one, two, three, four, five, six] = ids;
    await click(entry('triage'));
    const start = await focusCard(one, 'top entry starts the saved digest');
    const progress = get(triageSelector);
    const text = doc.createTreeWalker(progress, win.NodeFilter.SHOW_TEXT);
    let counter = text.nextNode();
    while (counter && !counter.nodeValue.includes('1/15')) counter = text.nextNode();
    const range = doc.createRange();
    if (counter) range.selectNodeContents(counter);
    check(
      start.progress.includes('1/15') && range.getClientRects().length === 1,
      '顶部入口逐条分诊：15 条队列只挂载当前卡，进度条为单行',
      start,
    );
    checkpoint(start, 1, 0, 0);
    await shot('triage-start', '摘要流入口 · 第 1 / 15 条', triageGroup);
    for (const id of ids.slice(1)) {
      press('ArrowRight');
      await focusCard(id, `ordered queue next: ${id}`);
    }
    for (const id of ids.slice(0, -1).reverse()) {
      press('ArrowLeft');
      await focusCard(id, `ordered queue previous: ${id}`);
    }
    checkpoint(await focusCard(one, 'review did not change marks'), 1, 0, 0);
    check(cards()[0] === one, '左右键逐条核对 15 个 ID、过滤、范围与排序', ids);
    press('k');
    checkpoint(await focusCard(two, 'K advances from one to two'), 2, 1, 0);
    press('s');
    checkpoint(await focusCard(three, 'S advances from two to three'), 3, 1, 1);
    press('x', true);
    await frames();
    check(
      sameIDs(cards(), [three]) && !(await inTrash(three)),
      'Ctrl+X 不会触发无修饰键 X 的移入回收站操作',
      three,
    );
    press('m');
    const move = await until(() => q(pickerSelector), 'M collection picker');
    check(doc.activeElement === move, '集合选择器获得输入焦点');
    press('x');
    press('t');
    await frames();
    check(
      move.value === 'xt' && sameIDs(cards(), [three]) && !(await inTrash(three)),
      '输入区域的 X/T 是文本，不触发删除、打标签或推进',
      { text: move.value, item: cards()[0] },
    );
    check(
      get('.zb-triage-picker [aria-selected="true"]').textContent.includes('XT Reviewed reading'),
      '集合名的前缀匹配优先于路径中的子串',
    );
    await shot('triage-collection', 'M · 输入集合名，Enter 选择首个匹配项', triageGroup);
    press('Enter');
    checkpoint(await focusCard(four, 'M plus Enter advances after native move'), 4, 2, 1);
    const membership = {
      target: await members(destination),
      old: (await members(inbox)).includes(three),
      other: (await members(elsewhere)).includes(three),
    };
    check(
      sameIDs(membership.target, [three]) && !membership.old && membership.other,
      'M 将第 3 条从队列来源移到目标集合，保留其他成员关系',
      membership,
    );
    press('t');
    const tag = await until(() => q(pickerSelector), 'T tag picker');
    input(tag, 'Triage audit tag');
    press('Enter');
    checkpoint(await focusCard(five, 'T plus Enter advances after native tagging'), 5, 3, 1);
    const tagged = await Zotero.DB.valueQueryAsync(
      'SELECT name FROM itemTags JOIN tags USING (tagID) WHERE itemID=? AND name=?',
      [four, 'Triage audit tag'],
    );
    check(tagged === 'Triage audit tag', 'T 写入真实 Zotero 标签', { item: four, tag: tagged });
    press('x');
    checkpoint(await focusCard(six, 'X moves five to native Trash then advances'), 6, 4, 1);
    check(await inTrash(five), 'X 将第 5 条移入原生回收站', five);
    press('z');
    const undo = await focusCard(five, 'Z restores and refocuses five');
    checkpoint(undo, 5, 3, 1);
    check(!(await inTrash(five)), 'Z 从原生回收站恢复第 5 条并返回该卡', undo);
    await unchangedExtra(fixture);
    await shot('triage-restored', 'Z · 恢复第 5 条，保留本机队列位置', triageGroup);
    // Only fixture IDs and baselines are saved by the driver. The workspace alone
    // must persist the user's view, queue position and actions.
    await IOUtils.writeUTF8(files, JSON.stringify(fixture));
  }

  async function uninstall() {
    const addon = await AddonManager.getAddonByID(plan.productID);
    const plugin = Cu.getGlobalForObject(Zotero.ZoteroBases.api.open);
    check(externalListeners(plugin).length > 0, '可归属已挂载工作区的外部监听');
    await addon.disable();
    await until(
      () => !addon.isActive && !Zotero.ZoteroBases && !roots().length,
      'disable workspace',
    );
    const listeners = externalListeners(plugin);
    await addon.uninstall();
    await until(async () => !(await AddonManager.getAddonByID(plan.productID)), 'uninstall XPI');
    return listeners;
  }

  async function unload() {
    const selectors = [
      '[data-zotero-bases]',
      '.zb-workspace',
      '.zb-triage-actions',
      triageSelector,
      paperSelector,
      `${paperSelector} ${barSelector}`,
      pickerSelector,
    ];
    const weak = selectors.map((selector) => [selector, new WeakRef(Cu.waiveXrays(get(selector)))]);
    // Don't pin the plugin global in the frame where collection is measured.
    const listeners = await uninstall();
    // The restarted profile installs bundled translators after UI readiness.
    // Let that I/O finish before quitting the process.
    await Zotero.Schema.schemaUpdatePromise;
    await new Promise((resolve) => owner.requestIdleCallback(resolve, { timeout: 1000 }));
    for (let i = 0; i < 3; i++) {
      await wait(50);
      Cu.forceGC();
      Cu.forceCC();
    }
    await wait(50);
    const remaining = {
      dom: all([...selectors, '.zb-popover', '.zb-page-cache-frame'].join(',')).length,
      refs: weak.filter(([, ref]) => ref.deref()).map(([selector]) => selector),
      listeners,
      observers: Zotero.Notifier.getLeakedObserverIDs().filter((id) =>
        id.startsWith('zotero-bases'),
      ),
      errors: result.errors.length,
      hostErrors: result.hostErrors.length,
    };
    result.residuals = { tracked: weak.length, ...remaining };
    check(
      Object.values(remaining).every((value) =>
        Array.isArray(value) ? !value.length : value === 0,
      ),
      '打开分诊选择器时停用并卸载插件：DOM、弱引用、监听、Notifier 与控制台错误清零',
      remaining,
    );
  }

  async function restartPass(fixture) {
    const { ids, pdfs } = fixture;
    const [one, , , , five, six, seven] = ids;
    await until(
      () => current(fixture.scope) && /resume triage/i.test(entry('triage').textContent),
      'same-profile restart offers the saved paused snapshot',
    );
    const resume = entry('triage');
    check(
      !active() && resume.textContent.includes('5/15'),
      '整进程重启后从暂停状态显示保存的第 5 / 15 条',
      { label: resume.textContent, processStartedAt: result.processStartedAt },
    );
    await shot('triage-restart-paused', '第二次启动 · 恢复第 5 / 15 条的入口', triageGroup);
    await click(resume);
    const resumed = await focusCard(five, 'resume after restart restores fifth paper');
    checkpoint(resumed, 5, 3, 1);
    check(!(await inTrash(five)), '重启后第 5 条仍已从 Zotero 回收站恢复', resumed);
    await shot('triage-restart', '同一 Profile 重启 · 继续处理第 5 条', triageGroup);
    const removed = await Zotero.Items.getAsync(six);
    removed.deleted = true;
    await removed.saveTx({ skipSelect: true });
    check(await inTrash(six), '外部 Zotero 操作将待分诊的第 6 条移入回收站', six);
    await removed.eraseTx();
    check(
      !(await Zotero.DB.valueQueryAsync('SELECT COUNT(*) FROM items WHERE itemID=?', [six])),
      '外部 Zotero 永久删除第 6 条',
      six,
    );
    press('k');
    const advanced = await focusCard(seven, 'advance past externally erased paper');
    checkpoint(advanced, 7, 4, 1);
    check(advanced.item === seven, '安全跳过已删条目：从第 5 条推进到第 7 条', advanced);
    await shot('triage-skip-missing', '外部删除 · 自动跳过', triageGroup);
    press('ArrowLeft');
    checkpoint(await focusCard(five, 'review previous available paper'), 5, 4, 1);
    press('o');
    const reader = await until(
      () => Zotero.Reader.getByTabID(owner.Zotero_Tabs.selectedID),
      'O opens the native Zotero reader',
    );
    const readerTab = owner.Zotero_Tabs.selectedID;
    const page = await until(
      () => reader.getCurrentPage() === '9' && reader.getCurrentPage(),
      'native reader opens the stored ninth page',
    );
    check(reader.itemID === pdfs[five], 'O 打开当前条目真实 PDF 的保存页码，不改变分诊位置', {
      pdf: reader.itemID,
      page,
    });
    await shot('reader', 'O · Zotero 原生 PDF 阅读器', triageGroup);
    owner.Zotero_Tabs.close(readerTab);
    await until(
      () => owner.Zotero_Tabs.selectedType === 'zoterobases',
      'return to Bases after reader',
    );
    checkpoint(await focusCard(five, 'current paper after closing native PDF'), 5, 4, 1);
    check(workspace().contains(doc.activeElement), '从原生阅读器返回时焦点回到分诊工作区');
    press('ArrowRight');
    checkpoint(await focusCard(seven, 'review next available paper'), 7, 4, 1);
    await click(control('pause'));
    await until(() => !active() && cards().length > 1, 'pause shows digest');
    await layout('table');
    await paletteTriage(7);
    checkpoint(await focusCard(seven, 'command palette resumes triage from the table'), 7, 4, 1);
    await click(control('reset'));
    await until(() => !active() && rows().length === 13, 'reset returns to the filtered table');
    check(
      !/resume triage/i.test(entry('triage').textContent) &&
        !rows().includes(six) &&
        !rows().includes(ids[2]),
      '暂停还原视图，命令面板恢复；重置清空队列而不撤回数据库变动',
      rows(),
    );
    await click(entry('triage'));
    checkpoint(await focusCard(one, 'fresh queue starts with the first paper'), 1, 0, 0, 13);
    await unchangedExtra(fixture, six);
    press('m');
    await until(() => q(pickerSelector), 'open picker during unload');
  }

  check(Services.appinfo.OS === 'Linux', '真实 Linux Gecko 窗口', {
    os: Services.appinfo.OS,
    platform: Services.appinfo.platformVersion,
  });
  if (plan.restart) {
    await restartPass(await IOUtils.readJSON(files));
    await unload();
  } else {
    const fixture = await seedTriage();
    await filterCollection(fixture);
    await readingFlow(fixture);
    await firstPass(fixture);
  }
};
