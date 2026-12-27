/* global Zotero, Services, Components, ChromeUtils, IOUtils */
// Packaged only as a separate profile-local extension by native-audit.mjs.
const result = { checks: [], shots: [], errors: [], hostErrors: [] };
const settingsKey = 'extensions.zotero-bases.preferences.v1';
const { classes: Cc, interfaces: Ci, utils: Cu } = Components;
const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
let owner, win, doc, plan;
const report = () => IOUtils.writeUTF8('/run/results.json', JSON.stringify(result, null, 2));
const wait = (ms) => new Promise((resolve) => owner.setTimeout(resolve, ms));
const frames = async () => {
  await new Promise((resolve) =>
    win.requestAnimationFrame(() => win.requestAnimationFrame(resolve)),
  );
};
const q = (selector, parent = doc) => parent.querySelector(selector);
const all = (selector, parent = doc) => Array.from(parent.querySelectorAll(selector));
const get = (selector, parent) => {
  const node = q(selector, parent);
  if (!node) throw new Error(`Missing ${selector}`);
  return node;
};
function check(condition, name, evidence = true) {
  if (!condition) throw new Error(`${name}: ${JSON.stringify(evidence)}`);
  result.checks.push({ name, evidence });
  Zotero.debug(`Workspace audit: ${name}`);
}
async function until(fn, label, ms = 6000) {
  const deadline = Date.now() + ms;
  do {
    const value = await fn();
    if (value) return value;
    await wait(35);
  } while (Date.now() < deadline);
  throw new Error(`Timeout: ${label}`);
}
function onConsole(message) {
  if (!(message instanceof Ci.nsIScriptError) || message.flags & Ci.nsIScriptError.warningFlag)
    return;
  const text = `${message.sourceName || ''}:${message.lineNumber} ${message.errorMessage} ${message.stack || ''}`;
  const errors =
    /zotero-bases|ZoteroBases|BasesBootstrap|zotero-neo|ZoteroNeo|paper-workbench|neo-visual|workspace-audit@/i.test(
      text,
    )
      ? result.errors
      : result.hostErrors;
  if (!errors.includes(text)) errors.push(text);
}
const consoleListener = { observe: onConsole };
globalThis.startup = function () {
  Services.console.registerListener(consoleListener);
  const window = Zotero.getMainWindow();
  if (window) globalThis.onMainWindowLoad({ window });
};
globalThis.onMainWindowLoad = function ({ window }) {
  if (owner) return;
  owner = window;
  Zotero.uiReadyPromise.then(async () => {
    try {
      plan = await IOUtils.readJSON('/run/plan.json');
      result.mode = plan.mode;
      result.version = Zotero.version;
      result.build = Services.appinfo.appBuildID;
      if (plan.triage || plan.exporting)
        result.processStartedAt = +Services.startup.getStartupInfo().process;
      for (const message of Services.console.getMessageArray()) onConsole(message);
      await run();
    } catch (error) {
      result.failure = {
        message: String(error),
        stack: error.stack,
        url: doc?.documentURI,
        active: doc?.activeElement?.outerHTML?.slice(0, 250),
        status:
          doc &&
          all('.zb-status, .zb-inspector-status, .zb-table-status, .zb-inspector-empty').map(
            (node) => node.textContent,
          ),
        tree:
          doc &&
          all('.zb-tree-item').map((node) => [node.dataset.scope, node.getAttribute('aria-label')]),
      };
      if (plan?.triage && doc)
        result.failure.triage = {
          selectedTab: owner.Zotero_Tabs.selectedType,
          progress: q('.zb-triage-bar')?.textContent,
          cards: all('.zb-reading-card[data-item-id]').map((node) => node.dataset.itemId),
          picker: q('.zb-triage-picker input')?.value,
          commands: all('.zb-command-choice').map((node) => node.dataset.command),
        };
      if (plan?.dual) {
        const tab = owner.Zotero_Tabs.selectedID;
        const reader = Zotero.Reader.getByTabID(tab);
        const frame = reader?._internalReader?._primaryView?._iframeWindow;
        const workbench = frame?.document.querySelector('#neo-paper-workbench');
        const chrome = reader?._iframeWindow?.document;
        result.failure.reader = {
          tab,
          active: frame?.document.activeElement?.outerHTML?.slice(0, 240),
          sidebar: chrome
            ?.querySelector('#zv-reader-marks,#zv-reader-captions')
            ?.outerHTML?.slice(0, 240),
          sidebarView: reader?._internalReader?._state?.sidebarView,
          scheme: frame?.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
          dataset: workbench && { ...workbench.dataset },
          currentPage: frame?.PDFViewerApplication?.pdfViewer?.currentPageNumber,
          tools:
            workbench &&
            all('button', workbench)
              .filter((node) => node.getClientRects().length)
              .slice(0, 22)
              .map((node) => node.getAttribute('aria-label') || node.textContent),
        };
      }
      await report();
      if (win && !win.closed) {
        try {
          await shot('failure', '诊断', '诊断');
        } catch (failure) {
          result.captureError = String(failure);
        }
      }
    } finally {
      Services.console.unregisterListener(consoleListener);
      await report();
      Services.startup.quit(
        plan?.triage || plan?.polish || plan?.exporting
          ? Ci.nsIAppStartup.eAttemptQuit
          : Ci.nsIAppStartup.eForceQuit,
      );
    }
  });
};
globalThis.onMainWindowUnload = function ({ window }) {
  if (window === owner) owner = undefined;
};
globalThis.shutdown = function () {
  if (!result.mode) Services.console.unregisterListener(consoleListener);
};

async function shot(name, title, group, view = win) {
  if (plan.polish || plan.exporting) await frames();
  else await wait(180);
  if (
    plan.mode === 'tab' &&
    !plan.dual &&
    view === owner &&
    !['reader', 'failure'].includes(name) &&
    owner.Zotero_Tabs.selectedType !== 'zoterobases'
  ) {
    throw new Error(`Workspace lost selection before ${name}: ${owner.Zotero_Tabs.selectedType}`);
  }
  const image = await view.browsingContext.currentWindowGlobal.drawSnapshot(
    null,
    plan.polish || plan.exporting ? 1 : 1.5,
    '#ffffff',
  );
  const canvas = view.document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
  const { width, height } = image;
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').drawImage(image, 0, 0);
  image.close();
  const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  canvas.width = canvas.height = 0;
  const file = `${name}.png`;
  await IOUtils.write(`/audit/${file}`, new Uint8Array(await png.arrayBuffer()));
  result.shots.push({ file, title, group, width, height });
}

function input(node, value) {
  node.focus({ preventScroll: true });
  node.value = value;
  node.dispatchEvent(new win.Event('input', { bubbles: true }));
}
function change(node, value) {
  node.value = value;
  if (node.value !== value)
    throw new Error(`Unavailable option ${value} in ${node.outerHTML.slice(0, 500)}`);
  node.dispatchEvent(new win.Event('change', { bubbles: true }));
}
function key(target, name, options = {}) {
  return target.dispatchEvent(
    new win.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...options }),
  );
}

