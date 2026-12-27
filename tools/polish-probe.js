/* global Zotero, Services, AddonManager, Cu, Cc, Ci, owner, win, doc, plan, result, q, all, get, until, wait, frames, shot, check, collection, scopeID, article, nativeKeyboard, annotation, configure, current, count, navigate, resize, row, cell, input, externalListeners, roots, dbValue, inTrash */
// Loaded only by the isolated native audit add-on, against both production XPIs.
async function stressLibrary() {
  const shelf = await collection('Field notes · 生态系统观测与协作数据');
  const empty = await collection('Archive · Empty');
  await collection('Field reports');
  const record = '10.2468/' + 'longitudinalFieldObservation'.repeat(5);
  const url = `https://example.org/fieldwork/${record}/supplementary-data`;
  const title = `跨尺度城市生态观测与迁徙通道建模：ΔT ≤ 1.5 °C，Σᵢ wᵢxᵢ ± σ² · A multi-institutional, high-dimensional, long-term-before-and-after-control-impact study of riparian restoration: ${url} DOI:${record}`;
  const abstract = `将多年逐日观测配准到同一空间尺度，对比恢复工程前后河岸缓冲带、林地和湿地中的种群变化。We estimate interannual variation in habitat connectivity with paired observations and report uncertainty by region, site and transect. Source: ${url} `;
  const subjects = [
    'Watershed surveys',
    '沿岸植物群落与生态修复',
    'Sampling design',
    '春季',
    'σ²',
    'Cross-site replication',
    '林冠覆盖度',
    'Bird migration',
    'Groundwater',
    '待复核',
    'Fieldwork protocol',
    '群落演替',
    'Counterfactual-analysis-of-seasonal-sampling',
    '长期定位观测',
  ];
  const authors = Array.from({ length: 28 }, (_, i) => ({
    firstName: ['Mira', 'Liang', 'Olivia', 'Hiro', 'Priya', 'Clara', 'Adrian'][Math.floor(i / 4)],
    lastName: ['Rivera', 'Chen', 'Sharma', 'Ito'][i % 4],
    creatorType: 'author',
  }));
  const entries = [];
  await Zotero.DB.executeTransaction(async () => {
    const topics = [
      title,
      'Isotope-envelope analysis of restored forest plots',
      '光周期的纬度梯度与长期气候变化',
      'Microclimate and species turnover in fragmented wetlands',
      '海岸带研究数据门户：野外调查网页快照',
      'Riparian forest recovery and spring floods',
      'Coastal biodiversity in a changing climate',
      'Seasonal turnover of dryland bird communities',
      'Pollen limitation after ecological restoration',
      'Linking habitat structure to migratory success',
    ];
    for (let i = 0; i < 24; i++) {
      const name = `${String(i + 1).padStart(2, '0')} · ${topics[i] ?? topics[5 + (i % 5)] + ' · Transect ' + (i - 8)}`;
      const item = i === 4 ? new Zotero.Item('webpage') : article(name, i, [shelf.id]);
      if (i === 4) {
        item.libraryID = Zotero.Libraries.userLibraryID;
        item.setField('title', name);
        item.setField('url', url);
        item.setCollections([shelf.id]);
      }
      if (i === 0 || i === 11) {
        item.setCreators(authors);
        item.setField('abstractNote', abstract.repeat(8));
        item.setField('DOI', record);
        item.setField('url', url);
        for (const tag of subjects) item.addTag(tag);
      }
      if (i === 2) item.setField('abstractNote', '');
      // Existing optional board field; the UI never writes it. The other views use native fields.
      if (i < 18) item.setField('extra', 'Stage: Reading\nCitation Key: plots' + i);
      else if (i < 22) item.setField('extra', 'Stage: Reviewed');
      await item.save({ skipSelect: true });
      entries.push(item);
    }
  });
  const pdfStates = [];
  for (const [i, pages, page] of [
    [0, 100, 1],
    [1, 12, 12],
    [2, 8, 0],
    [3, 14, 9],
  ]) {
    const pdf = await Zotero.Attachments.importFromFile({
      file: `/run/reading-${pages}.pdf`,
      parentItemID: entries[i].id,
      saveOptions: { skipSelect: true },
    });
    if (page) await pdf.setAttachmentLastPageIndex(page - 1);
    if (!i) for (let j = 0; j < 42; j++) await annotation(pdf, j, 0);
    const indexed = await Zotero.Fulltext.getPages(pdf.id);
    const marks = await Zotero.DB.valueQueryAsync(
      'SELECT COUNT(*) FROM itemAnnotations WHERE parentItemID=?',
      [pdf.id],
    );
    if (
      indexed.total !== pages ||
      (pdf.getAttachmentLastPageIndex() ?? -1) + 1 !== page ||
      Number(marks) !== (i ? 0 : 42)
    )
      throw new Error(`Invalid native PDF fixture ${i}`);
    pdfStates.push({ page, pages, marks });
  }
  await Zotero.Tags.setColor(entries[0].libraryID, 'Fieldwork', '#178477');
  const ids = entries.map((item) => item.id);
  const stored = await Promise.all(ids.map((id) => dbValue(id, 'extra')));
  const fixture = {
    count: ids.length,
    authors: entries[0].getCreators().length,
    tags: entries[0].getTags().length,
    webAuthors: entries[4].getCreators().length,
    title: title.length,
    abstract: entries[0].getField('abstractNote').length,
    pdfStates,
  };
  check(
    fixture.authors >= 25 &&
      !fixture.webAuthors &&
      fixture.tags === 15 &&
      fixture.abstract > 1000 &&
      !entries[2].getField('abstractNote'),
    '真实 Zotero 条目、网页、长标题、摘要、作者、标签与四档 PDF 状态',
    fixture,
  );
  Zotero.Prefs.set(
    'extensions.zotero-bases.schema.v1',
    JSON.stringify([{ key: 'Stage', type: 'single-select', options: ['Reading', 'Reviewed'] }]),
    true,
  );
  const view = {
    ...plan.table,
    scope: scopeID(shelf),
    name: 'Field observations · 研究资料',
    columns: [
      'title',
      'creators',
      'readingProgress',
      'annotationsCount',
      'tags',
      'year',
      'pdf',
      'notesCount',
    ],
    columnWidths: {
      title: 235,
      creators: 162,
      readingProgress: 143,
      annotationsCount: 112,
      tags: 170,
    },
    board: {
      laneField: 'property:Stage',
      cardFields: ['creators', 'year', 'tags', 'pdf', 'annotationsCount'],
      hideEmptyLanes: false,
      collapsedLanes: [],
    },
  };
  Zotero.Prefs.set(
    'extensions.zotero-bases.views.v1',
    JSON.stringify({ active: view.id, views: [view] }),
    true,
  );
  await until(
    () =>
      current(view.scope) &&
      count(view.scope) === ids.length &&
      row(ids[0]) &&
      q('td[data-column="annotationsCount"]', row(ids[0]))?.textContent.trim() === '42',
    'load native stress library',
  );
  return { ids, stored, scope: view.scope, empty: scopeID(empty) };
}

