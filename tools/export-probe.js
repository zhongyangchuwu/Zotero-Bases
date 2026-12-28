/* global Zotero, Services, IOUtils, Cu, doc, win, plan, result, q, get, all, article, dbValue, toggle, row, cell, input, change, action, check, until, frames, shot, configure, resize */
// Executed by the disposable acceptance add-on, not the production bootstrap.
const exportField = (name) => get(`.zb-review-menu [data-export="${name}"]`);
const exportColumn = (name) => get(`.zb-review-column[data-column="${name}"]`);
const exportColumns = () =>
  all('.zb-review-column')
    .filter((node) => get('input', node).checked)
    .map((node) => node.dataset.column);
const exportPref = () => JSON.parse(Zotero.Prefs.get('extensions.zotero-bases.export.v1', true));
const previewText = () => get('.zb-review-preview').textContent;
const exportOrder = ['title', 'year', 'pdf', 'readingProgress', 'citationKey'];
const presetName = 'Related Work 精简表';

async function seedExport() {
  const first = article('A 研究 &_#%$\\^{}~|[]<>@\\\n“引号” — ≤ ≥ × \\cite{x_y} * `');
  first.setField('extra', 'Archive note: keep this line\nCitation Key: foo_bar');
  const second = article('B Field sampling protocols', 1);
  const last = article('C '.padEnd(508, '文'), 2);
  last.setCreators(
    Array.from({ length: 28 }, (_, index) => ({
      firstName: `Author ${index + 1}`,
      lastName: 'Morgan',
      creatorType: 'author',
    })),
  );
  last.setField('extra', 'Citation Key: bad}key');
  const papers = [first, second, last];
  await Zotero.DB.executeTransaction(async () => {
    for (const paper of papers) await paper.save({ skipSelect: true });
  });
  const pdf = await Zotero.Attachments.importFromFile({
    file: '/article.pdf',
    parentItemID: first.id,
    title: 'Observations',
    saveOptions: { skipSelect: true },
  });
  await globalThis.annotation(pdf, 1, 0);
  const ids = papers.map((item) => item.id);
  const stored = await Promise.all(ids.map((id) => dbValue(id, 'extra')));
  check(
    (await dbValue(last.id, 'title')).length === 508 &&
      last.getCreators().length === 28 &&
      stored[0].includes('foo_bar'),
    '原生库 · 508 字符标题、28 位作者和带键条目',
    { ids, stored, title: await dbValue(first.id, 'title') },
  );
  return { ids, stored, fallbackKey: second.key };
}