// Native Gecko events exercise focus, default actions and pointer/keyboard modality.
globalThis.nativeKeyboard = function () {
  const keyboard = Cc['@mozilla.org/text-input-processor;1'].createInstance(
    Ci.nsITextInputProcessor,
  );
  return (name, ctrl = false, shift = false) => {
    if (!keyboard.beginInputTransactionForTests(win))
      throw new Error('Native keyboard unavailable');
    const code = name === ' ' ? 'Space' : name.length === 1 ? `Key${name.toUpperCase()}` : name;
    const keyCode =
      { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Enter: 13, Escape: 27, Tab: 9 }[
        name
      ] ?? name.toUpperCase().charCodeAt(0);
    const modifiers = [];
    if (ctrl)
      modifiers.push(
        new win.KeyboardEvent('', { key: 'Control', code: 'ControlLeft', keyCode: 17 }),
      );
    if (shift)
      modifiers.push(new win.KeyboardEvent('', { key: 'Shift', code: 'ShiftLeft', keyCode: 16 }));
    const event = new win.KeyboardEvent('', {
      key: name,
      code,
      keyCode,
      ctrlKey: ctrl,
      shiftKey: shift,
    });
    for (const modifier of modifiers) keyboard.keydown(modifier);
    try {
      keyboard.keydown(event);
      keyboard.keyup(event);
    } finally {
      for (const modifier of modifiers.reverse()) keyboard.keyup(modifier);
    }
  };
};

function context(target) {
  const { x, y } = target.getBoundingClientRect();
  const accepted = !target.dispatchEvent(
    new win.MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: x + 44,
      clientY: y + 8,
    }),
  );
  if (!accepted) throw new Error(`Context menu not handled on ${target.outerHTML.slice(0, 150)}`);
}
function drag(target, type, dataTransfer, shiftKey = false) {
  return !target.dispatchEvent(
    new win.DragEvent(type, { dataTransfer, bubbles: true, cancelable: true, shiftKey }),
  );
}
const action = (name, parent) => get(`[data-action="${name}"]`, parent);
const clickAction = (name, parent) => {
  const button = action(name, parent);
  if (button.disabled) throw new Error(`Disabled: ${name}`);
  button.click();
};
const info = (name) => q(`.zb-inspector [data-field="${name}"]`);
const section = (name) => get(`.zb-inspector [role="tab"][data-section="${name}"]`).click();
const scope = (id) => q(`.zb-tree-item[data-scope="${id}"]`);
const count = (id) =>
  Number(
    scope(id)
      ?.querySelector(':scope > .zb-tree-node .zb-tree-count')
      ?.textContent.replace(/\D/g, ''),
  );
const current = (id) => scope(id)?.getAttribute('aria-selected') === 'true';
const line = (id) => get(':scope > .zb-tree-node', scope(id));
const row = (id) => q(`tr[data-item-id="${id}"]`);
const cell = (id, name) => get(`td[data-column="${name}"]`, row(id));
const toggle = (id) => get(`[data-select-item="${id}"]`, row(id)).click();
const select = (id) => get('.zb-item-title', row(id)).click();
const roots = () => all('[data-zotero-bases]');
const settings = () => JSON.parse(Zotero.Prefs.get(settingsKey, true));
function configure(patch) {
  Zotero.Prefs.set(settingsKey, JSON.stringify({ ...settings(), ...patch }), true);
}
async function navigate(id, ready) {
  line(id).click();
  await until(() => current(id) && ready(), `navigate ${id}`);
  await frames();
}
async function resize(width, height) {
  win.resizeTo(width, height);
  await until(() => Math.abs(win.outerWidth - width) < 5, `resize to ${width}`);
  await frames();
}
async function collection(name, parentID) {
  const item = new Zotero.Collection({ name, libraryID: Zotero.Libraries.userLibraryID, parentID });
  await item.saveTx();
  return item;
}
const scopeID = (item) => `user/${item.key}`;
const summary =
  'We compare ecological surveys across urban neighborhoods. Repeated seasonal observations show how local conditions shape the distribution of native species, with implications for field sampling and planning.';