async function exercisePolish({ ids, scope, empty }, size, width, height, appearance, scheme) {
  const key = `${size}-${appearance}-${scheme}`;
  const first = ids[0];
  const surface = get('.zb-workspace');
  const panel = get('.zb-panel');
  const press = nativeKeyboard();
  const control = (name) => get(`[data-triage="${name}"]`);
  const trigger = get('[data-action="triage"]');
  const search = get('.zb-search input');
  const currentID = () => Number(doc.activeElement?.closest('[data-item-id]')?.dataset.itemId);
  const node = (view, id = first) =>
    view === 'table'
      ? q(`tr[data-item-id="${id}"] td[data-column="title"]`)
      : q(`.zb-${view === 'board' ? 'board' : 'reading'}-card[data-item-id="${id}"]`);
  const currentCard = () => q('.zb-reading-card[data-item-id]');
  const inQueue = () => surface.hasAttribute('data-triage');
  const complete = () => !get('.zb-triage-complete').hidden;
  const position = () => get('.zb-triage-bar strong').textContent;
  const ready = () => q('.zb-triage-bar[aria-busy="false"]');
  const inspect = () => get('.zb-shell-right').dataset.open === 'true';
  const group = `${size === 'narrow' ? '窄屏' : '宽屏'} · ${appearance} / ${scheme}`;
  const special = appearance === 'classic' && scheme === 'light';
  const states = {
    key,
    width: win.outerWidth,
    height: win.outerHeight,
    net: panel.clientWidth,
    metrics: [],
    focus: [],
  };
  result.polish.push(states);
  const { metrics, focus } = states;
  function assertFocus(name, condition, reason) {
    const active = doc.activeElement;
    const inside =
      active &&
      active !== doc.body &&
      surface.contains(active) &&
      active.getClientRects().length &&
      owner.Zotero_Tabs.selectedType === 'zoterobases';
    const ok = !!(inside && condition);
    focus.push({
      name,
      ok,
      active: `${active?.localName}.${active?.className || ''}${currentID() ? ' #' + currentID() : ''}`,
      ...(!ok && { reason: inside ? reason || '目标控件不符' : '焦点离开工作区' }),
    });
  }
  const triageFocus = () =>
    !!doc.activeElement?.closest('.zb-reading-card,.zb-triage-actions,.zb-triage-complete');
  function verify(metric, kind, passed, target, detail) {
    metric.counts[kind] = (metric.counts[kind] || 0) + 1;
    if (!passed) metric.violations.push({ kind, target, detail });
  }
  function unobscured(metric, name, element) {
    const item = element?.closest('[data-item-id]');
    const clip = item?.closest('.zb-table-wrap,.zb-board-lane-scroll,.zb-reading');
    if (!clip) return verify(metric, 'occlusion', false, name, '未渲染当前条目');
    const box = item.getBoundingClientRect();
    const header = q('thead th', clip);
    const bounds = clip.getBoundingClientRect();
    const min = Math.max(bounds.top, header?.getBoundingClientRect().bottom || 0);
    const max = bounds.top + clip.clientTop + clip.clientHeight;
    const left = Math.max(bounds.left, box.left);
    const right = Math.min(bounds.right, box.right);
    const x = (left + right) / 2;
    const hits = [box.top + 4, box.bottom - 4].every((y) =>
      item.contains(doc.elementFromPoint(x, y)),
    );
    verify(metric, 'occlusion', box.top >= min - 1 && box.bottom <= max + 1 && hits, name, {
      min,
      max,
      top: box.top,
      bottom: box.bottom,
      hits,
    });
  }
  function sampleState(metric, state) {
    const sample = globalThis.polishGeometry(metric.view);
    for (const [kind, n] of Object.entries(sample.counts))
      metric.counts[kind] = (metric.counts[kind] || 0) + n;
    for (const [kind, ratio] of Object.entries(sample.ratios))
      metric.ratios[kind] = Math.min(metric.ratios[kind] ?? Infinity, ratio);
    for (const failure of sample.violations) metric.violations.push({ ...failure, state });
  }
  async function openPalette() {
    press('k', true);
    const field = await until(() => q('.zb-command-input'), 'command palette');
    return field;
  }
  async function command(name) {
    const field = await openPalette();
    input(field, name);
    const choice = get('.zb-command-choice[aria-selected="true"]');
    if (choice.dataset.command !== name)
      throw new Error(`Expected ${name}, got ${choice.dataset.command}`);
    press('Enter');
    await frames();
  }
  async function layout(name) {
    const active = currentID();
    await command(name);
    await until(() => surface.dataset.layout === name && node(name), `layout ${name}`);
    await frames();
    assertFocus(
      `切换到 ${name}`,
      currentID() === active && node(name, active)?.contains(doc.activeElement),
      '布局切换未保持当前条目',
    );
  }
  async function capture(view, title) {
    await frames();
    const metric = globalThis.polishGeometry(view);
    metrics.push(metric);
    await shot(`${key}-${view}`, title, group);
    const record = view === 'table' ? row(first) : node(view);
    const byline = q(
      view === 'gallery' ? '.zb-reading-about' : '.zb-reading-authors,[data-column="creators"]',
      record,
    );
    verify(
      metric,
      'content',
      byline?.textContent.includes('+27') && byline.title.includes('Adrian Ito'),
      '28 位作者与完整提示',
      byline?.textContent,
    );
    const label = get('.zb-item-title,.zb-board-card-title,.zb-reading-title', record);
    verify(
      metric,
      'content',
      label.title.includes('DOI:10.2468/') &&
        label.getBoundingClientRect().height <=
          3.1 * parseFloat(win.getComputedStyle(label).lineHeight),
      '标题收口与悬停全文',
      label.getBoundingClientRect().height,
    );
    if (view === 'gallery') {
      const web = node(view, ids[4]);
      verify(
        metric,
        'content',
        q('.zb-reading-cover-status', web)?.innerText === 'No PDF' &&
          !q('.zb-reading-authors', web) &&
          !q('.zb-reading-cover img', web),
        '零作者网页与无 PDF 封面',
        web.innerText,
      );
    }
    if (view === 'table') {
      const states = ids.slice(0, 5).map((id) => cell(id, 'readingProgress').textContent.trim());
      verify(
        metric,
        'progress',
        states.join('/') === '1%/100%/0%/64%/' && !q('.zb-reading-progress', row(ids[4])),
        '已启动、完成、未读、中段、无 PDF',
        states,
      );
    }
    if (view !== 'gallery') {
      const pills = get('[data-column="tags"] .zb-cell-pills', record);
      const more = get('.zb-cell-pill-more', pills);
      const shown = all('.zb-cell-pill:not([hidden])', pills);
      verify(
        metric,
        'content',
        !more.hidden &&
          Number(more.textContent) === 15 - shown.length + 1 &&
          shown.every((p) => Math.abs(p.offsetTop - more.offsetTop) < 2),
        '15 个标签单行与 +N',
        shown.map((p) => p.textContent),
      );
    }
    if (view === 'triage' || view === 'digest') {
      const paragraph = get('.zb-reading-abstract', record);
      verify(
        metric,
        'content',
        paragraph.title === paragraph.textContent &&
          paragraph.scrollHeight > paragraph.clientHeight,
        '截断摘要可悬停阅读全文',
        paragraph.clientHeight,
      );
      const card = record.getBoundingClientRect();
      const available = get('.zb-reading').clientHeight;
      verify(metric, 'content', card.height <= available, '首卡完整可见', {
        height: card.height,
        available,
      });
    }
    return metric;
  }
  async function step(name, expected, index) {
    press(name);
    await frames();
    assertFocus(expected, currentID() === ids[index], `预期条目 ${ids[index]}`);
  }
  async function browse(view) {
    const anchor = node(view);
    anchor.focus({ preventScroll: true });
    // Exercise native keyboard modality before measuring its actual focus indicator.
    if (view === 'gallery') {
      press('ArrowRight');
      press('ArrowLeft');
    } else {
      press('ArrowDown');
      press('ArrowUp');
    }
    await frames();
    assertFocus(`${view} · 方向键往返`, currentID() === first);
    if (view === 'gallery')
      await until(() => q('.zb-reading-cover[data-ready] img', anchor), 'gallery thumbnail');
    const metric = await capture(
      view,
      {
        table: '表格 · 长标题与阅读状态',
        digest: '摘要流 · 28 位作者和 15 个标签',
        board: '看板 · 卡片收口',
        gallery: '画廊 · PDF 与网页快照',
      }[view],
    );
    press('i');
    await frames();
    assertFocus(`${view} · I 收起检查器`, !inspect() && currentID() === first);
    press(' ');
    await frames();
    assertFocus(`${view} · Space 恢复检查器`, inspect() && currentID() === first);
    if (!inspect()) throw new Error(`${view}: inspector did not reopen`);
    const field = await openPalette();
    assertFocus(`${view} · Ctrl+K`, doc.activeElement === field);
    press('Escape');
    await frames();
    assertFocus(`${view} · 关闭命令面板`, currentID() === first && !q('.zb-command-input'));
    if (view === 'table') {
      const filters = get('button[title="Filters"][aria-haspopup="dialog"]');
      filters.focus();
      press('Enter');
      await until(() => q('.zb-popover:not([hidden])'), 'filters popover');
      press('Escape');
      await frames();
      assertFocus('筛选弹窗 Esc', doc.activeElement === filters && !q('.zb-popover:not([hidden])'));
      press('f', true);
      assertFocus('Ctrl+F', doc.activeElement === search);
      input(search, 'no-such-portal-756');
      await until(() => !row(first), 'search empty');
      sampleState(metric, 'empty-search');
      verify(
        metric,
        'content',
        /search/i.test(q('.zb-empty')?.innerText),
        '无搜索结果',
        q('.zb-empty')?.innerText,
      );
      if (special) await shot(`${key}-empty`, '无搜索结果', group);
      press('Escape');
      await until(() => row(first), 'Esc restores collection');
      assertFocus(
        '清空搜索 Esc',
        !search.value && (doc.activeElement === search || currentID() === first),
      );
      if (!get('.zb-search-toggle').hidden && doc.activeElement === search) {
        press('Escape');
        assertFocus(
          '收起窄屏搜索',
          doc.activeElement === get('.zb-search-toggle') || currentID() === first,
        );
      }
      node(view).focus({ preventScroll: true });
    }
    const forward = 'ArrowDown';
    const back = 'ArrowUp';
    const stride =
      view === 'gallery' ? all('.zb-reading-card', node(view).parentElement).length : 1;
    const distance = view === 'board' ? 12 : Math.floor(16 / stride);
    const destination = ids[distance * stride];
    for (let i = 0; i < distance; i++) press(forward);
    await frames();
    assertFocus(
      `${view} · 快速前进 ${distance} 次`,
      currentID() === destination,
      `预期 ${destination}`,
    );
    unobscured(metric, `${view} 连按前进`, node(view, destination));
    if (view === 'table' && special) await shot(`${key}-focus`, '快速向下 · 聚焦行与表头', group);
    if (view === 'table') {
      for (let i = distance; i < ids.length - 1; i++) press(forward);
      await frames();
      assertFocus('表格 · 连按至末行', currentID() === ids.at(-1));
      unobscured(metric, '表格末行与滚动条', node(view, ids.at(-1)));
      for (let i = distance; i < ids.length - 1; i++) press(back);
    }
    for (let i = 0; i < distance; i++) press(back);
    await frames();
    assertFocus(`${view} · 快速返回首项`, currentID() === first);
    unobscured(metric, `${view} 连按返回`, node(view));
    await step('j', `${view} · j 下一条`, stride);
    await step('k', `${view} · k 上一条`, 0);
  }
  async function queueAt(id) {
    await until(
      () => inQueue() && ready() && Number(currentCard()?.dataset.itemId) === id,
      `queue at ${id}`,
    );
    await frames();
  }
  async function triage(origin) {
    // Queues inherit the visual lane order, including the unassigned lane.
    const order =
      origin === 'board'
        ? all('.zb-board-card[data-item-id]').map((card) => Number(card.dataset.itemId))
        : ids;
    await command('triage');
    await queueAt(order[0]);
    assertFocus(
      `${origin} → 分诊首条`,
      triageFocus() && control('previous').disabled && position() === `1/${ids.length}`,
    );
    let metric;
    const squeeze = size === 'narrow' && origin === 'table';
    const grip = get('.zb-right-grip');
    async function adjustInspector(key) {
      // Triage closes the library tree. Reclaim the same pressure width with
      // the native keyboard resize handle, then restore the exact original size.
      grip.focus({ preventScroll: true });
      for (let n = 0; n < 24; n++) press(key);
      await frames();
    }
    if (origin === 'table') {
      // Independent geometry capture, after recording the actual mode-entry focus.
      if (squeeze) await adjustInspector('ArrowLeft');
      currentCard().focus({ preventScroll: true });
      metric = await capture('triage', '分诊 · 首条与检查器');
      states.triageNet = panel.clientWidth;
      if (squeeze)
        check(
          states.triageNet >= 720 && states.triageNet <= 820,
          `${key} · 分诊净宽`,
          states.triageNet,
        );
      for (const [key, name] of [
        ['m', '集合'],
        ['t', '标签'],
      ]) {
        press(key);
        const picker = await until(() => q('.zb-triage-picker input'), `${key} picker`);
        assertFocus(`打开${name}面板`, doc.activeElement === picker);
        press('Escape');
        await frames();
        assertFocus(`关闭${name}面板`, triageFocus() && !q('.zb-triage-picker'));
      }
    }
    const landmarks = () => [
      get('.zb-triage-bar').getBoundingClientRect().top,
      get('.zb-triage-actions').getBoundingClientRect().top,
      currentCard()?.getBoundingClientRect().top,
      currentCard()?.getBoundingClientRect().bottom,
    ];
    const before = landmarks();
    for (const [action, index] of [
      ['k', 1],
      ['s', 2],
      ['z', 1],
      ['x', 2],
      ['z', 1],
    ]) {
      press(action);
      await queueAt(order[index]);
      assertFocus(`${origin} · ${action.toUpperCase()} → ${index + 1}`, triageFocus());
      if (metric) {
        unobscured(metric, `分诊 ${action.toUpperCase()}`, currentCard());
        const after = landmarks();
        verify(
          metric,
          'stability',
          after.every((v, i) => Math.abs(before[i] - v) < 1.1),
          action,
          { before, after },
        );
        if (action === 'x' || action === 'z') {
          const text = q('.zb-triage-feedback')?.innerText || '';
          verify(
            metric,
            'feedback',
            action === 'x' ? /trash.*Z/i.test(text) : /undone|restored/i.test(text),
            action,
            text,
          );
          if (special && action === 'x') await shot(`${key}-trash`, '回收站 · 操作反馈', group);
        }
      }
      if (action === 'x' && !(await inTrash(order[1])))
        throw new Error('X did not trash the second item');
    }
    if (await inTrash(order[1])) throw new Error('Z did not restore the second item');
    if (metric) {
      press('k');
      press('s');
      press('z');
      await queueAt(ids[2]);
      assertFocus(
        '分诊 · 连按 K/S/Z 后仍停在第 3 篇',
        triageFocus() && position() === `3/${ids.length}`,
      );
      press('m');
      const picker = await until(() => q('.zb-triage-picker input'), 'move to destination');
      input(picker, 'Field reports');
      press('Enter');
      await queueAt(ids[3]);
      assertFocus('移入集合确认后', triageFocus());
      const text = q('.zb-triage-feedback')?.innerText || '';
      verify(metric, 'feedback', /moved.*Z/i.test(text), 'move', text);
      press('z');
      await queueAt(ids[2]);
      assertFocus('撤销移入集合', triageFocus());
      for (let i = 2; i < ids.length - 1; i++) press('k');
      await queueAt(ids.at(-1));
      assertFocus(
        '末条不可继续向右',
        triageFocus() && control('next').disabled && position() === `${ids.length}/${ids.length}`,
      );
      press('k');
      await until(complete, 'triage completed');
      await frames();
      const done = get('.zb-triage-complete');
      assertFocus('完成队列后焦点', done.contains(doc.activeElement));
      sampleState(metric, 'queue-complete');
      verify(
        metric,
        'completion',
        done.innerText.includes(String(ids.length)) && !!q('button:not([hidden])', done),
        'complete',
        done.innerText,
      );
      if (special) await shot(`${key}-complete`, '分诊完成 · 数据与返回入口', group);
      press('z');
      await queueAt(ids.at(-1));
      assertFocus('完成后 Z 恢复末条', triageFocus());
      if (squeeze) await adjustInspector('ArrowRight');
    }
    control('reset').click();
    await until(
      () => !inQueue() && surface.dataset.layout === origin && node(origin),
      'return to source layout',
    );
    await frames();
    assertFocus(`重置返回 ${origin}`, doc.activeElement === trigger || currentID() === first);
    if (metric) {
      const text = q('.zb-triage-feedback')?.innerText || '';
      verify(metric, 'feedback', /reset|cleared/i.test(text), 'reset', text);
    }
  }
  Services.prefs.setIntPref('browser.theme.toolbar-theme', scheme === 'light' ? 1 : 0);
  configure({ appearance });
  await until(
    () =>
      surface.dataset.appearance === appearance &&
      win.matchMedia(`(prefers-color-scheme: ${scheme})`).matches,
    'apply appearance',
  );
  await frames();
  states.net = panel.clientWidth;
  const sides = ['left', 'right'].map((side) => get(`.zb-shell-${side}`).dataset.open);
  check(
    Math.abs(win.outerWidth - width) < 5 &&
      Math.abs(win.outerHeight - height) < 5 &&
      sides.every((v) => v === 'true') &&
      (size !== 'narrow' || (states.net >= 720 && states.net <= 820)),
    `${key} · 原生窗口与双侧栏`,
    { width: win.outerWidth, height: win.outerHeight, net: states.net, sides },
  );
  for (const view of ['table', 'board', 'digest', 'gallery']) {
    if (surface.dataset.layout !== view) await layout(view);
    await browse(view);
    await triage(view);
    // Reset returns to the trigger; position the next independent layout shortcut on an item.
    node(view).focus({ preventScroll: true });
  }
  await layout('table');
  if (special) {
    await navigate(empty, () => !row(first));
    const table = metrics.find(({ view }) => view === 'table');
    sampleState(table, 'empty-collection');
    verify(
      table,
      'content',
      /collection/i.test(q('.zb-empty')?.innerText),
      '空集合',
      q('.zb-empty')?.innerText,
    );
    await shot(`${key}-collection`, '空集合', group);
    await navigate(scope, () => row(first));
  }
  node('table').focus({ preventScroll: true });
  press('f', true);
  input(search, 'Isotope-envelope');
  await until(() => row(ids[1]) && !row(first), 'only one matching item');
  trigger.click();
  await queueAt(ids[1]);
  assertFocus(
    '单条队列 · 两个边界同时禁用',
    triageFocus() &&
      position() === '1/1' &&
      control('previous').disabled &&
      control('next').disabled,
  );
  press('k');
  await until(complete, 'single completion');
  assertFocus('单条完成后', get('.zb-triage-complete').contains(doc.activeElement));
  const back = q('[data-triage="back"]');
  if (back && doc.activeElement === back) {
    press('Enter');
    await until(() => !inQueue() && row(ids[1]), 'completed return');
    assertFocus('完成后 Enter 返回原视图', doc.activeElement === trigger || currentID() === ids[1]);
    trigger.click();
    await until(() => inQueue() && complete() && ready(), 'reopen completed queue');
    assertFocus('重开已完成队列', doc.activeElement === back);
  } else assertFocus('完成后 Enter 返回原视图', false, '缺少可聚焦的返回入口');
  control('reset').click();
  await until(() => row(ids[1]) && !inQueue(), 'single reset');
  press('f', true);
  press('Escape');
  await until(() => row(first), 'back to full stress library');
  check(metrics.length === 5 && focus.length >= 15, `${key} · 四视图和分诊均完成实测`, {
    samples: metrics.length,
    transitions: focus.length,
  });
}