async function exportFiles(ids) {
  const press = globalThis.nativeKeyboard();
  await until(() => ids.every((id) => row(id)), 'native bibliography rows');
  toggle(ids[0]);
  toggle(ids[1]);
  const trigger = action('export');
  trigger.focus();
  press('Enter');
  await frames();
  check(
    exportField('scope').value === 'selected' &&
      !previewText().includes('文文文') &&
      previewText().includes('研究'),
    '已勾选两行，不混入第三行',
  );
  get('input', exportColumn('source')).click();
  get('input', exportColumn('citationKey')).click();
  get('input', exportColumn('readingProgress')).click();
  get('[data-export="up"]', exportColumn('readingProgress')).click();
  check(
    exportColumns().join() === exportOrder.join() &&
      get('.zb-review-hint').textContent.includes('1 fallback'),
    '原生勾选与换序 · 缺键轻提示',
    { columns: exportColumns(), hint: get('.zb-review-hint').textContent },
  );
  change(exportField('scope'), 'all');
  get('input', exportColumn('creators')).click();
  get('input', exportColumn('annotationsCount')).click();
  check(
    previewText().includes('Author 28 Morgan') &&
      previewText().includes('文'.repeat(506)) &&
      get('.zb-review-hint').textContent.includes('invalid'),
    '筛选范围保留长标题、全部作者和无效键提示',
    get('.zb-review-hint').textContent,
  );
  get('input', exportColumn('annotationsCount')).click();
  get('input', exportColumn('creators')).click();
  change(exportField('scope'), 'selected');
  input(exportField('name'), presetName);
  exportField('save-preset').focus();
  press('Enter');
  check(
    doc.activeElement === exportField('preset') && !exportField('name').value,
    '保存列预设后焦点返回预设选择框',
  );
  await shot('preset', '选列与换序 · 保存 Related Work 精简表', '选列与记忆');
  exportField('reset').click();
  check(exportColumns().join() === plan.table.columns.join(), '恢复当前视图列', exportColumns());
  input(exportField('name'), '方法对比矩阵');
  exportField('save-preset').click();
  change(exportField('preset'), presetName);
  check(
    exportColumns().join() === exportOrder.join() && exportPref().presets.length === 2,
    '两个命名预设间切换',
    exportPref().presets,
  );
  change(exportField('preset'), '方法对比矩阵');
  exportField('delete-preset').click();
  check(
    exportPref().presets.length === 1 && doc.activeElement === exportField('preset'),
    '删除预设后焦点留在预设选择框',
  );
  change(exportField('preset'), presetName);
  for (const [format, suffix, token] of [
    ['latex', 'tex', '\\cite{foo_bar}'],
    ['typst', 'typ', '@foo_bar'],
    ['markdown', 'md', '[@foo_bar]'],
  ]) {
    change(exportField('format'), format);
    if (format === 'latex') {
      exportField('skeleton').click();
      exportField('wrap').click();
    }
    const preview = previewText();
    check(
      preview.includes(token) && preview.includes('研究') && !preview.includes('文文文'),
      `${format} · 引文与脏数据预览`,
      preview,
    );
    const copy = exportField(`copy-${format}`);
    copy.focus();
    press('Enter');
    const clipboard = await until(() => {
      const text = Zotero.Utilities.Internal.getClipboard('text/plain');
      return text?.includes(token) && text;
    }, `clipboard ${format}`);
    check(
      clipboard === preview &&
        doc.activeElement === copy &&
        /Copied/.test(get('.zb-review-feedback').textContent),
      `${format} · 系统剪贴板与预览完全一致，非模态提示不抢焦点`,
      { characters: clipboard.length, message: get('.zb-review-feedback').textContent },
    );
    await IOUtils.writeUTF8(`/audit/clipboard.${suffix}`, clipboard);
    const previewBox = get('.zb-review-preview');
    previewBox.scrollTop = previewBox.scrollHeight;
    await shot(`preview-${format}`, `${format} · 2 行 × 5 列 · 复制`, '三格式实时预览');
    const save = exportField(`save-${format}`);
    save.focus();
    press('Enter');
    const file = `/audit/matrix.${suffix}`;
    await until(
      async () =>
        (await IOUtils.exists(file)) && /Saved/.test(get('.zb-review-feedback').textContent),
      `native picker ${suffix}`,
      18000,
    );
    const content = await IOUtils.readUTF8(file);
    check(
      content === clipboard && doc.activeElement === save,
      `${format} · 原生保存、焦点和文件内容`,
      { file, characters: content.length, focused: doc.activeElement?.dataset.export },
    );
  }
  change(exportField('format'), 'latex');
  change(exportField('command'), 'parencite');
  change(exportField('citation'), 'inline');
  input(exportField('placeholder'), 'N/A');
  exportField('header').click();
  check(
    previewText().includes('\\parencite{foo_bar}') &&
      previewText().includes('N/A') &&
      get('.zb-review-summary').textContent.includes('4 columns'),
    '引文合并与选项实时生效',
    previewText(),
  );
  change(exportField('format'), 'typst');
  press('Escape');
  check(doc.activeElement === trigger && !q('.zb-review-menu'), 'Esc 精确返回底部导出按钮');
  return exportPref();
}