function article(title, i = 0, memberships = [], libraryID = Zotero.Libraries.userLibraryID) {
  const item = new Zotero.Item('journalArticle');
  item.libraryID = libraryID;
  item.setField('title', title);
  item.setField('date', String(2025 - (i % 8)));
  item.setField(
    'publicationTitle',
    ['Ecology Letters', 'Urban Ecology', 'Landscape Research', 'Methods in Ecology'][i % 4],
  );
  item.setField('abstractNote', summary);
  item.setField('volume', String(i + 7));
  item.setField('issue', '3');
  item.setField('pages', '101–119');
  item.setCreators([
    {
      firstName: ['Clara', 'Jo', 'Arun', 'Alex'][i % 4],
      lastName: ['Rivera', 'Chen', 'Shah', 'Morgan'][i % 4],
      creatorType: 'author',
    },
  ]);
  item.setCollections(memberships);
  item.addTag(['Fieldwork', 'Review', 'Methods', 'Reading'][i % 4]);
  return item;
}
async function dbValue(id, field) {
  return Zotero.DB.valueQueryAsync(
    'SELECT value FROM itemData JOIN itemDataValues USING (valueID) WHERE itemID=? AND fieldID=?',
    [id, Zotero.ItemFields.getID(field)],
  );
}
async function members(id) {
  return (
    await Zotero.DB.columnQueryAsync(
      'SELECT itemID FROM collectionItems WHERE collectionID=? ORDER BY itemID',
      [id],
    )
  ).map(Number);
}
async function inTrash(id) {
  return !!(await Zotero.DB.valueQueryAsync('SELECT COUNT(*) FROM deletedItems WHERE itemID=?', [
    id,
  ]));
}
async function containsExactly(id, expected) {
  return JSON.stringify(await members(id)) === JSON.stringify([...expected].sort((a, b) => a - b));
}
globalThis.annotation = async function (pdf, index, pageIndex) {
  const x = 44 + index * 13;
  return Zotero.Annotations.saveFromJSON(pdf, {
    key: Zotero.DataObjectUtilities.generateKey(),
    type: 'highlight',
    text: `Native fixture highlight ${index + 1}`,
    comment: '',
    color: '#ffd400',
    pageLabel: String(pageIndex + 1),
    sortIndex: `${String(pageIndex).padStart(5, '0')}|${String(index).padStart(6, '0')}|00000`,
    position: { pageIndex, rects: [[x, 546, x + 13, 561]] },
  });
};
async function seed() {
  const project = await collection('Field studies');
  const nested = await collection('Urban habitats', project.id);
  const methods = await collection('Statistical methods');
  await collection('Archive');
  const names = [
    'A field guide to urban biodiversity',
    'Adaptive design for habitat surveys',
    'Birdsong in urban green corridors',
    'Canopy structure and thermal comfort',
    'Climate resilience in public gardens',
    'Comparing seasonal field records',
    'Community science and sampling bias',
    'Conservation in connected landscapes',
    'Diversity patterns at the city boundary',
    'Ecological mapping with open data',
    'Effects of light on nocturnal species',
    'Estimating diversity under uncertainty',
    'Field observations and urban planning',
    'Forest fragments in a changing climate',
    'Green infrastructure and pollination',
    'Habitat loss along transport networks',
    'Landscape metrics for small parks',
    'Longitudinal studies of neighborhood change',
    'Measuring species richness at scale',
    'Networks of connected green spaces',
    'Observation protocols for wetland birds',
    'Planning for small urban habitats',
    'Reproducible field methods',
    'Seasonal dynamics of native pollinators',
    'Survey design for citizen science',
    'Tracking habitat change over time',
    'Urban gradients and bird migration',
    'Water quality in urban streams',
  ];
  const papers = names.map((name, i) =>
    article(
      name,
      i,
      i < 2 ? [] : [i % 3 === 0 ? nested.id : i % 3 === 1 ? project.id : methods.id],
    ),
  );
  const [first, second] = papers;
  if (plan.phase2) {
    first.setField('title', 'A field guide to urban biodiversity | "Parks", ponds & streets');
    first.setField(
      'abstractNote',
      `${summary} We repeated each transect after sunrise to distinguish variation between sites from differences in detection. The resulting maps identify corridors where a small change in canopy cover connects previously isolated populations. Comparing these paired samples also shows which findings remain robust across seasons and observers.`,
    );
    second.setField('dateAdded', Zotero.Date.dateToSQL(new Date(Date.now() - 12 * 86400000), true));
  }
  first.setField('extra', 'Citation Key: rivera2025\nArchive note: keep this line');
  await Zotero.DB.executeTransaction(async () => {
    for (const paper of papers) await paper.save({ skipSelect: true });
  });
  const note = new Zotero.Item('note');
  note.libraryID = first.libraryID;
  note.parentID = first.id;
  note.setNote('<p>Survey protocol</p><p>Repeat each transect before and after sunrise.</p>');
  await note.saveTx({ skipSelect: true });
  const pdf = await Zotero.Attachments.importFromFile({
    file: '/article.pdf',
    parentItemID: first.id,
    title: 'Field notes · full text',
    saveOptions: { skipSelect: true },
  });
  await Zotero.Attachments.linkFromURL({
    url: 'https://example.org/field-notes',
    parentItemID: first.id,
    title: 'Supplementary data',
  });
  const group = new Zotero.Group({
    groupID: 70015,
    name: 'Shared collection',
    description: 'Offline permission fixture',
    version: 1,
    editable: true,
    filesEditable: true,
  });
  await group.saveTx();
  const locked = article('Shared field research', 3, [], group.libraryID);
  await locked.saveTx({ skipSelect: true });
  group.filesEditable = false;
  group.editable = false;
  await group.saveTx();
  const items = await Zotero.Items.getAll(first.libraryID, true, false);
  const unfiled = items.filter((item) => !item.getCollections().length && !item.inPublications);
  const trash = await Zotero.Items.getDeleted(first.libraryID);
  await until(
    () =>
      row(first.id) &&
      row(second.id) &&
      count('user') === items.length &&
      count('group:70015') === 1,
    'initial external database writes',
  );
  const arrow = get('.zb-tree-arrow', line(scopeID(project)));
  if (!scope(scopeID(nested))) arrow.click();
  await until(() => scope(scopeID(nested)), 'nested collection');
  const counts = {
    library: count('user'),
    all: count('all'),
    unfiled: count('user/@unfiled'),
    trash: count('user/@trash'),
    nested: count(scopeID(nested)),
  };
  check(
    counts.all === items.length + 1 &&
      counts.unfiled === unfiled.length &&
      counts.trash === trash.length &&
      counts.nested === (await members(nested.id)).length &&
      scope(scopeID(project)).contains(scope(scopeID(nested))),
    '嵌套集合、个人与群组、未归类和回收站计数',
    counts,
  );
  await navigate('user/@unfiled', () => row(first.id) && !row(papers[2].id));
  check(
    row(second.id) && all('tr[data-item-id]').length === counts.unfiled,
    '未归类仅含未加入集合的条目',
    { unfiled: counts.unfiled },
  );
  await navigate('user', () => row(papers[2].id));
  return { first, second, papers, project, nested, methods, pdf, note, locked };
}

async function treeFlow({ first, second, project }) {
  const projectID = scopeID(project);
  const filter = get('.zb-tree-filter');
  input(filter, 'habitats');
  check(
    !!scope(projectID) && !all('.zb-tree-name').some((item) => item.textContent === 'Archive'),
    '集合搜索保留匹配路径',
    { query: filter.value },
  );
  input(filter, '');
  context(line(projectID));
  get('.zb-collection-menu button').click();
  input(get('.zb-collection-name'), 'Reading queue');
  get('.zb-collection-editor button[type="submit"]').click();
  const child = await until(
    () =>
      Zotero.Collections.getByLibrary(first.libraryID, true, false).find(
        (item) => item.name === 'Reading queue',
      ),
    'native subcollection',
  );
  const childID = scopeID(child);
  await until(() => current(childID), 'created scope selected');
  check(child.parentID === project.id && count(childID) === 0, '右键新建子集合并自动定位', {
    child: child.key,
    parent: project.key,
  });
  context(line(childID));
  all('.zb-collection-menu button')[1].click();
  input(get('.zb-collection-name'), 'For review');
  get('.zb-collection-editor button[type="submit"]').click();
  await until(() => line(childID).textContent.includes('For review'), 'rename reflected');
  check(
    (await Zotero.DB.valueQueryAsync(
      'SELECT collectionName FROM collections WHERE collectionID=?',
      [child.id],
    )) === 'For review',
    '重命名集合双向落盘',
    child.name,
  );
  await navigate('user', () => row(first.id));
  const transfer = new win.DataTransfer();
  const source = row(first.id);
  drag(source, 'dragstart', transfer);
  if (!drag(line(childID), 'dragover', transfer))
    throw new Error(`Drop rejected: ${transfer.types.join(',')}`);
  await shot('drop', '单条文献拖入子集合', '批量与生命周期');
  drag(line(childID), 'drop', transfer);
  drag(source, 'dragend', transfer);
  await until(() => count(childID) === 1, 'drop inserts membership');
  check(
    (await containsExactly(child.id, [first.id])) && first.getCollections().includes(child.id),
    '表格拖放：树计数、API 与 collectionItems 一致',
    await members(child.id),
  );
  toggle(first.id);
  toggle(second.id);
  const bar = get('.zb-floating');
  check(
    /2 selected/.test(bar.textContent) && win.getComputedStyle(bar).position === 'absolute',
    '勾选两行浮出操作条',
    { selected: bar.querySelector('strong').textContent },
  );
  clickAction('bulk-collections');
  const picker = get('select[name="collection"]');
  change(picker, childID);
  await shot('selection', '批量管理集合 · 已选两条', '批量与生命周期');
  clickAction('bulk-add-collection');
  await until(() => count(childID) === 2, 'bulk join');
  check(
    await containsExactly(child.id, [first.id, second.id]),
    '批量加入集合，不重复写入已有成员',
    await members(child.id),
  );
  clickAction('bulk-remove-collection');
  await until(() => count(childID) === 0, 'bulk leave');
  check(
    (await containsExactly(child.id, [])) &&
      !first.getCollections().includes(child.id) &&
      !second.getCollections().includes(child.id),
    '批量移出集合，文献仍在库中',
    { members: await members(child.id), items: [first.id, second.id] },
  );
  get('.zb-native-bulk > .zb-tool-icon').click();
  return child;
}