async function releasePolish() {
  const addon = await AddonManager.getAddonByID(plan.productID);
  const plugin = Cu.getGlobalForObject(Zotero.ZoteroBases.api.open);
  await addon.disable();
  await until(() => !addon.isActive && !roots().length && !Zotero.ZoteroBases, 'disable Bases');
  const listeners = externalListeners(plugin);
  await addon.uninstall();
  await until(async () => !(await AddonManager.getAddonByID(plan.productID)), 'uninstall Bases');
  return listeners;
}

globalThis.polishAudit = async function () {
  const fixture = await stressLibrary();
  result.polish = [];
  for (const [size, width, height] of [
    ['narrow', 1280, 800],
    ['wide', 1440, 900],
  ]) {
    await resize(width, height);
    for (const theme of ['classic', 'terminal', 'modern'])
      for (const scheme of ['light', 'dark']) {
        await exercisePolish(fixture, size, width, height, theme, scheme);
      }
  }
  const extra = await Promise.all(fixture.ids.map((id) => dbValue(id, 'extra')));
  check(
    extra.every((value, i) => value === fixture.stored[i]),
    '压力库 24 篇 Extra 原样保留',
  );
  const selectors = [
    '[data-zotero-bases]',
    '.zb-workspace',
    '.zb-inspector',
    '.zb-triage-actions',
    '.zb-triage-bar',
    '.zb-table-wrap',
    'tr[data-item-id]',
  ];
  const weak = selectors.map((selector) => [selector, new WeakRef(Cu.waiveXrays(get(selector)))]);
  await globalThis.checkWorkspaceRelease(weak);
};