async function exportAppearance(ids, width, height, theme, scheme) {
  const press = globalThis.nativeKeyboard();
  const surface = get('.zb-workspace');
  const name = `${width}-${theme}-${scheme}`;
  Services.prefs.setIntPref('browser.theme.toolbar-theme', scheme === 'light' ? 1 : 0);
  configure({ appearance: theme });
  await until(
    () =>
      surface.dataset.appearance === theme &&
      win.matchMedia(`(prefers-color-scheme: ${scheme})`).matches,
    name,
  );
  await frames();
  const panel = get('.zb-panel');
  const net = panel.clientWidth;
  const bothSides = ['left', 'right'].every(
    (side) => get(`.zb-shell-${side}`).dataset.open === 'true',
  );
  check(
    bothSides &&
      (width !== 1280 || (net >= 720 && net <= 820)) &&
      Math.abs(win.outerWidth - width) < 5 &&
      Math.abs(win.outerHeight - height) < 5,
    `${name} · 双侧栏净宽`,
    { net, width: win.outerWidth, height: win.outerHeight },
  );
  const item = cell(ids[0], 'title');
  item.focus({ preventScroll: true });
  press('k', true);
  input(get('.zb-command-input'), 'typst');
  press('Enter');
  await frames();
  const menu = get('.zb-review-menu');
  const preview = get('.zb-review-preview');
  const format = exportField('format');
  const metrics = [];
  const focus = [];
  function focused(stage, expected) {
    const current = doc.activeElement;
    focus.push({
      stage,
      ok: current === expected && current !== doc.body,
      actual: current?.dataset.export ?? current?.className,
    });
  }
  focused('Ctrl+K → Typst', format);
  for (const type of ['latex', 'typst', 'markdown']) {
    change(format, type);
    await frames();
    focused(type, format);
    exportField(`copy-${type}`).click();
    focused(`Copy ${type}`, format);
    const measure = globalThis.exportGeometry();
    for (const node of [menu, preview, get('.zb-review-columns')]) {
      if (node.scrollWidth > node.clientWidth + 1)
        measure.violations.push({
          kind: 'overflow',
          target: node.className,
          detail: [node.scrollWidth, node.clientWidth],
        });
    }
    if (!measure.ratios.ring)
      measure.violations.push({
        kind: 'contrast',
        target: 'format focus',
        detail: 'no keyboard ring sample',
      });
    metrics.push({ type, ...measure });
    if (type === ['latex', 'typst', 'markdown'][['classic', 'terminal', 'modern'].indexOf(theme)]) {
      await shot(
        name,
        `${theme} · ${scheme} · ${type} · 净宽 ${net}px`,
        `${width} × ${height} · 六主题`,
      );
    }
  }
  const last = exportField('save-markdown');
  last.focus();
  press('Tab');
  focused('Tab', exportField('scope'));
  press('Tab', false, true);
  focused('Shift+Tab', last);
  press('Escape');
  focused('Esc → item', item);
  const trigger = action('export');
  trigger.focus();
  press('Enter');
  focused('Enter', exportField('format'));
  exportField('close').focus();
  press('Enter');
  focused('Close → trigger', trigger);
  const failures = [...metrics.flatMap((m) => m.violations), ...focus.filter((f) => !f.ok)];
  result.matrix.push({ name, net, metrics, focus });
  if (failures.length) result.issues.push({ name, failures });
  else
    check(metrics.length === 3 && focus.length === 12, `${name} · 三格式几何、对比度与键盘连续性`, {
      samples: metrics.length,
      focus: focus.length,
    });
}

async function restartExport(saved) {
  const press = globalThis.nativeKeyboard();
  await until(() => saved.ids.every((id) => row(id)), 'restored library');
  action('export').focus();
  press('Enter');
  await frames();
  const state = exportPref();
  check(
    JSON.stringify(state) === JSON.stringify(saved.state) &&
      state.version === 1 &&
      exportField('preset').value === presetName &&
      exportColumns().join() === exportOrder.join() &&
      exportField('format').value === 'typst' &&
      exportField('command').value === 'parencite' &&
      exportField('placeholder').value === 'N/A' &&
      !exportField('header').checked &&
      exportField('skeleton').checked &&
      exportField('wrap').checked &&
      exportField('citation').value === 'inline' &&
      previewText().includes('@foo_bar') &&
      !previewText().includes('table.header('),
    '新进程 · 预设、列序、格式、引文与开关恢复',
    state,
  );
  await shot('restored', '重启后 · Typst 合并引文 · 保留列序和预设', '选列与记忆');
  change(exportField('citation'), 'column');
  exportField('header').click();
  press('Escape');
  result.matrix = [];
  result.issues = [];
  for (const [width, height] of [
    [1280, 800],
    [1440, 900],
  ]) {
    await resize(width, height);
    for (const theme of ['classic', 'terminal', 'modern']) {
      for (const scheme of ['light', 'dark'])
        await exportAppearance(saved.ids, width, height, theme, scheme);
    }
  }
  action('export').click();
  const selectors = [
    '[data-zotero-bases]',
    '.zb-workspace',
    '.zb-review-export',
    '.zb-review-menu',
    '.zb-review-columns',
    '.zb-review-column input',
    '.zb-review-preview',
    '.zb-review-feedback',
    '[data-export="format"]',
    '[data-export="save-markdown"]',
  ];
  return selectors.map((selector) => [selector, new WeakRef(Cu.waiveXrays(get(selector)))]);
}

globalThis.exportAudit = async function () {
  const saved = plan.restart
    ? await IOUtils.readJSON('/run/export-state.json')
    : await seedExport();
  const weak = plan.restart ? await restartExport(saved) : undefined;
  result.fallbackKey = saved.fallbackKey;
  if (!plan.restart) {
    saved.state = await exportFiles(saved.ids);
    await IOUtils.writeUTF8('/run/export-state.json', JSON.stringify(saved));
  }
  const extra = await Promise.all(saved.ids.map((id) => dbValue(id, 'extra')));
  check(
    extra.every((text, i) => text === saved.stored[i]),
    '数据库 · 导出前后 Extra 逐项一致',
    extra,
  );
  if (weak) await globalThis.checkWorkspaceRelease(weak);
};