const findEditor = (itemID) =>
  Zotero.getMainWindows().find(
    (view) =>
      view !== owner && Zotero.Notes.getByTabID(view.Zotero_Tabs?.selectedID)?.itemID === itemID,
  );
async function closeEditor(view) {
  const tab = view.Zotero_Tabs.selectedID;
  await Zotero.Notes.getByTabID(tab)._initPromise;
  view.Zotero_Tabs.close(tab, { skipWindowClose: true, skipHistory: true });
  await until(() => !Zotero.Notes.getByTabID(tab), 'editor closed');
  view.close();
  await until(() => view.closed, 'close note window');
}
async function editFlow({ first, second, methods, pdf, note }) {
  select(second.id);
  await until(() => info('title')?.value === second.getField('title'), 'inspector selection');
  select(first.id);
  await until(() => info('title')?.value === first.getField('title'), 'switch inspector');
  check(
    !get('.zb-shell-right').inert && row(first.id).hasAttribute('data-current'),
    '检查器跟随选行',
    [second.id, first.id],
  );
  const original = first.getField('title');
  input(info('title'), 'Discard this');
  key(info('title'), 'i');
  key(info('title'), 'Escape');
  check(
    info('title').value === original &&
      (await dbValue(first.id, 'title')) === original &&
      settings().shell.rightOpen,
    '输入时快捷键隔离，Esc 取消编辑',
    original,
  );
  const title = 'A field guide to biodiversity in cities';
  input(info('title'), title);
  await shot('edit', '原生标题与完整摘要 · 直接编辑', '检查器');
  key(info('title'), 'Enter');
  await until(() => cell(first.id, 'title').textContent.includes(title), 'title committed');
  check(
    (await dbValue(first.id, 'title')) === title,
    'Enter 提交标题，表格与 itemData 一致',
    title,
  );
  const abstract = `${summary}\nSampling was repeated every fourteen days.`;
  input(info('abstractNote'), abstract);
  info('abstractNote').blur();
  await until(async () => (await dbValue(first.id, 'abstractNote')) === abstract, 'abstract saved');
  check(first.getField('abstractNote') === abstract, '失焦保存多行摘要', {
    characters: abstract.length,
  });
  clickAction('add-creator');
  input(info('newCreatorFirstName'), 'Ravi');
  input(info('newCreatorLastName'), 'Singh');
  clickAction('save-creator');
  const creators = () => all('.zb-inspector-creator');
  await until(
    () => creators().length === 2 && first.getCreators()[1]?.lastName === 'Singh',
    'add creator',
  );
  clickAction('creator-up', creators()[1]);
  await until(() => info('creatorLastName')?.value === 'Singh', 'move creator');
  input(info('creatorFirstName'), 'Raj');
  key(info('creatorFirstName'), 'Enter');
  await until(() => first.getCreators()[0].firstName === 'Raj', 'edit creator');
  check(
    first.getCreators()[1].lastName === 'Rivera',
    '作者新增、改名与顺序写回原生条目',
    first.getCreators(),
  );
  await frames();
  clickAction('remove-creator', creators()[0]);
  await until(() => first.getCreators().length === 1 && creators().length === 1, 'remove creator');
  check(
    first.getCreators()[0].lastName === 'Rivera',
    '删除单个作者保留其余作者',
    first.getCreators(),
  );
  const tag = 'Synthesis';
  input(info('tag'), tag);
  key(info('tag'), 'Enter');
  const removeTag = await until(
    () => q('.zb-inspector [data-action="remove-tag"][title$="Synthesis"]'),
    'tag added',
  );
  check(
    first.hasTag(tag),
    '检查器添加原生标签',
    first.getTags().map(({ tag }) => tag),
  );
  removeTag.click();
  await until(() => !first.hasTag(tag) && !removeTag.isConnected, 'tag removed');
  check(
    !first.hasTag(tag),
    '检查器移除标签',
    first.getTags().map(({ tag }) => tag),
  );
  const id = scopeID(methods);
  change(action('add-collection'), id);
  const jump = await until(
    () => q(`.zb-inspector [data-action="jump-collection"][data-scope="${id}"]`),
    'membership pill',
  );
  check(
    (await members(methods.id)).includes(first.id),
    '检查器加入集合并生成胶囊',
    jump.textContent,
  );
  jump.click();
  await until(() => current(id) && row(first.id), 'pill navigation');
  select(first.id);
  await until(
    () => q('.zb-inspector [data-action="remove-collection"]'),
    'collection remove action',
  );
  clickAction('remove-collection');
  await until(
    () => !row(first.id) && !first.getCollections().includes(methods.id),
    'leave from inspector',
  );
  check(!(await members(methods.id)).includes(first.id), '集合胶囊跳转、移出后同步更新当前表格', {
    id,
    remaining: count(id),
  });
  await navigate('user', () => row(first.id));
  cell(first.id, 'notesCount').click();
  await until(() => q(`[data-action="open-note"][data-child-id="${note.id}"]`), 'notes section');
  await shot('notes', '子笔记预览与原生编辑器入口', '检查器');
  clickAction('new-note');
  const newNoteID = await until(() => first.getNotes().find((id) => id !== note.id), 'new note ID');
  const noteWindow = await until(() => findEditor(newNoteID), 'native note editor');
  await until(
    () =>
      noteWindow.document.readyState === 'complete' &&
      q(`[data-action="open-note"][data-child-id="${newNoteID}"]`),
    'new note in inspector',
  );
  check(
    (await Zotero.Items.getAsync(newNoteID)).parentID === first.id &&
      noteWindow.Zotero_Tabs.selectedType === 'note',
    '新建子笔记并打开 Zotero 原生编辑器',
    { noteID: newNoteID, window: noteWindow.Zotero_Tabs.selectedType },
  );
  await closeEditor(noteWindow);
  const existing = get(`[data-action="open-note"][data-child-id="${note.id}"]`);
  existing.click();
  const opened = await until(() => findEditor(note.id), 'existing native note');
  await until(() => opened.document.readyState === 'complete', 'note window loaded');
  await wait(350);
  check(!opened.closed && opened.Zotero_Tabs.selectedType === 'note', '在原生编辑器查看已有笔记', {
    noteID: note.id,
    mode: opened.Zotero_Tabs.selectedType,
  });
  await shot('native-note', 'Zotero 原生笔记编辑器', '检查器', opened);
  await closeEditor(opened);
  owner.focus();
  cell(first.id, 'attachmentsCount').click();
  await until(
    () => q(`[data-action="open-attachment"][data-child-id="${pdf.id}"]`),
    'attachment list',
  );
  check(
    all('.zb-inspector [data-action="open-attachment"]').length === 2,
    '从附件数打开 PDF 和链接附件清单',
    first.getAttachments(),
  );
  await shot('attachments', 'PDF 与链接附件 · 打开、显示、重命名和回收', '检查器');
  const originalFilename = pdf.attachmentFilename;
  clickAction('rename-file');
  await until(
    () => pdf.attachmentFilename !== originalFilename && pdf.fileExists(),
    'native file rename',
  );
  check(
    pdf.attachmentFilename.toLowerCase().includes('rivera') &&
      pdf.attachmentFilename.endsWith('.pdf'),
    '按父条目元数据重命名本地 PDF',
    pdf.attachmentFilename,
  );
  const basesTab = owner.Zotero_Tabs.selectedID;
  const openCurrent = get(`[data-action="open-attachment"][data-child-id="${pdf.id}"]`);
  openCurrent.click();
  const reader = await until(
    () => Zotero.Reader.getByTabID(owner.Zotero_Tabs.selectedID),
    'Zotero PDF reader tab',
  );
  await reader._initPromise;
  const page = await until(() => reader.getCurrentPage(), 'first rendered page');
  check(
    reader.itemID === pdf.id && basesTab !== owner.Zotero_Tabs.selectedID && page === '1',
    '打开指定 PDF 到真实阅读器',
    { attachmentID: pdf.id, reader: reader.itemID, page },
  );
  await shot('reader', 'Zotero 阅读器 · 本地测试 PDF', '检查器');
  const readerTab = owner.Zotero_Tabs.selectedID;
  owner.Zotero_Tabs.select(basesTab);
  owner.Zotero_Tabs.close(readerTab);
  await until(
    () => row(first.id)?.getBoundingClientRect().height > 0,
    'visible table after reader',
  );
  await frames();
  section('info');
  await until(() => info('title')?.value === title, 'return to inspector');
}