globalThis.checkWorkspaceRelease = async function (weak) {
  await frames();
  const listeners = await releasePolish();
  await Zotero.Schema.schemaUpdatePromise;
  await new Promise((resolve) => owner.requestIdleCallback(resolve, { timeout: 1000 }));
  // Ordinary GC leaves optimized code holding the driver's per-frame DOM
  // samplers. Use the same heap-minimize cycle as Gecko's about:memory.
  const memory = Cc['@mozilla.org/memory-reporter-manager;1'].getService(
    Ci.nsIMemoryReporterManager,
  );
  await new Promise((resolve) => memory.minimizeMemoryUsage(resolve));
  for (let i = 0; i < 3; i++) {
    await wait(50);
    Cu.forceGC();
    Cu.forceCC();
  }
  // A final CC can schedule releases into the next turn of Gecko's main loop.
  await wait(50);
  const remaining = {
    dom: all(
      '[data-zotero-bases],.zb-workspace,.zb-popover,.zb-page-cache-frame,.zb-triage-feedback',
    ).length,
    refs: weak.filter(([, ref]) => ref.deref()).map(([selector]) => selector),
    listeners,
    observers: Zotero.Notifier.getLeakedObserverIDs().filter((id) => id.startsWith('zotero-bases')),
    errors: result.errors.length,
    hostErrors: result.hostErrors.length,
  };
  result.residuals = { tracked: weak.length, ...remaining };
  check(
    Object.values(remaining).every((value) => (Array.isArray(value) ? !value.length : value === 0)),
    '卸载 · 弱引用、监听、界面、Notifier 和控制台清零',
    remaining,
  );
};
