/* global Zotero, Services, IOUtils, Cc, Ci, Cu, plan, owner, doc, win, result, q, all, get, until, wait, frames, shot, check, row, select, clickAction, action, key, input, change, context, drag, count, current, line, scopeID, settings, configure, resize, seed, collection, article, members, closeEditor, findEditor, roots, info, dbValue, externalListeners */
// Concatenated only into the offline acceptance add-on, never the product XPI.
globalThis.phase2 = async function () {
  const surface = get('.zb-workspace');
  const card = (id) => q(`.zb-reading-card[data-item-id="${id}"]`);
  const cards = () => all('.zb-reading-card');
  const mounted = () => cards().map((node) => Number(node.dataset.itemId));
  const quick = (name) => get(`[data-quick="${name}"]`).click();
  const tool = (label) => get(`button[aria-haspopup="dialog"][title="${label}"]`).click();
  const choose = (label, value) => change(get(`select[aria-label="${label}"]`), value);
  const dismiss = () => key(doc.activeElement, 'Escape');
  const layout = async (name) => {
    if (surface.dataset.layout !== name) {
      tool('View actions');
      get(`[data-layout-choice="${name}"]`).click();
    }
    await until(
      () =>
        surface.dataset.layout === name &&
        (name === 'table' ? q('tr[data-item-id]') : cards().length),
      `layout ${name}`,
    );
    await frames();
  };
  function palette(meta = false) {
    surface.focus({ preventScroll: true });
    key(surface, 'k', meta ? { metaKey: true } : { ctrlKey: true });
    return get('.zb-command-input');
  }
  async function command(text, id, argument) {
    const field = palette();
    input(field, text);
    const choice = get('.zb-command-choice[aria-selected="true"]');
    if (choice.dataset.command !== id)
      throw new Error(`First match for ${text}: ${choice.textContent}`);
    key(field, 'Enter');
    if (argument) {
      input(field, argument);
      key(field, 'Enter');
    }
    await frames();
  }
  const clip = () => Zotero.Utilities.Internal.getClipboard('text/plain');
  const dir = `${Zotero.Profile.dir}/zotero-bases/page-cache-v1`;
  const cacheFiles = async () =>
    (await IOUtils.getChildren(dir)).filter((path) => path.endsWith('.thumb'));
  const thumb = (id) => card(id)?.querySelector('.zb-reading-cover[data-ready] img');
  function page(image) {
    const canvas = doc.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const pixel = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data).slice(0, 3);
    const masthead = pixel(14, 17);
    const margin = pixel(14, 112);
    const dimensions = [canvas.width, canvas.height];
    canvas.width = canvas.height = 0;
    return { source: image.dataset.source, dimensions, masthead, margin };
  }
  if (plan.restart) {
    const cold = await IOUtils.readJSON('/run/cold.json');
    await until(() => row(cold.id) && count('user') > 1000, 'reloaded library', 15000);
    await layout('gallery');
    await until(() => cold.ids.every((id) => thumb(id)), 'restored thumbnails');
    const image = thumb(cold.id);
    const evidence = page(image);
    const hits = cold.ids.filter((id) => thumb(id).dataset.source === 'disk').length;
    check(
      hits === cold.ids.length &&
        evidence.source === 'disk' &&
        image.src === cold.src &&
        !q('.zb-page-cache-frame'),
      '重启同一 Profile：逐字节命中首页磁盘缓存，无渲染器',
      { ...evidence, hits, files: (await cacheFiles()).length },
    );
    await shot('restart', '第二次启动 · 磁盘缓存直接恢复', '大库与缓存');
    return;
  }

  const { first, second, papers, pdf, methods } = await seed();
  const study = await collection('文献综述');
  const studyID = scopeID(study);
  const old = article('Wetland monitoring before restoration', 2, [study.id]);
  old.setField('dateAdded', Zotero.Date.dateToSQL(new Date(Date.now() - 50 * 86400000), true));
  await old.saveTx({ skipSelect: true });
  const withPdf = [first, second, papers[3], papers[4], papers[7]];
  const files = [pdf];
  for (let i = 1; i < withPdf.length; i++)
    files.push(
      await Zotero.Attachments.importFromFile({
        file: `/run/paper-${i}.pdf`,
        parentItemID: withPdf[i].id,
        saveOptions: { skipSelect: true },
      }),
    );
  for (const [i, label] of ['Fieldwork', 'Review', 'Methods', 'Reading'].entries())
    await Zotero.Tags.setColor(
      first.libraryID,
      label,
      ['#178477', '#426ab8', '#b8741f', '#9a5299'][i],
    );
  const viewsKey = 'extensions.zotero-bases.views.v1';
  const saved = () => JSON.parse(Zotero.Prefs.get(viewsKey, true));
  const matrix = {
    ...plan.table,
    id: 'matrix',
    name: 'Survey matrix',
    scope: studyID,
    columns: ['title', 'year', 'notesCount'],
    sorts: [
      { column: 'year', direction: 'asc' },
      { column: 'title', direction: 'desc' },
    ],
  };
  Zotero.Prefs.set(
    viewsKey,
    JSON.stringify({ views: [plan.table, matrix], active: plan.table.id }),
    true,
  );
  await until(
    () => count(studyID) === 1 && row(first.id) && row(second.id),
    'article and collection notifications',
  );
  configure({ appearance: 'modern' });
  const initial = Zotero.Prefs.get(viewsKey, true);
  quick('pdf');
  await until(() => all('tr[data-item-id]').length === 5, 'five PDFs');
  quick('notes');
  check(!!row(first.id) && all('tr[data-item-id]').length === 1, '有 PDF 与有笔记取交集', first.id);
  quick('toggle');
  check(
    get('.zb-quick-chips').hidden && !get('[data-quick="clear"]').hidden,
    '折叠胶囊保留清空入口',
  );
  quick('clear');
  quick('toggle');
  quick('unfiled');
  check(
    row(first.id) && row(second.id) && !row(papers[2].id),
    '未归类胶囊按真实集合成员筛选',
    get('.zb-table-status').textContent,
  );
  quick('week');
  check(row(first.id) && !row(second.id), '近 7 天排除 12 天前的条目', second.dateAdded);
  quick('month');
  check(
    row(second.id) &&
      get('[data-quick="week"]').getAttribute('aria-pressed') === 'false' &&
      Zotero.Prefs.get(viewsKey, true) === initial,
    '近 30 天替换 7 天；临时筛选不改视图',
    get('.zb-table-status').textContent,
  );
  quick('clear');
  quick('pin');
  const pin = get('.zb-pin-search');
  input(pin, 'Fieldwork');
  key(pin, 'Enter');
  await until(
    () => q('.zb-quick-pin') && saved().views[0].quickFilters?.length === 1,
    'saved tag pin',
  );
  get('.zb-quick-pin button').click();
  check(
    row(first.id) && !row(second.id) && saved().views[0].filters.length === 0,
    '固定原生标签后临时开关，不写入筛选条件',
    saved().views[0].quickFilters,
  );
  await shot('quick', '固定标签与临时胶囊 · 当前匹配项', '筛选与命令');
  quick('clear');
  const schemaKey = 'extensions.zotero-bases.schema.v1';
  old.setField('extra', 'Stage: Archive');
  await old.saveTx({ skipSelect: true });
  Zotero.Prefs.set(
    schemaKey,
    JSON.stringify([{ key: 'Stage', type: 'single-select', options: ['Archive', 'Current'] }]),
    true,
  );
  await frames();
  quick('pin');
  input(get('.zb-pin-search'), 'Stage: Archive');
  quick('choice');
  await until(() => all('.zb-quick-pin').length === 2, 'single-select pin');
  get('.zb-quick-pin:last-child button').click();
  await until(() => row(old.id), 'single-select filter result');
  check(
    all('tr[data-item-id]').length === 1 && saved().views[0].filters.length === 0,
    '可选单选属性也能固定为胶囊且不覆盖筛选',
    saved().views[0].quickFilters,
  );
  get('.zb-quick-pin:last-child [data-quick="unpin"]').click();
  Zotero.Prefs.set(schemaKey, '[]', true);
  await until(
    () =>
      get('.zb-table-status').textContent === `${count('user')} items` &&
      all('.zb-quick-pin').length === 1,
    'native-only library restored',
  );
  const firstID = first.id,
    secondID = second.id;
  // Removing the pin preserves the last filtered row as the scroll anchor.
  // Bring the abstract fixture into the virtual window before selecting it.
  get('.zb-table-wrap').scrollTop = 0;
  await until(() => row(firstID), 'mount the abstract fixture at the start of the table');
  select(firstID);
  await layout('digest');
  check(doc.activeElement === card(firstID), '表格切到摘要流保留当前论文焦点', firstID);
  const reading = () => get('.zb-reading');
  const abstract = () => get('.zb-reading-abstract', card(firstID));
  const toggleSummary = () => get('[data-reading-action="abstract"]', card(firstID)).click();
  const preview = abstract().clientHeight;
  const lines = preview / parseFloat(win.getComputedStyle(abstract()).lineHeight);
  check(
    lines >= 1.9 &&
      lines <= 3.1 &&
      card(firstID).textContent.includes('Rivera') &&
      card(firstID).textContent.includes('Fieldwork') &&
      card(firstID).textContent.includes('Ecology Letters') &&
      q('[data-reading-action="open"]', card(firstID)) &&
      q('[data-reading-action="collection"]', card(firstID)) &&
      q('[data-reading-action="more"]', card(firstID)),
    '摘要流：作者、来源、彩色标签、三行预览和动作',
    { lines, preview },
  );
  toggleSummary();
  await frames();
  check(
    abstract().clientHeight > preview && abstract().textContent === first.getField('abstractNote'),
    '单卡展开完整摘要',
    { preview, expanded: abstract().clientHeight },
  );
  await shot('abstract', '单卡展开 · 阅读完整摘要', '学术视图');
  clickAction('abstracts');
  check(
    !q('.zb-reading-abstract') && cards().length >= 2,
    '全局隐藏摘要，不隐藏标题',
    cards().length,
  );
  clickAction('abstracts');
  toggleSummary();
  await frames();
  check(abstract().clientHeight === preview, '显示摘要后可再次收起', abstract().clientHeight);
  card(firstID).focus();
  key(card(firstID), ' ');
  await until(() => info('title')?.value === first.getField('title'), 'open reading inspector');
  key(card(firstID), 'ArrowDown');
  await until(
    () => doc.activeElement === card(secondID) && info('title')?.value === second.getField('title'),
    'down changes inspector',
  );
  key(card(secondID), 'ArrowUp');
  await until(
    () => doc.activeElement === card(firstID) && info('title')?.value === first.getField('title'),
    'up changes inspector',
  );
  check(settings().shell.rightOpen, '上下键按阅读顺序联动检查器', [firstID, secondID, firstID]);
  await shot('digest', '摘要初筛流 · 方向键联动检查器', '学术视图');
  key(card(firstID), ' ');
  await frames();
  check(!settings().shell.rightOpen, 'Space 关闭右侧检查器');
  const extra = await dbValue(firstID, 'extra');
  for (let stars = 1; stars <= 5; stars++) {
    const tag = '★'.repeat(stars);
    key(card(firstID), String(stars));
    await until(
      () =>
        first.hasTag(tag) &&
        q(`[data-reading-action="rate-${stars}"][aria-pressed="true"]`, card(firstID)),
      `native rating ${stars}`,
    );
    if (first.getTags().filter(({ tag }) => /^★+$/.test(tag)).length !== 1)
      throw new Error('Star tags accumulated');
  }
  quick('high');
  check(
    cards().length === 1 &&
      card(firstID) &&
      (await dbValue(firstID, 'extra')) === extra &&
      first.hasTag('Fieldwork'),
    '1–5 星替换原生标签；高分胶囊不改 Extra',
    first.getTags(),
  );
  quick('clear');
  const bases = owner.Zotero_Tabs.selectedID;
  key(card(firstID), 'o');
  const reader = await until(
    () => Zotero.Reader.getByTabID(owner.Zotero_Tabs.selectedID),
    'O opens PDF',
  );
  await reader._initPromise;
  const number = await until(() => reader.getCurrentPage(), 'PDF ready');
  check(reader.itemID === pdf.id && number === '1', 'O 打开所选论文的 Zotero PDF 阅读器', {
    id: reader.itemID,
    page: number,
  });
  const tab = owner.Zotero_Tabs.selectedID;
  owner.Zotero_Tabs.select(bases);
  owner.Zotero_Tabs.close(tab);
  await until(() => card(firstID)?.clientWidth > 0, 'return to digest');
  const selectCard = (id) => get(`[data-select-item="${id}"]`, card(id)).click();
  selectCard(firstID);
  selectCard(secondID);
  context(card(firstID));
  check(
    q('.zb-floating') && q('.zb-item-menu') && !q('[data-action^="neo"]'),
    '未安装 Neo：摘要多选条和右键菜单均无入口',
  );
  dismiss();
  const transfer = new win.DataTransfer();
  const beforeDrag = count(scopeID(methods));
  drag(card(firstID), 'dragstart', transfer);
  drag(line(scopeID(methods)), 'dragover', transfer);
  drag(line(scopeID(methods)), 'drop', transfer);
  await until(
    () =>
      count(scopeID(methods)) === beforeDrag + 2 &&
      first.inCollection(methods.id) &&
      second.inCollection(methods.id),
    'digest drag to collection',
  );
  const linked = await members(methods.id);
  check(
    linked.includes(firstID) && linked.includes(secondID),
    '摘要流批量拖入左侧集合并读回数据库',
    { target: methods.id, ids: [firstID, secondID] },
  );
  function ensurePair() {
    for (const id of [firstID, secondID])
      if (!get('.zb-reading-select', card(id)).checked) selectCard(id);
  }
  ensurePair();
  const field = palette(true);
  check(
    doc.activeElement === field &&
      q('[data-command="pdf"]') &&
      q('[data-command="move"]') &&
      q('[data-command="cite"]') &&
      q('[data-command="tag"]') &&
      q('[data-command="export"]'),
    'Cmd+K 命令面板识别所选条目的动作',
  );
  await shot('commands', '命令面板 · 当前选区、视图和集合', '筛选与命令');
  input(field, 'gllry');
  key(field, 'Enter');
  await frames();
  await until(
    () => surface.dataset.layout === 'gallery' && withPdf.every((item) => thumb(item.id)),
    'live PDF.js images',
    22000,
  );
  check(
    get('.zb-reading-select', card(firstID)).checked &&
      get('.zb-reading-select', card(secondID)).checked,
    '英文模糊搜索切画廊保留多选与范围',
    get('.zb-floating strong').textContent,
  );
  const image = thumb(firstID);
  const evidence = page(image);
  const disk = await cacheFiles();
  const file = disk.find((path) => path.includes(`-${pdf.key}-`));
  check(
    evidence.source === 'render' &&
      evidence.dimensions[1] === 576 &&
      evidence.masthead[0] < 40 &&
      evidence.masthead[2] > 75 &&
      evidence.margin.every((value) => value > 240) &&
      file &&
      disk.length === 5,
    '真实双页 PDF：首页色带与白边像素、高清解码及 Profile 缓存',
    { ...evidence, files: disk.length, bytes: file && (await IOUtils.stat(file)).size },
  );
  await IOUtils.writeUTF8(
    '/run/cold.json',
    JSON.stringify({ id: firstID, ids: withPdf.map((item) => item.id), src: image.src }),
  );
  const fallback = card(papers[2].id);
  check(
    !q('img', fallback) &&
      get('.zb-reading-cover-title', fallback).textContent === papers[2].getField('title') &&
      get('.zb-reading-cover-kicker', fallback).textContent.includes('2023') &&
      get('.zb-reading-cover-venue', fallback).textContent.includes('Landscape'),
    '无 PDF：标题、年份和期刊排版封面',
    get('.zb-reading-cover-design', fallback).textContent,
  );
  const calls = [];
  Zotero.ZoteroNeo = {
    api: {
      indexFigures(keys) {
        calls.push(['index', ...keys]);
      },
      compareFigures(keys) {
        calls.push(['compare', ...keys]);
      },
    },
  };
  try {
    selectCard(secondID);
    selectCard(secondID);
    clickAction('neo-index', get('.zb-floating'));
    await until(() => calls.length === 1, 'Neo bulk call');
    context(card(firstID));
    await shot('neo', '可选 Neo 协议 · 多选浮动条与右键菜单', '筛选与命令');
    clickAction('neoCompare', get('.zb-item-menu'));
    await until(() => calls.length === 2, 'Neo menu call');
    const expected = [pdf.key, files[1].key].sort().join(',');
    check(
      calls[0][0] === 'index' &&
        calls[1][0] === 'compare' &&
        calls.every((call) => call.slice(1).sort().join(',') === expected),
      'Neo 模拟协议：批量索引和对比只传所选 PDF 的 key',
      { calls, expected },
    );
    Zotero.ZoteroNeo = {};
    context(card(secondID));
    clickAction('neoIndex', get('.zb-item-menu'));
    await until(
      () => get('.zb-status').textContent.includes('version of Neo'),
      'Neo version warning',
    );
    check(!result.errors.length, 'Neo 版本缺少接口时提示用户', get('.zb-status').textContent);
  } finally {
    delete Zotero.ZoteroNeo;
  }
  selectCard(secondID);
  ensurePair();
  context(card(secondID));
  check(!q('[data-action^="neo"]'), '卸载 Neo 后两处入口消失');
  dismiss();
  await command('copy citation', 'cite');
  const citation = await until(
    () => clip()?.includes('Rivera') && clip().includes('Chen') && clip(),
    'citation from palette',
  );
  check(!citation.includes('Shah'), 'Ctrl+K 复制选中两条的真实 Quick Copy 引用', citation);
  await command('add tag', 'tag', 'Synthesis');
  await until(() => first.hasTag('Synthesis') && second.hasTag('Synthesis'), 'tag both items');
  ensurePair();
  await command('move to collection', 'move', 'wenxianzongshu');
  await until(
    () => count(studyID) === 3 && first.inCollection(study.id) && second.inCollection(study.id),
    'move both via pinyin',
  );
  check(
    !papers[2].hasTag('Synthesis') && count(studyID) === 3,
    '命令面板批量打标签、全拼匹配目标集合',
    await members(study.id),
  );
  for (const id of [firstID, secondID])
    if (get('.zb-reading-select', card(id)).checked) selectCard(id);
  const sizes = [];
  for (const size of ['S', 'M', 'L']) {
    get(`[data-size="${size}"]`).click();
    await frames();
    const node = card(firstID);
    sizes.push([
      size,
      node.clientWidth,
      node.clientHeight,
      cards().filter(
        (el) =>
          el.offsetTop === node.offsetTop &&
          el.getBoundingClientRect().top === node.getBoundingClientRect().top,
      ).length,
    ]);
    await shot(`gallery-${size}`, `PDF 首页画廊 · ${size} 档`, '学术视图');
  }
  check(
    sizes.every(
      (entry, i) =>
        entry[3] > 1 &&
        (!i ||
          (entry[1] > sizes[i - 1][1] && entry[2] > sizes[i - 1][2] && entry[3] < sizes[i - 1][3])),
    ),
    'S/M/L 同宽实测：卡片宽、高和列数',
    sizes,
  );
  get('[data-size="M"]').click();
  await layout('digest');
  await layout('gallery');
  await until(() => thumb(firstID), 'memory cache');
  check(
    thumb(firstID).dataset.source === 'memory' && thumb(firstID).src === image.src,
    '再次打开画廊命中内存 LRU',
    thumb(firstID).dataset.source,
  );
  const jump = palette();
  input(jump, 'wxzs');
  await shot('pinyin', '拼音首字母检索中文集合', '筛选与命令');
  key(jump, 'Enter');
  await until(() => current(studyID) && cards().length === 3, 'pinyin navigation');
  check(mounted().includes(old.id), 'Ctrl+K 首字母跳转中文集合', mounted());
  await command('survey matrix', 'matrix');
  await until(() => row(old.id) && row(firstID) && row(secondID), 'switch to saved view');
  check(
    saved().active === 'matrix' && current(studyID),
    'Ctrl+K 切换到已保存的综述视图',
    saved().active,
  );
  const ids = () => all('tr[data-item-id]').map((node) => Number(node.dataset.itemId));
  tool('Filters');
  const filter = (i, type, value) => choose(`Filter ${type} · ${i}`, value);
  get('[data-add-condition="-1"]').click();
  filter('1', 'field', 'added');
  filter('1', 'condition', 'withinDays');
  check(ids().length === 1 && row(firstID), '筛选器最近 7 天', ids());
  filter('1', 'value', '30');
  check(ids().length === 2 && !row(old.id), '最近 30 天排除旧论文', ids());
  filter('1', 'value', '90');
  check(ids().length === 3 && row(old.id), '最近 90 天包含 50 天前的论文', ids());
  all('.zb-popover button')
    .find((node) => node.textContent === 'Add group')
    .click();
  filter('1.1', 'field', 'pdf');
  filter('1.1', 'condition', 'equals');
  get('[data-add-condition="0"]').click();
  filter('1.2', 'field', 'notesCount');
  filter('1.2', 'condition', 'gte');
  input(get('input[aria-label="Filter value · 1.2"]'), '1');
  choose('Match conditions · 1', 'and');
  check(ids().length === 1 && row(firstID), '组内 AND：有 PDF 且至少一条笔记', ids());
  choose('Match conditions · 1', 'or');
  check(
    ids().join(',') === `${secondID},${firstID}`,
    '组内 OR 与根条件 AND，保留已保存的多级排序',
    ids(),
  );
  choose('Match conditions', 'or');
  check(ids().length === 3, '根 OR 合并日期与嵌套条件组', ids());
  choose('Match conditions', 'and');
  await shot('filters', '相对日期与 AND / OR 组合筛选', '筛选与命令');
  dismiss();
  tool('Grouping');
  choose('Group by', 'year');
  dismiss();
  choose('Statistics', 'mean:notesCount');
  const metrics = () => get('.zb-metrics').textContent;
  check(
    metrics().includes('PDF 100%') && metrics().includes('Avg 0.5'),
    '筛选后的 PDF 占比和平均值',
    metrics(),
  );
  choose('Statistics', 'sum:notesCount');
  const groupMetrics = all('.zb-group-metrics').map((node) => node.textContent);
  check(
    metrics().includes('Sum 1') &&
      groupMetrics.length === 2 &&
      groupMetrics[0].includes('Sum 0') &&
      groupMetrics[1].includes('Sum 1'),
    '分组与全局切换求和',
    { groups: groupMetrics, total: metrics() },
  );
  for (const name of ['digest', 'gallery']) {
    await layout(name);
    check(
      mounted().join(',') === `${secondID},${firstID}` &&
        all('.zb-reading-group-aggregate').length === 2 &&
        all('.zb-reading-group-count').every((n) => n.textContent === '1'),
      '继承分组、统计、排序与筛选 · ' + name,
      mounted(),
    );
  }
  await layout('table');
  await command('export', 'export');
  await shot('export', '导出当前视图 · 可见列与分组统计', '综述导出');
  const outputs = {};
  for (const format of ['markdown', 'latex', 'csv']) {
    if (!q('.zb-review-menu')) clickAction('export');
    const scope = get('[data-export="scope"]');
    if (scope.value !== 'all') change(scope, 'all');
    change(get('[data-export="format"]'), format);
    const reference = get('.zb-review-column[data-column="citationKey"] input');
    if (reference.checked !== (format === 'latex')) reference.click();
    const prev = clip();
    get(`[data-export="copy-${format}"]`).click();
    const text = await until(() => clip() && clip() !== prev && clip(), `clipboard ${format}`);
    if (
      text.indexOf('Adaptive') < 0 ||
      text.indexOf('Adaptive') >= text.indexOf('A field guide') ||
      text.includes('Wetland') ||
      text.includes('Ecology Letters')
    )
      throw new Error(`${format}: ${text}`);
    outputs[format] = text;
  }
  const { markdown, latex, csv } = outputs;
  check(
    markdown.includes('| Title | Year | Notes |') &&
      markdown.includes('\\|') &&
      markdown.includes('&amp;') &&
      markdown.match(/^## /gm)?.length === 2,
    'Markdown：可见列、两组顺序、管道符和 HTML 转义',
    markdown,
  );
  check(
    latex.includes('\\begin{tabular}') &&
      latex.includes('\\toprule') &&
      latex.includes('\\bottomrule') &&
      latex.includes('\\cite{rivera2025}') &&
      latex.includes(`\\cite{${second.key}}`) &&
      latex.includes('\\&'),
    'LaTeX：booktabs、真实引用键、无键回退 Zotero 原生条目键',
    latex,
  );
  check(
    csv.startsWith('\uFEFFGroup,Title,Year,Notes') &&
      csv.includes('""Parks"", ponds & streets"') &&
      csv.trim().split(/\r?\n/).length === 3,
    'CSV：剪贴板 BOM、列顺序、逗号及引号转义',
    { bom: csv.charCodeAt(0), csv },
  );
  if (!q('.zb-review-menu')) clickAction('export');
  get('[data-export="note"]').click();
  const review = await until(async () => {
    for (const id of await members(study.id)) {
      const item = await Zotero.Items.getAsync(id);
      if (item.isNote() && !item.parentID) return item;
    }
  }, 'saved standalone review note');
  const markup = review.getNote();
  const links = [...markup.matchAll(/href="zotero:\/\/select\/library\/items\/([A-Z0-9]+)"/g)].map(
    (m) => m[1],
  );
  check(
    links.join(',') === `${second.key},${first.key}` &&
      markup.includes('Survey matrix') &&
      markup.match(/<table/g)?.length === 2 &&
      !markup.includes(old.getField('title')),
    '独立综述笔记保存到当前集合，两组与原条目回链按序一致',
    { id: review.id, collection: study.id, links, markup },
  );
  const editor = await until(() => findEditor(review.id), 'native review window');
  await Zotero.Notes.getByTabID(editor.Zotero_Tabs.selectedID)._initPromise;
  editor.resizeTo(1120, 860);
  await wait(350);
  await shot('review-note', 'Zotero 独立综述笔记 · 可点击回到原文献', '综述导出', editor);
  await closeEditor(editor);
  owner.focus();
  check(
    !result.hostErrors.some((text) => text.includes('removeController')),
    '关闭原生综述编辑器无控制器异常',
  );
  await command('articles', 'articles');
  await until(() => current(studyID) && card(firstID), 'return to gallery');
  await command('my library', 'user');
  await until(() => current('user') && card(papers[2].id), 'return to full library');
  await command('terminal', 'terminal');
  check(surface.dataset.appearance === 'terminal', '命令面板切换主题');
  configure({ customCSS: '.zb-reading-title { letter-spacing: 1.25px; }' });
  await until(
    () => win.getComputedStyle(get('.zb-reading-title')).letterSpacing === '1.25px',
    'scoped custom CSS',
  );
  check(
    win.getComputedStyle(get('.zb-reading-venue, .zb-reading-cover-venue')).letterSpacing !==
      '1.25px',
    '自定义 CSS 作用于卡片而不外溢',
  );
  configure({ customCSS: '' });
  for (const appearance of ['classic', 'terminal', 'modern']) {
    const light = {};
    for (const scheme of ['light', 'dark']) {
      Services.prefs.setIntPref('browser.theme.toolbar-theme', scheme === 'dark' ? 0 : 1);
      configure({ appearance });
      await until(
        () =>
          surface.dataset.appearance === appearance &&
          win.matchMedia(`(prefers-color-scheme: ${scheme})`).matches,
        'theme ' + appearance + scheme,
      );
      for (const name of ['digest', 'gallery']) {
        await layout(name);
        if (name === 'gallery') await until(() => thumb(firstID), 'theme thumbnail');
        const style = win.getComputedStyle(card(firstID));
        const colors = [
          win.getComputedStyle(surface).backgroundColor,
          style.backgroundColor,
          win.getComputedStyle(get('.zb-reading-title', card(firstID))).color,
        ];
        if (scheme === 'light') light[name] = colors;
        check(
          card(firstID).clientWidth > 100 &&
            reading().scrollWidth <= reading().clientWidth + 1 &&
            (scheme === 'light' || (light[name][0] !== colors[0] && light[name][2] !== colors[2])),
          `${appearance} / ${scheme} · ${name}`,
          colors,
        );
        await shot(
          `${appearance}-${scheme}-${name}`,
          `${appearance} · ${scheme === 'light' ? '浅色' : '深色'} · ${name === 'digest' ? '摘要流' : '画廊'}`,
          '主题对照',
        );
      }
    }
  }
  Services.prefs.setIntPref('browser.theme.toolbar-theme', 1);
  await resize(940, 900);
  for (const name of ['digest', 'gallery']) {
    await layout(name);
    check(
      get('.zb-shell-left').dataset.open === 'false' &&
        reading().scrollWidth <= reading().clientWidth + 1 &&
        surface.scrollWidth <= surface.clientWidth + 1,
      '窄屏无横向溢出 · ' + name,
      { width: win.innerWidth, content: reading().clientWidth, scroll: reading().scrollWidth },
    );
    await shot(`narrow-${name}`, `窄屏 · ${name === 'digest' ? '摘要流' : '画廊'}`, '响应式布局');
  }
  await resize(1640, 1010);
  await layout('digest');
  const total = 1050;
  const workload = [];
  await Zotero.DB.executeTransaction(async () => {
    for (let i = 0; i < total; i++) {
      const item = article(
        `Transect ${String(i + 1).padStart(4, '0')} · Monitoring urban habitats`,
        i,
      );
      await item.save({ skipSelect: true });
      if (i % 15 === 0) workload.push(item.id);
    }
  });
  for (const id of workload)
    await Zotero.Attachments.linkFromFile({
      file: '/article.pdf',
      parentItemID: id,
      saveOptions: { skipSelect: true },
    });
  const search = get('.zb-search input');
  input(search, 'Monitoring urban habitats');
  await until(
    () => get('.zb-table-status').textContent.startsWith('Matched 1050 /') && card(workload[0]),
    '1050 matching items',
    20000,
  );
  const before = (await cacheFiles()).length;
  const memory = Cc['@mozilla.org/memory-reporter-manager;1'].getService(
    Ci.nsIMemoryReporterManager,
  );
  const mib = () => Math.round((memory.resident / 1048576) * 10) / 10;
  const sweep = async (name) => {
    const viewport = reading();
    const samples = [];
    const rss = [mib()];
    const elapsed = [];
    const columns =
      name === 'gallery'
        ? cards().filter(
            (el) => el.getBoundingClientRect().top === cards()[0].getBoundingClientRect().top,
          ).length
        : 1;
    const seen = new Set();
    const sources = new Set();
    for (let i = 0; i <= 40; i++) {
      const start = win.performance.now();
      viewport.scrollTop =
        ((viewport.scrollHeight - viewport.clientHeight) * (i <= 20 ? i : 40 - i)) / 20;
      await frames();
      elapsed.push(Math.round(win.performance.now() - start));
      if (name === 'gallery') {
        const requested = workload.filter((id) => card(id));
        await until(() => requested.every((id) => thumb(id)), 'gallery viewport thumbnails', 12000);
        for (const id of requested) {
          sources.add(thumb(id).dataset.source);
          seen.add(id);
        }
      }
      samples.push(cards().length);
      rss.push(mib());
      if (i === 20) {
        await until(
          () => cards().some((node) => node.textContent.includes('Transect 1050')),
          'last item in ' + name,
        );
        await shot(
          `large-${name}`,
          `1,050 条 · ${name === 'digest' ? '摘要流' : '画廊'}末端`,
          '大库与缓存',
        );
      }
    }
    const stats = {
      total,
      columns,
      min: Math.min(...samples),
      max: Math.max(...samples),
      rssStartMiB: rss[0],
      rssPeakMiB: Math.max(...rss),
      rssEndMiB: rss.at(-1),
      samples: rss.length,
      medianTwoFramesMs: elapsed.sort((a, b) => a - b)[20],
      renderedPDFs: seen.size,
      sources: [...sources],
    };
    check(
      samples.every((n) => n > 0 && n <= (name === 'digest' ? 30 : 100)) && card(workload[0]),
      '1,050 条往返滚动，挂载 DOM 受控 · ' + name,
      stats,
    );
    if (name === 'gallery')
      check(
        seen.size > 10 && sources.has('render') && Math.max(...rss) - rss[0] < 256,
        '实测画廊滚动主进程 RSS 与多附件渲染',
        stats,
      );
  };
  await sweep('digest');
  check((await cacheFiles()).length === before, '摘要流不提前渲染大库 PDF', workload.length);
  await layout('gallery');
  await until(() => thumb(workload[0]), 'first virtual thumbnail', 12000);
  const delta = (await cacheFiles()).length - before;
  check(
    delta > 0 && delta < workload.length && delta <= workload.filter((id) => card(id)).length,
    '仅请求首屏及预加载窗口内的 PDF',
    { available: workload.length, cached: delta, mounted: cards().length },
  );
  await sweep('gallery');
  input(search, '');
  await until(() => card(firstID), 'clear large search');
  const plugin = Cu.getGlobalForObject(Zotero.ZoteroBases.api.open);
  owner.Zotero_Tabs.close(owner.Zotero_Tabs.selectedID);
  await until(() => !roots().length && !q('.zb-page-cache-frame'), 'renderer teardown');
  check(
    !externalListeners(plugin).length && !result.errors.length,
    '关闭冷启动工作区，渲染 iframe 与外部监听清零',
    { roots: roots().length, listeners: externalListeners(plugin) },
  );
};