async function lifecycleFlow({ first, second, locked, project }, child) {
  context(cell(first.id, 'title'));
  get('.zb-item-menu');
  await shot('context', '条目右键菜单 · Quick Copy 与原生操作', '批量与生命周期');
  const readClip = () => Zotero.Utilities.Internal.getClipboard('text/plain');
  const format = Zotero.QuickCopy.getFormatFromURL(Zotero.QuickCopy.lastActiveURL);
  const nativeText = (citation) =>
    Zotero.QuickCopy.getContentFromItems([first], format, null, citation).text.trim();
  clickAction('citation', get('.zb-item-menu'));
  const citation = await until(
    () => readClip()?.includes('Rivera') && readClip(),
    'clipboard citation',
  );
  check(citation.trim() === nativeText(true), '右键 Quick Copy 引用剪贴板回读', citation);
  select(first.id);
  const copyKey = Zotero.Keys.getKeyForCommand('copySelectedItemsToClipboard');
  key(cell(first.id, 'title'), copyKey, { ctrlKey: true, shiftKey: true });
  const bibliography = await until(
    () => readClip() && readClip() !== citation && readClip(),
    'bibliography shortcut',
  );
  check(bibliography.trim() === nativeText(false), '原生快捷键复制文献条目', bibliography);
  const before = count('user/@trash');
  context(row(second.id));
  if (q('[data-action="erase"]')) throw new Error('Permanent delete outside Trash');
  clickAction('trash', get('.zb-item-menu'));
  await until(() => !row(second.id) && count('user/@trash') === before + 1, 'trash membership');
  check(second.deleted && (await inTrash(second.id)), '普通删除只进入 Zotero 回收站', {
    id: second.id,
    deleted: true,
  });
  await navigate('user/@trash', () => row(second.id));
  context(row(second.id));
  await shot('trash', '回收站 · 还原与显式永久删除', '批量与生命周期');
  clickAction('erase');
  const confirm = get('.zb-erase-confirm');
  clickAction('cancel-erase', confirm);
  check(
    (await inTrash(second.id)) && !row(second.id).draggable && action('add-item').disabled,
    '永久删除二次确认可取消，回收站禁止编辑、入库和拖放',
    second.id,
  );
  context(row(second.id));
  clickAction('restore');
  await until(() => !second.deleted && count('user/@trash') === before, 'native restore');
  check(!(await inTrash(second.id)) && !row(second.id), '还原条目并恢复计数', {
    id: second.id,
    trash: before,
  });
  await navigate('group:70015', () => row(locked.id));
  select(locked.id);
  await until(
    () => info('title')?.textContent?.includes('Shared field research'),
    'readonly inspector',
  );
  context(row(locked.id));
  const disabled = ['note', 'attach', 'collection', 'trash', 'duplicate'].filter(
    (name) => action(name, get('.zb-item-menu')).disabled,
  );
  const canDrag = row(locked.id).draggable;
  check(
    disabled.length === 5 &&
      !canDrag &&
      !q('.zb-inspector input, .zb-inspector textarea, .zb-inspector select') &&
      action('add-item').disabled &&
      !locked.isEditable(),
    '真实只读群组禁用编辑、拖放、集合、删除和入库',
    { disabled, canDrag, libraryID: locked.libraryID },
  );
  await shot('readonly', '只读群组 · 写操作不可用', '批量与生命周期');
  key(doc.activeElement, 'Escape');
  await navigate(scopeID(child), () => !row(locked.id));
  clickAction('add-item');
  const identifier = get('.zb-add-pane input[name="identifier"]');
  input(identifier, '10.1038/171737a0');
  await shot('intake', '按标识符添加 / 新建空白条目', '批量与生命周期');
  const translators = {};
  for (const value of [identifier.value, 'arXiv:1706.03762', '9780306406157']) {
    const [parsed] = Zotero.Utilities.extractIdentifiers(value);
    const search = new Zotero.Translate.Search();
    search.setIdentifier(parsed);
    translators[Object.keys(parsed)[0]] = (await search.getTranslators()).map(
      (entry) => entry.label,
    );
  }
  check(
    ['DOI', 'arXiv', 'ISBN'].every((name) => translators[name]?.length),
    '离线核验 DOI、arXiv、ISBN 的 Zotero 原生翻译器匹配（不联网抓取）',
    translators,
  );
  clickAction('create-item');
  const blank = await until(async () => (await members(child.id))[0], 'blank item saved');
  await until(() => row(blank) && info('title')?.value === '', 'new item inspection');
  check(
    (await Zotero.Items.getAsync(blank)).isRegularItem() && count(scopeID(child)) === 1,
    '在指定集合新建空白条目并打开检查器',
    { itemID: blank, collectionID: child.id },
  );
  const book = await Zotero.Items.getAsync(blank);
  change(info('itemType'), String(Zotero.ItemTypes.getID('book')));
  await until(
    () => book.itemTypeID === Zotero.ItemTypes.getID('book') && info('title') && !info('issue'),
    'book type',
  );
  const title = 'Handbook of ecological methods';
  input(info('title'), title);
  key(info('title'), 'Enter');
  await until(() => row(blank)?.textContent.includes(title), 'book title saved');
  check(
    (await dbValue(blank, 'title')) === title,
    '空白条目切换图书类型并保存书名',
    book.itemTypeID,
  );
  context(row(blank));
  clickAction('duplicate');
  const copy = await until(
    async () => (await members(child.id)).find((id) => id !== blank),
    'duplicate',
  );
  await until(() => row(copy), 'duplicate row');
  check((await dbValue(copy, 'title')) === title, '创建副本保留元数据与所属集合', { blank, copy });
  context(row(copy));
  clickAction('trash');
  await until(() => count('user/@trash') === 1 && !row(copy), 'duplicate trashed');
  await navigate('user/@trash', () => row(copy));
  context(row(copy));
  clickAction('erase');
  await shot('confirm', '永久删除前的二次确认', '批量与生命周期');
  clickAction('confirm-erase');
  await until(() => count('user/@trash') === 0 && !row(copy), 'erase duplicate');
  check(
    !(await Zotero.DB.valueQueryAsync('SELECT COUNT(*) FROM items WHERE itemID=?', [copy])) &&
      (await dbValue(blank, 'title')) === title,
    '二次确认后仅永久删除回收站中的副本',
    { erased: copy, retained: blank },
  );
  await navigate(scopeID(child), () => row(blank));
  // Keep native recognition queued instead of sending a document to an online service.
  const offline = Services.io.offline;
  Services.io.offline = true;
  const transfer = new win.DataTransfer();
  transfer.mozSetDataAt('application/x-moz-file', Zotero.File.pathToFile('/article.pdf'), 0);
  const target = get('.zb-panel');
  drag(target, 'dragover', transfer);
  await frames();
  check(
    owner.Zotero_Tabs.selectedType === 'zoterobases' && !get('.zb-file-drop').hidden,
    '拖入 PDF 时保留 Bases 标签焦点和导入提示',
    owner.Zotero_Tabs.selectedType,
  );
  await shot('file-drop', '拖入本地 PDF · 保持当前分类', '批量与生命周期');
  drag(target, 'drop', transfer);
  const imported = await until(
    async () => (await members(child.id)).find((id) => id !== blank),
    'PDF file drop',
  );
  await until(() => row(imported) && count(scopeID(child)) === 2, 'standalone PDF visible');
  const pdf = await Zotero.Items.getAsync(imported);
  check(
    pdf.isAttachment() &&
      pdf.attachmentContentType === 'application/pdf' &&
      (await pdf.fileExists()),
    '本地 PDF 拖入当前集合并存储文件',
    { id: pdf.id, recognitionPreference: Zotero.Prefs.get('autoRecognizeFiles') },
  );
  const queue = Zotero.ProgressQueues.get('recognize');
  const queued = await until(
    () => queue.getRows().find((entry) => entry.id === pdf.id),
    'PDF recognition queue',
  );
  check(
    queued.status === Zotero.ProgressQueue.ROW_QUEUED,
    '导入的 PDF 进入原生元数据识别队列（离线）',
    queued.id,
  );
  queue.cancel();
  Services.io.offline = offline;
  context(line(scopeID(child)));
  get('.zb-collection-menu .zb-danger').click();
  get('.zb-collection-editor button[type="submit"]').click();
  await until(
    () => current(scopeID(project)) && !scope(scopeID(child)),
    'deleted child collection',
  );
  check(
    !(await inTrash(blank)) && !(await inTrash(imported)) && child.deleted,
    '只删集合，保留其中条目与文件',
    { collection: child.key, retained: [blank, imported] },
  );
  await navigate('user', () => row(first.id));
  select(first.id);
  await until(() => info('title')?.value === first.getField('title'), 'return to articles');
}

