/* global AddonManager, Zotero, IOUtils, Cu, Cc, Ci, owner, win, doc, plan, result, check, until, frames, shot, get, q, all, context, clickAction, key, row, settings, info, report */
// Runs in a separate observer XPI, never in either application bundle. All writes
// to the index and all requests to launch comparison come from real Bases clicks.
globalThis.dualAudit = async function () {
  const tabs = owner.Zotero_Tabs;
  const basesID = tabs.selectedID;
  const neo = await AddonManager.getAddonByID(plan.neoID);
  const bases = await AddonManager.getAddonByID(plan.productID);
  const packageHash = (id) =>
    IOUtils.computeHexDigest(`${Zotero.Profile.dir}/extensions/${id}.xpi`, 'sha256');
  await until(() => Zotero.ZoteroNeo?.api && Zotero.ZoteroBases?.api, 'both public APIs');
  const manifest = await (
    await owner.fetch('chrome://zotero-neo-ui/content/engine/manifest.json')
  ).json();
  const packages = {
    bases: { version: bases.version, sha256: await packageHash(plan.productID) },
    neo: { version: neo.version, sha256: await packageHash(plan.neoID) },
    engine: manifest.engineVersion,
    api: Zotero.ZoteroNeo.api.version,
  };
  check(
    neo.isActive &&
      bases.isActive &&
      packages.bases.version === plan.basesVersion &&
      packages.neo.version === '1.0.0' &&
      packages.engine === '4.3.0' &&
      packages.bases.sha256 === plan.sha256 &&
      packages.neo.sha256 === plan.neoHash,
    '全新 Profile：核验两个已加载 XPI 的版本、字节摘要及内置引擎',
    packages,
  );
  const lifetime = globalThis.dualLifetime();
  const h = {
    tabs,
    basesID,
    track: lifetime.track,
    workers: lifetime.workers,
    papers: [],
    async showBases() {
      tabs.select(basesID);
      await until(
        () => tabs.selectedID === basesID && q('.zb-workspace')?.clientWidth,
        'show original Bases tab',
      );
      await frames();
    },
    // Collect independent failures to diagnose the original pair in a single
    // cold run. Any finding rejects the entire audit before publication.
    expect(ok, name, evidence) {
      if (ok) check(ok, name, evidence);
      else {
        (result.issues ??= []).push({ name, evidence });
        Zotero.debug(`Dual acceptance failure: ${name}: ${JSON.stringify(evidence)}`);
      }
    },
    async layout(name) {
      if (get('.zb-workspace').dataset.layout !== name) {
        get('button[aria-haspopup="dialog"][title="View actions"]').click();
        get(`[data-layout-choice="${name}"]`).click();
      }
      await until(
        () =>
          get('.zb-workspace').dataset.layout === name &&
          q(name === 'table' ? 'tr[data-item-id]' : '.zb-reading-card'),
        `activate ${name}`,
      );
      await frames();
    },
    press: nativeKeys(),
  };
  try {
    await exercise(h, neo);
    await report();
    await lifetime.finish();
  } finally {
    lifetime.dispose();
  }

  function nativeKeys() {
    const tip = Cc['@mozilla.org/text-input-processor;1'].createInstance(Ci.nsITextInputProcessor);
    return (name, ctrl = false) => {
      if (!tip.beginInputTransactionForTests(owner)) throw new Error('Native keyboard unavailable');
      const [code, keyCode] = {
        ' ': ['Space', 32],
        Escape: ['Escape', 27],
        Enter: ['Enter', 13],
        ArrowDown: ['ArrowDown', 40],
        ArrowUp: ['ArrowUp', 38],
      }[name] ?? [
        /^\d$/u.test(name) ? `Digit${name}` : `Key${name.toUpperCase()}`,
        name.toUpperCase().charCodeAt(0),
      ];
      const modifier = new owner.KeyboardEvent('', {
        key: 'Control',
        code: 'ControlLeft',
        keyCode: 17,
      });
      if (ctrl) tip.keydown(modifier);
      const event = new owner.KeyboardEvent('', { key: name, code, keyCode, ctrlKey: ctrl });
      tip.keydown(event);
      tip.keyup(event);
      if (ctrl) tip.keyup(modifier);
    };
  }

  async function importPapers() {
    const metadata = [
      ['基于积分形式的湍流边界层壁面摩擦速度预测方法', 'Xiang', 'Meng', '2025', '力学学报'],
      [
        'Assessment of hematologic indices and their correlation to hemoglobin A1c among Bosnian children with type 1 diabetes mellitus and their healthy peers',
        'Suzana',
        'Tihić Kapidžić',
        '2021',
        'J Med Biochem',
      ],
    ];
    for (const [i, source] of plan.files.entries()) {
      const [title, firstName, lastName, date, publicationTitle] = metadata[i];
      const parent = new Zotero.Item('journalArticle');
      parent.libraryID = Zotero.Libraries.userLibraryID;
      parent.setField('title', `${source.name} · ${title}`);
      parent.setField('date', date);
      parent.setField('publicationTitle', publicationTitle);
      parent.setCreators([{ firstName, lastName, creatorType: 'author' }]);
      parent.addTag('Reading list');
      await parent.saveTx({ skipSelect: true });
      const pdf = await Zotero.Attachments.importFromFile({
        file: `/run/${source.name}.pdf`,
        parentItemID: parent.id,
        title: 'Full Text PDF',
        saveOptions: { skipSelect: true },
      });
      const hash = await IOUtils.computeHexDigest(await pdf.getFilePathAsync(), 'sha256');
      const index = `${Zotero.Profile.dir}/zotero-neo/paper-workbench/${hash}/index.${hash}.json`;
      check(
        hash === source.hash && !(await IOUtils.exists(index)),
        `${source.name}：原 PDF 导入，索引不存在`,
        { hash, parent: parent.key, attachment: pdf.key },
      );
      h.papers.push({ ...source, parent, pdf, index });
    }
    await until(() => h.papers.every((p) => row(p.parent.id)), 'both imported papers in Bases');
    await h.layout('digest');
  }

  function card(paper) {
    return q(`.zb-reading-card[data-item-id="${paper.parent.id}"]`);
  }
  function chooseBoth(selected) {
    for (const paper of h.papers) {
      const box = get('.zb-reading-select', card(paper));
      if (box.checked !== selected) box.click();
    }
  }
  function dismiss() {
    if (q('.zb-item-menu')) key(doc.activeElement, 'Escape');
  }
  async function discovery(addon) {
    const first = h.papers[0];
    const state = () => ({
      bulk: all('.zb-floating [data-action^="neo-"]')
        .filter((node) => node.getClientRects().length)
        .map((node) => node.dataset.action),
      menu: all('.zb-item-menu [data-action^="neo"]')
        .filter((node) => node.getClientRects().length)
        .map((node) => node.dataset.action),
    });
    const both = ({ bulk, menu }) =>
      bulk.join() === 'neo-index,neo-compare' && menu.join() === 'neoIndex,neoCompare';
    chooseBoth(true);
    context(card(first));
    await frames();
    check(both(state()), '摘要流：右键和浮动条均自动发现 Neo 两项操作', state());
    h.track('Bases UI', get('.zb-workspace'), get('.zb-floating'), get('.zb-item-menu'));
    await shot('bases-send', 'Bases 多选两篇 · 右键菜单与浮动条', '双插件发现');
    await addon.disable();
    await until(() => !Zotero.ZoteroNeo && !Zotero.Neo && !addon.isActive, 'Neo disabled');
    await frames();
    const off = state();
    h.expect(!off.menu.length && !off.bulk.length, '禁用 Neo 后已打开的两处入口自动消失', off);
    dismiss();
    context(card(first));
    await frames();
    const hidden = state();
    h.expect(!hidden.menu.length && !hidden.bulk.length, 'Neo 停用期间重新右键无入口', hidden);
    await shot('neo-off', '仅停用 Neo · 保留原有多选', '双插件发现');
    await addon.enable();
    await until(() => Zotero.ZoteroNeo?.api && addon.isActive, 'Neo enabled');
    h.track('Neo active', Zotero.ZoteroNeo, Zotero.ZoteroNeo.api);
    await frames();
    const on = state();
    h.expect(both(on), '重启用 Neo：不改动选择，菜单及浮动条原位恢复', on);
    dismiss();
    // Deliberately repeat the user selection for the outbound request.
    chooseBoth(false);
    chooseBoth(true);
    await frames();
  }

  async function batch() {
    const log = [];
    const timeline = [];
    const telemetry = (line) => {
      const stats = line.match(/Neo: paper scan (\{[^\n]+\})/u);
      // Gecko can retain a closing raster worker in its debugger registry.
      // Measure scan boundaries with Neo's actual launch and PDF teardown events.
      if (line.includes('Neo: paper worker ')) timeline.push('start');
      if (stats) {
        const scan = JSON.parse(stats[1]);
        log.push(scan);
        if (scan.pdfDisposed) timeline.push('disposed');
      }
    };
    const api = Zotero.ZoteroNeo.api;
    const keys = Cu.cloneInto(
      h.papers.map((p) => p.pdf.key),
      api,
    );
    const before = await api.getIndexSummary(keys);
    check(
      h.papers.every((p) => before[p.pdf.key]?.indexed === false),
      '两个附件的公开索引摘要均为冷状态',
      before,
    );
    Zotero.Debug.addListener(telemetry);
    const start = Date.now();
    const bar = () => q('[data-neo-paper-batch]');
    const progress = [];
    const observe = () => {
      const current = bar()?.dataset;
      if (!current || current.state !== 'running' || !Number(current.page)) return;
      const page = `${current.position}:${current.page}`;
      if (progress.at(-1) !== page) progress.push(page);
    };
    const observer = new win.MutationObserver(observe);
    try {
      clickAction('neo-index', get('.zb-floating'));
      await until(
        () => h.workers().inferenceWorkers || get('.zb-status').dataset.error === 'true',
        'live WASM session from Bases',
        30000,
      );
      if (!h.workers().inferenceWorkers)
        throw new Error(`Neo enqueue: ${get('.zb-status').textContent}`);
      if (bar()) {
        h.track('Neo batch footer', bar(), ...bar().querySelectorAll('button'));
        observer.observe(bar(), {
          attributes: true,
          attributeFilter: ['data-position', 'data-page', 'data-state'],
        });
        observe();
        for (const i of [1, 2]) {
          await until(
            () =>
              (Number(bar()?.dataset.position) === i && Number(bar().dataset.page) >= 2) ||
              Number(bar()?.dataset.failed) > 0,
            `index PDF ${i}`,
            90000,
          );
          const data = { ...bar().dataset };
          check(
            data.state === 'running' &&
              !Number(data.failed) &&
              Number(data.total) === 2 &&
              bar().getClientRects().length &&
              Number(data.page) < Number(data.pages),
            `Neo 实时进度 · 第 ${i} 篇`,
            data,
          );
          await shot(`batch-${i}`, `Engine 4.3.0 · 第 ${i} 篇实时索引`, '串行索引');
        }
      }
      await until(
        () => log.length === 2 && !h.workers().active.length,
        'cold WASM indexes and worker teardown',
        160000,
      );
      if (bar()) await until(() => bar().dataset.state === 'completed', 'batch completion');
    } finally {
      observer.disconnect();
      Zotero.Debug.removeListener(telemetry);
    }
    const workers = h.workers();
    result.batch = {
      startedAt: start,
      elapsedMs: Date.now() - start,
      workers,
      log,
      progress,
      timeline,
    };
    const expected = log.flatMap((s, i) =>
      Array.from({ length: s.pageCount }, (_, j) => `${i + 1}:${j + 1}`),
    );
    h.expect(
      bar()?.dataset.indexed === '2' &&
        bar().dataset.failed === '0' &&
        progress.join() === expected.join(),
      'Neo 显示串行索引 26 页及两篇完成状态',
      { progress, footer: bar()?.innerText },
    );
    check(
      workers.inferenceWorkers === 1 &&
        workers.maxSessions === 1 &&
        workers.started === 2 &&
        workers.pdfWorkers === 2 &&
        workers.peakPDFWorkers === 1 &&
        timeline.join() === 'start,disposed,start,disposed' &&
        !workers.active.length &&
        log[0].sessionId &&
        log[0].sessionId === log[1].sessionId &&
        h.papers.every((p) =>
          log.some((s) => s.docHash === p.hash && s.pageCount === p.pages && s.pdfDisposed),
        ),
      '两个文档共享一个真实 WASM Session，串行执行并释放 PDF',
      { workers, timeline, session: log[0].sessionId, ms: result.batch.elapsedMs },
    );
    const after = await api.getIndexSummary(keys);
    let total = 0;
    for (const [i, p] of h.papers.entries()) {
      const index = await IOUtils.readJSON(p.index);
      const summary = after[p.pdf.key];
      const counts = ['figure', 'table', 'equation'].map(
        (kind) => index.items.filter((item) => item.kind === kind).length,
      );
      check(
        index.engineVersion === '4.3.0' &&
          index.docHash === p.hash &&
          index.pages.length === p.pages &&
          counts.join() === (i ? '0,7,0' : '6,7,18') &&
          summary.indexed &&
          summary.engineVersion === '4.3.0' &&
          counts.join() === [summary.figureCount, summary.tableCount, summary.equationCount].join(),
        `${p.name}：磁盘索引、PDF 与 Neo API 一致`,
        { pages: index.pages.length, ...summary },
      );
      p.items = index.items;
      total += index.items.length;
    }
    const notes = h.papers[1].items
      .filter((item) => item.kind === 'table')
      .map((item) => item.footnoteText.length);
    check(
      total === 38 && notes.join() === '457,537,508,108,446,734,742',
      '38 个条目，paper-04 七条表注完整',
      { total, notes },
    );
    if (bar()) {
      await shot('batch-done', '两篇索引均完成 · 无跳过、无失败', '串行索引');
      get('[data-neo-paper-batch-action="close"]').click();
      await until(() => !bar(), 'close Neo batch');
    }
    await report();
  }

  async function comparison() {
    chooseBoth(false);
    chooseBoth(true);
    context(card(h.papers[0]));
    clickAction('neoCompare', get('.zb-item-menu'));
    await until(() => tabs.selectedType === 'neo-visuals', 'comparison directly from Bases', 15000);
    const id = tabs.selectedID;
    const lib = await until(
      () =>
        doc
          .getElementById(id)
          ?.querySelector('browser')
          ?.contentDocument?.querySelector('#neo-compare-tab[aria-selected="true"]')?.ownerDocument,
      'Neo opened comparison tab',
      20000,
    );
    const selector = 'td[data-comparison-item][data-comparison-paper]';
    await until(() => all(selector, lib).length === 38, '38 matrix cells', 20000);
    const columns = all('th.comparison-paper[data-comparison-paper]', lib).map(
      (th) => th.dataset.comparisonPaper,
    );
    const cell = (p, item) =>
      q(`td[data-comparison-paper$=":${p.hash}"][data-comparison-item="${item}"]`, lib);
    const normalize = (text) => text.replace(/\s+/gu, '');
    const indexed = h.papers.every(
      (p) =>
        columns.some((c) => c.endsWith(`:${p.hash}`)) &&
        p.items.every((item) => cell(p, item.id)?.dataset.kind === item.kind),
    );
    const notes = h.papers[1].items.filter(
      (item) =>
        item.kind === 'table' &&
        normalize(
          cell(h.papers[1], item.id)?.querySelector('[data-comparison-table-notes]')?.textContent ||
            '',
        ).includes(normalize(item.footnoteText)),
    );
    const equations = all('td[data-kind="equation"]', lib).length;
    check(
      indexed && columns.length === 2 && equations === 18 && notes.length === 7,
      '右键直达对比矩阵：逐项核对来源、类型、公式及完整表注',
      { columns, cells: all(selector, lib).length, equations, tableNotes: notes.length },
    );
    h.track('Neo comparison', lib, get('#neo-compare-tab', lib), ...all(selector, lib));
    const focus = cell(h.papers[1], 'tab-1');
    focus.scrollIntoView({ block: 'center', behavior: 'instant' });
    await until(
      () => h.papers.every((p) => cell(p, 'tab-1').querySelector('img')?.naturalWidth),
      'both live matrix previews',
      20000,
    );
    await shot('matrix', '对比矩阵 · 两篇论文的表 1', '跨论文对比');
    const equation = cell(
      h.papers[0],
      h.papers[0].items.find((item) => item.kind === 'equation').id,
    );
    equation.scrollIntoView({ block: 'center', behavior: 'instant' });
    await until(() => q('img', equation)?.naturalWidth, 'matrix formula preview', 15000);
    await shot('equations', '公式预览 · 来源与原始编号', '跨论文对比');
    await h.showBases();
    chooseBoth(false);
    return id;
  }

  async function basics() {
    const first = h.papers[0];
    const focus = () => card(first).focus({ preventScroll: true });
    focus();
    h.press('k', true);
    await until(() => doc.activeElement === q('.zb-command-input'), 'Ctrl+K command panel');
    await shot('commands', 'Ctrl+K · 仅唤起 Bases 命令面板', '快捷键共存');
    h.press('Escape');
    await until(() => !q('.zb-command-input'), 'dismiss palette');
    focus();
    h.press(' ');
    await until(
      () => info('title')?.value === first.parent.getField('title'),
      'Space opens inspector',
    );
    focus();
    h.press(' ');
    await until(() => !settings().shell.rightOpen, 'Space closes inspector');
    const ratings = [];
    for (let n = 1; n <= 5; n++) {
      focus();
      h.press(String(n));
      const tag = '★'.repeat(n);
      await until(
        () =>
          first.parent.hasTag(tag) &&
          q(`[data-reading-action="rate-${n}"][aria-pressed="true"]`, card(first)),
        `rating ${n}`,
      );
      ratings.push(tag);
    }
    check(
      tabs.selectedID === basesID && !q('.zb-command-input') && !h.papers[1].parent.hasTag('★★★★★'),
      'Bases：Ctrl+K、Space、1–5 只作用于所选论文',
      ratings,
    );
    focus();
    h.press('o');
    await until(
      () => {
        const reader = Zotero.Reader.getByTabID(tabs.selectedID);
        const frame = reader?._internalReader?._primaryView?._iframeWindow;
        return (
          reader?.itemID === first.pdf.id &&
          frame?.PDFViewerApplication?.pdfDocument &&
          q('#neo-paper-workbench', frame.document)
        );
      },
      'O opens paper-06 and mounts Neo',
      25000,
    );
    check(
      tabs._tabs.some((t) => t.id === basesID),
      'O 打开 paper-06，原 Bases 标签页继续存在',
      first.pdf.key,
    );
  }

  async function exercise(ctx, addon) {
    await importPapers();
    await discovery(addon);
    await batch();
    const libraryID = await comparison();
    await basics();
    const notes = globalThis.dualNotes(ctx);
    Object.assign(ctx, notes);
    await globalThis.dualReader(ctx);
    await notes.review(libraryID);
    check(!result.errors.length, '双插件运行期间控制台无异常', result.errors);
  }
};