async function themeFlow({ first }) {
  const root = get('.zb-workspace');
  for (const appearance of ['classic', 'terminal', 'modern']) {
    const colors = [];
    for (const scheme of ['light', 'dark']) {
      Services.prefs.setIntPref('browser.theme.toolbar-theme', scheme === 'dark' ? 0 : 1);
      configure({ appearance });
      await until(
        () =>
          root.dataset.appearance === appearance &&
          win.matchMedia(`(prefers-color-scheme: ${scheme})`).matches,
        `appearance ${appearance}/${scheme}`,
      );
      await frames();
      const color = win.getComputedStyle(root).backgroundColor;
      colors.push(color);
      const widths = ['.zb-library', '.zb-panel', '.zb-inspector'].map(
        (node) => get(node).clientWidth,
      );
      check(
        widths.every((value) => value > 140) && (colors.length === 1 || colors[0] !== color),
        `${appearance} / ${scheme} 三栏实测`,
        { widths, color },
      );
      await shot(
        `${appearance}-${scheme}`,
        `${appearance[0].toUpperCase()}${appearance.slice(1)} · ${scheme === 'dark' ? '深色' : '浅色'}`,
        '主题对照',
      );
    }
  }
  const old = Zotero.Prefs.get('fontSize');
  const measure = () =>
    ['.zb-library', '.zb-inspector', '.zb-table-wrap'].map((selector) =>
      parseFloat(win.getComputedStyle(get(selector)).fontSize),
    );
  const before = measure();
  Zotero.Prefs.set('fontSize', '1.2');
  await until(() => measure()[0] > before[0], 'native fontSize');
  const after = measure();
  check(
    after.every((size, i) => size > before[i]),
    '原生字体缩放覆盖左右栏与表格',
    { before, after },
  );
  await shot('font-size', '原生 120% 字体缩放', '响应式布局');
  Zotero.Prefs.set('fontSize', old);
  Services.prefs.setIntPref('browser.theme.toolbar-theme', 1);
  configure({ appearance: 'modern' });
  await resize(940, 900);
  await until(() => get('.zb-shell-right').dataset.position === 'overlay', 'narrow overlay');
  const width = get('.zb-panel').clientWidth;
  check(
    get('.zb-shell-left').dataset.open === 'false' &&
      width >= get('.zb-shell').clientWidth - 2 &&
      info('title')?.value === first.getField('title'),
    '窄屏左栏收起，右侧抽屉不挤压表格',
    { center: width, window: win.innerWidth },
  );
  await shot('narrow', '窄窗口 · 右侧覆盖抽屉', '响应式布局');
  get('.zb-inspector-toggle').click();
  get('.zb-library-toggle').click();
  await until(() => get('.zb-shell-left').dataset.position === 'overlay', 'open library drawer');
  await shot('narrow-tree', '窄窗口 · 文库树抽屉', '响应式布局');
  get('.zb-library-toggle').click();
  await resize(1640, 1010);
  get('.zb-inspector-toggle').click();
  await frames();
  const left = get('.zb-left-grip');
  const right = get('.zb-right-grip');
  const previous = [get('.zb-library').clientWidth, get('.zb-inspector').clientWidth];
  key(left, 'ArrowRight');
  key(right, 'ArrowLeft');
  await frames();
  check(
    settings().shell.leftWidth > previous[0] && settings().shell.rightWidth > previous[1],
    '左右调宽并写入本机偏好',
    settings().shell,
  );
}

async function boardFlow({ first, second, methods }) {
  Zotero.Prefs.set(
    'extensions.zotero-bases.schema.v1',
    JSON.stringify([
      { key: 'Progress', type: 'single-select', options: ['Reading', 'Done'] },
      { key: 'Memo', type: 'text' },
    ]),
    true,
  );
  await until(() => info('property:Memo'), 'Extra editor');
  input(info('property:Memo'), 'Compare habitats');
  key(info('property:Memo'), 'Enter');
  await until(
    async () => (await dbValue(first.id, 'extra'))?.includes('Memo: Compare habitats'),
    'Extra commit',
  );
  const extra = await dbValue(first.id, 'extra');
  check(
    extra.includes('Citation Key: rivera2025') && extra.includes('Archive note: keep this line'),
    '自定义属性写回 Extra，保留其他行',
    extra,
  );
  const board = {
    ...plan.table,
    id: 'queue',
    name: 'Reading list',
    layout: 'board',
    board: {
      laneField: 'property:Progress',
      cardFields: ['creators', 'year', 'notesCount', 'attachmentsCount', 'tags', 'pdf'],
      hideEmptyLanes: false,
      collapsedLanes: [],
    },
  };
  const views = [plan.table, board];
  const setView = (active) =>
    Zotero.Prefs.set('extensions.zotero-bases.views.v1', JSON.stringify({ active, views }), true);
  setView('queue');
  const card = (id) => q(`.zb-board-card[data-item-id="${id}"]`);
  await until(() => card(first.id) && card(second.id), 'board cards');
  for (const id of [first.id, second.id]) get('.zb-card-select', card(id)).click();
  context(card(first.id));
  check(
    action('note', get('.zb-item-menu')).disabled &&
      !action('citation', get('.zb-item-menu')).disabled,
    '看板多选右键仅允许适用命令',
    get('.zb-native-bulk strong').textContent,
  );
  key(doc.activeElement, 'Escape');
  const transfer = new win.DataTransfer();
  drag(card(first.id), 'dragstart', transfer);
  drag(line(scopeID(methods)), 'dragover', transfer);
  await shot('board-drop', '看板多选 · 拖入集合', '批量与生命周期');
  drag(line(scopeID(methods)), 'drop', transfer);
  await until(
    () =>
      first.getCollections().includes(methods.id) && second.getCollections().includes(methods.id),
    'multi drag cards to collection',
  );
  const ids = await members(methods.id);
  check(
    ids.includes(first.id) &&
      ids.includes(second.id) &&
      (await dbValue(first.id, 'extra')) === extra,
    '看板多选拖放归类，不修改泳道字段',
    { items: [first.id, second.id], target: methods.id },
  );
  setView('articles');
  await until(() => !get('.zb-table-wrap').hidden && row(first.id), 'back to table');
}

async function notifierFlow() {
  const total = 1050;
  let start = win.performance.now();
  await Zotero.DB.executeTransaction(async () => {
    for (let i = 0; i < total; i++) {
      const paper = new Zotero.Item('journalArticle');
      paper.libraryID = Zotero.Libraries.userLibraryID;
      paper.setField('title', `Transect ${String(i + 1).padStart(4, '0')} · Field survey`);
      paper.setField('date', String(2010 + (i % 10)));
      await paper.save({ skipSelect: true });
    }
  });
  const seededMs = Math.round(win.performance.now() - start);
  await until(() => count('user') >= total, 'bulk external writes', 20000);
  const search = get('.zb-search input');
  key(get('.zb-table-wrap'), 'f', { ctrlKey: true });
  input(search, 'Transect');
  await until(
    () =>
      get('.zb-table-status').textContent.includes(String(total)) &&
      all('tr[data-item-id]').every((item) => item.textContent.includes('Transect')),
    'search results',
  );
  const scroll = get('.zb-table-wrap');
  const rendered = () => all('tr[data-item-id]');
  const framesMs = [];
  for (const top of [650, 1600, 4100, 8400, 12000, 15100, 15500, 16000]) {
    start = win.performance.now();
    scroll.scrollTop = top;
    await frames();
    framesMs.push(Math.round(win.performance.now() - start));
  }
  const visible = rendered().filter(
    (node) =>
      node.getBoundingClientRect().top >= scroll.getBoundingClientRect().top + 70 &&
      node.getBoundingClientRect().bottom < scroll.getBoundingClientRect().bottom,
  );
  const anchor = visible[0];
  const original = visible[4];
  const id = Number(original.dataset.itemId);
  const record = await Zotero.Items.getAsync(id);
  const before = {
    count: count('user'),
    scrollTop: scroll.scrollTop,
    search: search.value,
    anchor: anchor.dataset.itemId,
  };
  check(
    rendered().length < 100 && before.scrollTop > 15000 && anchor.textContent.includes('Transect'),
    '千条实库虚拟滚动',
    { matching: total, mounted: rendered().length, seededMs, twoFrameMs: framesMs },
  );
  select(id);
  await until(() => info('title')?.value === record.getField('title'), 'focus remote target');
  const title = record.getField('title') + ' revised';
  const extra = article(record.getField('title') + ' supplementary');
  start = win.performance.now();
  await extra.saveTx({ skipSelect: true });
  await until(() => row(extra.id) && count('user') === before.count + 1, 'notifier add');
  const addedMs = Math.round(win.performance.now() - start);
  check(row(extra.id).textContent.includes('supplementary'), '外部 API 新建论文，行与计数同步', {
    id: extra.id,
    from: before.count,
    to: count('user'),
    addedMs,
  });
  start = win.performance.now();
  record.setField('title', title);
  await record.saveTx({ skipSelect: true });
  await until(
    () => row(id)?.textContent.includes(title) && info('title')?.value === title,
    'notifier title and inspector',
  );
  const changedMs = Math.round(win.performance.now() - start);
  check(
    scroll.scrollTop === before.scrollTop &&
      search.value === before.search &&
      anchor.isConnected &&
      row(Number(before.anchor)) === anchor,
    '外部修改同步表格与检查器，保留滚动、搜索与未变化的行',
    {
      title,
      changedMs,
      scrollTop: scroll.scrollTop,
      search: search.value,
      mounted: rendered().length,
    },
  );
  await shot('notifier', '千条实库 · 搜索与滚动中的外部更新', '工作区');
  await extra.eraseTx();
  await until(() => !row(extra.id) && count('user') === before.count, 'external erase');
  check(
    scroll.scrollTop === before.scrollTop && search.value === before.search,
    '外部删除实时减计数，不重置搜索滚动',
    { count: count('user') },
  );
}

function externalListeners(plugin) {
  const service = Cc['@mozilla.org/eventlistenerservice;1'].getService(Ci.nsIEventListenerService);
  const listeners = [];
  const targets = new Set([owner, owner.document, owner.visualViewport]);
  if (!win.closed) for (const target of [win, doc, win.visualViewport]) targets.add(target);
  for (const target of targets) {
    if (!target) continue;
    for (const entry of service.getListenerInfoFor(target)) {
      const listener = entry.listenerObject;
      if (listener && Cu.getGlobalForObject(listener) === plugin)
        listeners.push(`${entry.type}:${listener.name || 'object'}`);
    }
  }
  return listeners;
}
async function cleanUp() {
  const addon = await AddonManager.getAddonByID(plan.productID);
  const plugin = Cu.getGlobalForObject(Zotero.ZoteroBases.api.open);
  const loaded = externalListeners(plugin);
  if (loaded.length < 3)
    throw new Error(`Cannot attribute workspace listener registrations: ${loaded}`);
  if (plan.mode === 'tab') {
    owner.Zotero_Tabs.close(owner.Zotero_Tabs.selectedID);
    await until(() => !roots().length, 'close tab');
    const closed = externalListeners(plugin);
    check(!closed.length, '关闭工作区标签后 DOM 和外部监听清零', {
      before: loaded,
      after: closed,
      roots: roots().length,
    });
    await Zotero.ZoteroBases.api.open({ window: owner, mode: 'tab' });
    await until(() => roots().length === 1 && count('user') > 1000, 'public API re-open');
    check(
      plan.phase2
        ? get('.zb-workspace').dataset.layout === 'gallery' && q('.zb-reading-card')
        : settings().shell.rightOpen &&
            get('.zb-inspector').getBoundingClientRect().width === settings().shell.rightWidth,
      plan.phase2 ? '外部 API 重开保持画廊布局' : '外部 API 重开保持侧栏状态和宽度',
      settings().shell,
    );
    const target = get(plan.phase2 ? '.zb-reading-card' : 'tr[data-item-id]');
    context(target);
    await frames();
  }
  const opened = externalListeners(plugin);
  await addon.disable();
  await until(() => !Zotero.ZoteroBases && (win.closed || !roots().length), 'plugin disabled');
  await wait(220);
  const remaining = externalListeners(plugin);
  const leaked = Zotero.Notifier.getLeakedObserverIDs().filter((id) =>
    id.startsWith('zotero-bases'),
  );
  check(
    !remaining.length &&
      !leaked.length &&
      !q('[data-zotero-bases],.zb-popover,.zb-page-cache-frame', owner.document) &&
      !addon.isActive,
    `${plan.mode} 停用：清理工作区、弹层、接口和监听`,
    { opened, remaining, leaked, roots: all('[data-zotero-bases]', owner.document).length },
  );
  const cache = `${Zotero.Profile.dir}/zotero-bases/page-cache-v1`;
  const retained = plan.phase2 ? (await IOUtils.getChildren(cache)).length : 0;
  await addon.uninstall();
  await until(async () => !(await AddonManager.getAddonByID(plan.productID)), 'uninstall XPI');
  if (plan.phase2) {
    await until(async () => !(await IOUtils.exists(cache)), 'remove thumbnails on uninstall');
    check(retained > 0, '停用保留首页缓存，卸载删除缓存目录', { retained, remaining: 0 });
  }
  await wait(200);
  check(
    !Zotero.ZoteroBases && !result.errors.length,
    `${plan.mode} 卸载：扩展注销且无插件控制台错误`,
    { errors: result.errors.length, api: !!Zotero.ZoteroBases },
  );
}

async function run() {
  await owner.ZoteroPane.loadedPromise;
  if (plan.ecosystem) {
    win = owner;
    doc = win.document;
    await globalThis.ecosystemAudit();
    return;
  }
  const popup = () =>
    Array.from(Services.wm.getEnumerator(null)).find(
      (view) => view.document.documentURI === 'chrome://zotero-bases/content/window.xhtml',
    );
  win = plan.mode === 'tab' ? owner : await until(popup, 'startup window', 12000);
  doc = win.document;
  await until(
    () => roots().length === 1 && scope('user'),
    'startup workspace and library tree',
    12000,
  );
  check(
    Zotero.version.startsWith('11.') &&
      (plan.mode === 'tab'
        ? owner.Zotero_Tabs.selectedType === 'zoterobases'
        : win !== owner && !q('[data-zotero-bases]', owner.document)),
    `Zotero 11 启动接管 · ${plan.mode}`,
    { version: Zotero.version, uri: doc.documentURI, tab: owner.Zotero_Tabs.selectedType },
  );
  await resize(1640, 1010);
  if (plan.exporting) {
    await globalThis.exportAudit();
    return;
  }
  if (plan.polish) {
    await globalThis.polishAudit();
    return;
  }
  if (plan.triage) {
    await globalThis.triageAudit();
    return;
  }
  if (plan.dual) {
    await globalThis.dualAudit();
    return;
  }
  if (plan.phase2) {
    await globalThis.phase2();
    if (plan.restart) await cleanUp();
    return;
  }
  if (plan.mode === 'window') {
    const item = article('Standalone workspace');
    await item.saveTx({ skipSelect: true });
    await until(() => row(item.id), 'window receives native updates');
    select(item.id);
    key(cell(item.id, 'title'), ' ');
    await until(() => info('title')?.value === item.getField('title'), 'space opens inspector');
    check(settings().shell.rightOpen, '独立窗口 Space 打开详情并联动原生数据', item.id);
    await shot('window', '启动后自动打开独立窗口', '响应式布局');
    await resize(670, 900);
    await until(() => get('.zb-shell-right').dataset.position === 'overlay', 'popup overlay');
    check(
      get('.zb-panel').clientWidth >= get('.zb-shell').clientWidth - 2 &&
        get('.zb-shell-left').dataset.open === 'false',
      '独立窗口窄屏抽屉',
      win.innerWidth,
    );
    await shot('window-narrow', '670 像素独立窗口 · 详情抽屉', '响应式布局');
  } else {
    const data = await seed();
    select(data.first.id);
    key(cell(data.first.id, 'title'), 'i');
    await until(() => info('title')?.value === data.first.getField('title'), 'I opens inspector');
    check(
      settings().shell.rightOpen && !all('.zb-inspector [data-field^="property:"]').length,
      '零自定义属性模式：I 打开检查器',
      settings().shell,
    );
    await shot('overview', '原生字段工作区 · 文库树、虚拟表格和检查器', '工作区');
    const child = await treeFlow(data);
    await editFlow(data);
    await lifecycleFlow(data, child);
    await themeFlow(data);
    await boardFlow(data);
    await notifierFlow();
  }
  await cleanUp();
}
