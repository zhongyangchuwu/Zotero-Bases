/* global AddonManager, Zotero, Services, Components, IOUtils, Cc, Ci, Cu, owner, doc, plan, result, check, until, frames, wait, shot, q, get, all, input, line, current, row, clickAction, report, resize, sendProbeMouse */
// The driver runs only after the local Gecko RDP parent-process handshake. Its
// extensions, library, readers and XUL windows are the ones Zotero actually uses.
globalThis.ecosystemAudit = async function () {
  const tabs = owner.Zotero_Tabs;
  const apiHost = () => Zotero.ZoteroNeo?.host;
  const capabilityIDs = ['figures.index', 'reader.selection', 'bases.workspace'];
  const topic = 'zotero-neo-host-changed';
  const events = (result.ecosystem = []);
  const addons = {};
  const ids = { bases: plan.productID, neo: plan.neoID };
  const packageHash = (id) =>
    IOUtils.computeHexDigest(`${Zotero.Profile.dir}/extensions/${id}.xpi`, 'sha256');
  const snapshot = (host) => capabilityIDs.filter((id) => host?.getCapability(id, 1));
  const native = (value) => value && Cu.waiveXrays(value);
  const visible = (node) => !!node?.getClientRects().length;
  const libraryTab = 'zotero-pane';
  const workspaceTab = () => tabs._tabs.find(({ type }) => type === 'zoterobases');
  const selectedReader = () => Zotero.Reader.getByTabID(tabs.selectedID);
  const keyInput = Cc['@mozilla.org/text-input-processor;1'].createInstance(
    Ci.nsITextInputProcessor,
  );
  let generation = 0;
  let basesRegistration;

  const weak = [];
  const seen = new WeakSet();
  const realms = new WeakSet();
  const listenerService = Cc['@mozilla.org/eventlistenerservice;1'].getService(
    Ci.nsIEventListenerService,
  );
  const registry = Cc['@mozilla.org/dom/workers/workerdebuggermanager;1'].getService(
    Ci.nsIWorkerDebuggerManager,
  );
  const activeWorkers = new Map();
  const workerStarts = {};
  const workerListener = {
    onRegister(worker) {
      if (!ownsWorker(worker)) return;
      activeWorkers.set(worker.id, worker.url);
      workerStarts[worker.url] = (workerStarts[worker.url] ?? 0) + 1;
    },
    onUnregister(worker) {
      activeWorkers.delete(worker.id);
    },
  };

  function ownsWorker(worker) {
    return (
      /zotero-neo-ui|zotero-bases/iu.test(worker.url) ||
      (worker.url === 'resource://zotero/reader/pdf/build/pdf.worker.mjs' &&
        (activeWorkers.has(worker.id) ||
          worker.window?.frameElement?.matches('.zb-page-cache-frame')))
    );
  }

  function track(label, ...values) {
    for (const value of values) {
      if (!value || Cu.isDeadWrapper(value)) continue;
      const object = native(value);
      if (seen.has(object)) continue;
      seen.add(object);
      weak.push({ label, ref: new WeakRef(object) });
    }
  }

  function listenerResidue() {
    const listeners = [];
    for (const target of [owner, doc, owner.visualViewport, ...all('*')]) {
      if (!target) continue;
      for (const { listenerObject, type } of listenerService.getListenerInfoFor(target)) {
        if (!listenerObject) continue;
        const label = `${target.id || target.localName || 'window'}:${type}`;
        if (
          Cu.isDeadWrapper(listenerObject) ||
          realms.has(native(Cu.getGlobalForObject(listenerObject)))
        ) {
          listeners.push(label);
          continue;
        }
        const fn =
          typeof listenerObject === 'function' ? listenerObject : listenerObject.handleEvent;
        if (
          typeof fn !== 'function' ||
          Function.prototype.toString.call(fn).endsWith('{ [native code] }')
        )
          continue;
        try {
          const { filename } = Cu.getFunctionSourceLocation(fn);
          if (/zotero-(?:bases|neo)|paper-workbench\.js|visual-library\.js/iu.test(filename ?? ''))
            listeners.push(`${label}:${filename}`);
        } catch (error) {
          // Gecko can expose a wrapper without a debuggable script location.
          if (
            error.result !== Components.results.NS_ERROR_ILLEGAL_VALUE &&
            error.result !== Components.results.NS_ERROR_FAILURE
          )
            throw error;
        }
      }
    }
    return listeners;
  }

  async function retainedObjects() {
    for (let i = 0; i < 3; i++) {
      await wait(50);
      Cu.forceGC();
      Cu.forceCC();
    }
    await wait(50);
    return weak.flatMap(({ label, ref }) => {
      const value = ref.deref();
      return value && !Cu.isDeadWrapper(value) ? [label] : [];
    });
  }

  function press(key, { ctrl = false, shift = key === ':' } = {}) {
    if (!keyInput.beginInputTransactionForTests(owner))
      throw new Error('Native keyboard unavailable');
    const [code, keyCode] = {
      ' ': ['Space', 32],
      ':': ['Semicolon', 59],
      ';': ['Semicolon', 59],
      Enter: ['Enter', 13],
      Escape: ['Escape', 27],
    }[key] ?? [`Key${key.toUpperCase()}`, key.toUpperCase().charCodeAt(0)];
    const modifiers = [
      ...(ctrl ? [{ key: 'Control', code: 'ControlLeft', keyCode: 17 }] : []),
      ...(shift ? [{ key: 'Shift', code: 'ShiftLeft', keyCode: 16 }] : []),
    ].map((modifier) => new owner.KeyboardEvent('', modifier));
    for (const modifier of modifiers) keyInput.keydown(modifier);
    const event = new owner.KeyboardEvent('', {
      key,
      code,
      keyCode,
      ctrlKey: ctrl,
      shiftKey: shift,
    });
    try {
      keyInput.keydown(event);
      keyInput.keyup(event);
    } finally {
      for (const modifier of modifiers.reverse()) keyInput.keyup(modifier);
    }
  }

  const observe = (_subject, _topic, kind) => {
    const host = apiHost();
    if (kind === 'ready' && host) {
      const run = ++generation;
      events.push({ kind: 'host-ready', generation: run, capabilities: snapshot(host) });
      for (const id of capabilityIDs) {
        host.onCapabilityChange(id, ({ kind, capability }) => {
          events.push({
            kind,
            generation: run,
            id: capability.id,
            version: capability.version,
            providerId: capability.providerId,
            instanceId: capability.instanceId,
            remaining: snapshot(host),
          });
        });
      }
    } else if (kind === 'retired') {
      events.push({
        kind: 'host-retired',
        generation,
        capabilities: snapshot(host),
        published: !!host,
      });
    }
  };

  function capabilities() {
    const host = apiHost();
    const methods = {
      'figures.index': ['enqueueBatchIndex', 'openComparison'],
      'reader.selection': ['getSelection', 'registerSelectionAction'],
      'bases.workspace': ['open'],
    };
    return capabilityIDs.map((id) => {
      const cap = host?.getCapability(id, 1);
      check(
        cap?.id === id &&
          cap.version === 1 &&
          !!cap.instanceId &&
          methods[id].every((method) => typeof cap.api?.[method] === 'function') &&
          cap.providerId === (id === 'bases.workspace' ? ids.bases : ids.neo) &&
          host.getCapability(id, 2) === undefined,
        `${id} publishes only its v1 capability`,
      );
      return { id, providerId: cap.providerId, instanceId: cap.instanceId };
    });
  }

  async function install(name) {
    const installation = await AddonManager.getInstallForFile(
      Zotero.File.pathToFile(`/run/${name}.xpi`),
    );
    await installation.install();
    addons[name] = await AddonManager.getAddonByID(ids[name]);
    await active(name);
    const evidence = {
      id: ids[name],
      version: addons[name].version,
      sha256: await packageHash(ids[name]),
    };
    check(
      evidence.sha256 === (name === 'bases' ? plan.sha256 : plan.neoHash) &&
        (name !== 'bases' || evidence.version === plan.basesVersion),
      `${name} installed the exact staged production XPI`,
      evidence,
    );
    (result.packages ??= {})[name] = evidence;
  }

  async function active(name) {
    const api = await until(
      () => addons[name]?.isActive && (name === 'neo' ? apiHost() : Zotero.ZoteroBases?.api),
      `${name} active`,
      12000,
    );
    const namespace = name === 'neo' ? Zotero.ZoteroNeo : Zotero.ZoteroBases;
    const fn = name === 'neo' ? Zotero.Neo.openSettings : api.open;
    const instance = name === 'neo' ? generation : addons[name].version;
    track(`${name} ${instance} namespace`, namespace);
    track(`${name} ${instance} API`, namespace.api);
    if (name === 'neo') {
      track(`Neo ${instance} compatibility API`, Zotero.Neo);
      track(`Neo ${instance} host`, api);
      track(`Neo ${instance} slots`, api.reader, api.jump);
    }
    realms.add(native(Cu.getGlobalForObject(fn)));
  }

  async function showLibrary() {
    tabs.select(libraryTab);
    await until(() => tabs.selectedType === 'library', 'native Library tab');
    await frames();
    // The welcome page has no focusable Items table. Use the visible Collections
    // tree after Zotero's tab-selection callback has restored native focus.
    const tree = owner.ZoteroPane.collectionsView.tree._topDiv;
    tree.focus();
    await until(() => doc.activeElement === tree, 'Collections tree owns the next command');
  }

  async function showBases() {
    const tab = workspaceTab();
    if (tab) tabs.select(tab.id);
    else await Zotero.ZoteroBases.api.open({ window: owner, mode: 'tab' });
    await until(
      () => tabs.selectedType === 'zoterobases' && visible(q('.zb-workspace')),
      'Bases workspace',
    );
    await frames();
  }

  async function basesPalette(claimed) {
    await showBases();
    const tab = tabs.selectedID;
    const previous = q('.zb-command-input');
    check(!previous, 'Bases command palette begins closed');
    get('.zb-workspace button:not([disabled])').focus();
    check(
      !!apiHost()?.isBindingClaimed('bases.commands', owner) === claimed,
      `Bases Ctrl+K ${claimed ? 'claimed by Neo' : 'belongs to Bases alone'}`,
    );
    press('k', { ctrl: true });
    await until(
      () => doc.activeElement === q('.zb-command-input'),
      'trusted Ctrl+K opens the Bases palette',
    );
    track('Bases workspace and palette', q('.zb-workspace'), q('.zb-command-input'));
    check(
      all('.zb-command-input').length === 1 && tabs.selectedID === tab,
      'Ctrl+K opens one palette in the same workspace',
    );
    press('Escape');
    await until(() => !q('.zb-command-input'), 'close Bases command palette with Escape');
  }

  async function neoPalette(present, launch = false) {
    await showLibrary();
    press(':');
    const query = await until(
      () => q('[data-picker-scope="commands"] .picker-query'),
      'Neo command palette from native Library key',
    );
    input(query, 'Zotero Bases');
    const rows = () => all('[data-picker-scope="commands"] [data-zv-picker-row]');
    const title = 'Open Zotero Bases';
    const named = () => rows().filter((node) => node.textContent.includes(title));
    const external = () => named().filter((node) => node.textContent.includes('Plugins'));
    if (present)
      await until(() => external().length === 1, 'registered Bases command in Neo palette');
    else {
      await until(
        () => q('[data-picker-scope="commands"] .picker-count')?.textContent.startsWith('0/'),
        'Neo palette completed the Bases search after retirement',
      );
    }
    check(
      external().length === Number(present) && named().length === Number(present),
      'Neo palette lists one live plugin command and no retired one',
      named().map((node) => node.textContent),
    );
    if (launch) {
      await until(
        () => external()[0]?.getAttribute('aria-selected') === 'true',
        'Bases is the selected Neo command',
      );
      press('Enter');
      await until(
        () => tabs.selectedType === 'zoterobases' && visible(q('.zb-workspace')),
        'Neo palette executed Bases open',
      );
    } else {
      press('Escape');
      await until(() => !q('[data-picker-scope="commands"]'), 'close Neo palette');
    }
  }

  async function disable(name) {
    const from = events.length;
    await addons[name].disable();
    await until(() => !addons[name].isActive, `${name} disabled`);
    const changes = events.slice(from);
    if (name === 'neo') {
      const last = changes.at(-1);
      const retired = changes.slice(0, -1).filter(({ kind }) => kind === 'retired');
      const expected = basesRegistration ? capabilityIDs : capabilityIDs.slice(0, 2);
      check(
        !Zotero.Neo &&
          !Zotero.ZoteroNeo &&
          last?.kind === 'host-retired' &&
          !last.published &&
          expected.length === retired.length &&
          expected.every((id) =>
            retired.some((event) => event.id === id && !event.remaining.length),
          ),
        'Neo withdraws every capability before announcing host retirement',
        changes,
      );
    } else {
      await until(
        () => !Zotero.ZoteroBases && !workspaceTab() && !q('[data-zotero-bases]'),
        'Bases workspace and API gone',
      );
      check(
        !apiHost()?.getCapability('bases.workspace', 1) &&
          (!apiHost() ||
            changes.some(
              ({ id, kind, instanceId }) =>
                id === 'bases.workspace' && kind === 'retired' && instanceId === basesRegistration,
            )),
        'Bases withdraws its workspace capability, command and UI without removing Neo',
        changes,
      );
      basesRegistration = undefined;
    }
  }

  async function markBoth() {
    await until(
      () => apiHost()?.getCapability('bases.workspace', 1),
      'Bases publishes its v1 capability',
    );
    const capabilitiesNow = capabilities();
    basesRegistration = capabilitiesNow[2].instanceId;
    check(
      events.some(
        ({ kind, generation: run, id, instanceId }) =>
          kind === 'ready' &&
          run === generation &&
          id === 'bases.workspace' &&
          instanceId === basesRegistration,
      ) ||
        events.some(
          ({ kind, generation: run, capabilities: ready }) =>
            kind === 'host-ready' && run === generation && ready.includes('bases.workspace'),
        ),
      'Bases registration is observable in the current Neo generation',
      { generation, capabilities: capabilitiesNow },
    );
  }

  async function lifecycle() {
    const first = plan.ecosystem === 'bases-first' ? 'bases' : 'neo';
    const second = first === 'bases' ? 'neo' : 'bases';
    await install(first);
    check(
      !(await AddonManager.getAddonByID(ids[second])),
      `${first} independently started before ${second}`,
    );
    if (first === 'bases') await basesPalette(false);
    else {
      check(
        snapshot(apiHost()).join() === 'figures.index,reader.selection',
        'Neo independently publishes its own two capabilities',
      );
      await neoPalette(false);
    }
    await install(second);
    await markBoth();
    await neoPalette(true, true);
    await basesPalette(true);
    await rebindWorkspace();
    const original = basesRegistration;
    await disable('bases');
    await neoPalette(false);
    await addons.bases.enable();
    await active('bases');
    await markBoth();
    check(basesRegistration !== original, 'Bases re-enable has a fresh provider instance');
    await neoPalette(true, true);
    const tab = tabs.selectedID;
    await disable('neo');
    check(tabs.selectedID === tab, 'Neo retirement does not remount or switch Bases');
    await basesPalette(false);
    await addons.neo.enable();
    await active('neo');
    await markBoth();
    await basesPalette(true);
  }

  async function rebindWorkspace() {
    const key = 'extensions.zotero-neo.commands.bindings';
    const host = apiHost();
    const claimed = () => host.isBindingClaimed('bases.commands', owner);
    const handovers = [];
    const release = host.onHandoverChange(() => handovers.push(claimed()));
    try {
      Services.prefs.setStringPref(key, JSON.stringify({ 'bases.commands': null }));
      await until(() => !claimed() && handovers.includes(false), 'Neo releases an unbound key');
      await basesPalette(false);
      Services.prefs.clearUserPref(key);
      await until(() => claimed() && handovers.at(-1), 'Neo reclaims the restored default');
      await basesPalette(true);
      check(
        handovers.indexOf(false) >= 0 && handovers.lastIndexOf(true) > handovers.indexOf(false),
        'Ctrl+K works exactly once on both sides of an explicit unbind and rebind',
        handovers,
      );
    } finally {
      release();
      if (Services.prefs.prefHasUserValue(key)) Services.prefs.clearUserPref(key);
    }
  }

  async function leader() {
    const field = () => q('.neo-settings-keybindings .kb-guide-number input[type="text"]');
    async function open() {
      await showLibrary();
      // The public API opens the real Settings workspace; only its UI changes the key.
      check(Zotero.Neo.openSettings(owner), 'open the real Neo Settings workspace');
      const button = await until(
        () =>
          all('.neo-settings-navigation button').find((node) =>
            /Keybindings|快捷键|键位/u.test(node.textContent),
          ),
        'Neo Keybindings settings section',
      );
      button.click();
      return until(field, 'Neo Leader key field');
    }
    async function set(value) {
      const before = field();
      input(before, value);
      press('Enter');
      await until(
        () => field() !== before && field()?.value === value,
        `Neo Settings applied Leader ${value}`,
      );
      get('.neo-settings-close').click();
      await until(() => !q('.neo-settings'), 'Neo Settings closed');
    }
    const original = (await open()).value;
    const custom = original === ';' ? '<Space>' : ';';
    await set(custom);
    try {
      await openWithLeader(custom);
    } finally {
      await open();
      await set(original);
    }
    await openWithLeader(original);
    check(
      tabs.selectedType === 'zoterobases',
      'Editing and restoring Leader in Neo Settings changes the working Bases chord',
      { original, custom },
    );

    async function openWithLeader(binding) {
      await showLibrary();
      press(binding === '<Space>' ? ' ' : binding);
      press('o');
      press('b');
      await until(
        () => tabs.selectedType === 'zoterobases',
        `${binding}–o–b runs registered Bases open`,
      );
    }
  }

  async function pdfItem(file, title, libraryID) {
    const parent = new Zotero.Item('journalArticle');
    parent.libraryID = libraryID;
    parent.setField('title', title);
    await parent.saveTx({ skipSelect: true });
    const pdf = await Zotero.Attachments.importFromFile({
      file: `/run/${file}.pdf`,
      parentItemID: parent.id,
      title: 'Full Text PDF',
      saveOptions: { skipSelect: true },
    });
    return { parent, pdf };
  }

  async function indexAndCompare() {
    const modelHash = await IOUtils.computeHexDigest(
      `${Zotero.Profile.dir}/zotero-neo/models/${plan.model.name}`,
      'sha256',
    );
    check(
      modelHash === plan.model.sha256,
      'Offline model pack is byte-verified in Neo’s actual profile',
      plan.model,
    );
    const group = new Zotero.Group({
      groupID: 70016,
      name: 'Ecosystem audit group',
      description: 'Local cross-library fixture',
      version: 1,
      editable: true,
      filesEditable: true,
    });
    await group.saveTx();
    const user = Zotero.Libraries.userLibraryID;
    const papers = [];
    for (const [i, source] of plan.files.entries()) {
      const entry = await pdfItem(
        source.name,
        `${source.name} · ecosystem audit`,
        i ? group.libraryID : user,
      );
      const hash = await IOUtils.computeHexDigest(await entry.pdf.getFilePathAsync(), 'sha256');
      const index = `${Zotero.Profile.dir}/zotero-neo/paper-workbench/${hash}/index.${hash}.json`;
      check(
        hash === source.hash && !(await IOUtils.exists(index)),
        `${source.name} is a genuinely cold imported PDF`,
        { hash, libraryID: entry.pdf.libraryID, key: entry.pdf.key },
      );
      papers.push({ ...entry, ...source, index });
    }
    await showLibrary();
    await owner.ZoteroPane.selectItem(papers[0].parent.id);
    await until(
      () => owner.ZoteroPane.getSelectedLibraryIDs().join() === String(user),
      'native focus remains on personal library',
    );
    await showBases();
    line('all').click();
    await until(
      () => current('all') && papers.every(({ parent }) => row(parent.id)),
      'Bases aggregates personal and group library in one workspace',
    );
    const workspace = get('.zb-workspace');
    if (workspace.dataset.layout !== 'digest') {
      get('button[aria-haspopup="dialog"][title="View actions"]').click();
      get('[data-layout-choice="digest"]').click();
    }
    for (const { parent } of papers) {
      const box = await until(
        () => q(`.zb-reading-card[data-item-id="${parent.id}"] .zb-reading-select`),
        'select a real cross-library card',
      );
      if (!box.checked) box.click();
    }
    const bulk = get('.zb-floating');
    const nativeLibraries = owner.ZoteroPane.getSelectedLibraryIDs();
    check(
      nativeLibraries.join() === String(user) &&
        papers[1].pdf.libraryID === group.libraryID &&
        group.libraryID !== user,
      'Only Bases selects both libraries; native Zotero keeps the user library',
      { nativeLibraries, group: group.libraryID },
    );
    await shot(
      'ecosystem-cross-library',
      'Bases selects PDFs from personal and group libraries',
      'Cross-library figures',
    );
    clickAction('neo-index', bulk);
    const batch = () => q('[data-neo-paper-batch]');
    await until(
      () => batch()?.dataset.state === 'running' || batch()?.dataset.state === 'completed',
      'Bases admits both cold PDFs to the real Neo engine',
      30000,
    );
    await until(
      () => batch()?.dataset.state === 'completed' || Number(batch()?.dataset.failed) > 0,
      'Neo completes cold cross-library indexing',
      160000,
    );
    const progress = { ...batch().dataset };
    check(
      progress.indexed === '2' && progress.failed === '0' && progress.total === '2',
      'Neo indexed both libraries without switching the native library',
      progress,
    );
    for (const [i, paper] of papers.entries()) {
      const index = await IOUtils.readJSON(paper.index);
      paper.items = index.items;
      check(
        index.docHash === paper.hash &&
          index.engineVersion === plan.model.engineVersion &&
          index.pages.length === paper.pages &&
          index.items.length === (i ? 7 : 31),
        'Disk index belongs to the requested PDF, not its active library',
        { hash: index.docHash, pages: index.pages.length, items: index.items.length },
      );
    }
    get('[data-neo-paper-batch-action="close"]').click();
    clickAction('neo-compare', bulk);
    await until(() => tabs.selectedType === 'neo-visuals', 'Bases launches Neo comparison');
    const tab = tabs.selectedID;
    const galleryDoc = await until(
      () =>
        doc
          .getElementById(tab)
          ?.querySelector('browser')
          ?.contentDocument?.querySelector('#neo-compare-tab[aria-selected="true"]')?.ownerDocument,
      'real Neo comparison browser',
      20000,
    );
    track(
      'Neo comparison',
      doc.getElementById(tab)?.querySelector('browser'),
      q('#neo-visual-library', galleryDoc),
    );
    const matrix = 'td[data-comparison-item][data-comparison-paper]';
    await until(
      () => all(matrix, galleryDoc).length === 38,
      'both indexes appear in the cross-library matrix',
      20000,
    );
    const columns = all('th.comparison-paper[data-comparison-paper]', galleryDoc).map(
      (th) => th.dataset.comparisonPaper,
    );
    check(
      columns.length === 2 &&
        papers.every((paper) =>
          paper.items.every(
            (item) =>
              q(
                `${matrix}[data-comparison-paper$=":${paper.hash}"][data-comparison-item="${item.id}"]`,
                galleryDoc,
              )?.dataset.kind === item.kind,
          ),
        ),
      'Real comparison identifies all 38 visuals by the correct PDF and kind',
      { columns, cells: all(matrix, galleryDoc).length },
    );
    await shot('ecosystem-comparison', 'Real Neo comparison from Bases', 'Cross-library figures');
    return { papers, tab, galleryDoc };
  }

  function viewOf(reader) {
    const internal = native(reader?._internalReader);
    const view = native(internal?._primaryView);
    const frame = native(view?._iframeWindow);
    const app = frame?.PDFViewerApplication;
    return { reader, internal, view, frame, app, chrome: native(reader?._iframeWindow)?.document };
  }

  async function readerAt(itemID, pageIndex) {
    return until(
      () => {
        const reader = selectedReader();
        if (reader?.itemID !== itemID) return;
        const state = viewOf(reader);
        if (state.app?.pdfDocument && (pageIndex === undefined || state.app.page === pageIndex + 1))
          return state;
      },
      `native Reader ${itemID}${pageIndex === undefined ? '' : ` page ${pageIndex + 1}`}`,
      20000,
    );
  }

  async function jumpAndHistory({ papers, tab, galleryDoc }) {
    const [personal, shared] = papers;
    get('#neo-library-tab', galleryDoc).click();
    const search = await until(() => q('#neo-library-search', galleryDoc), 'Neo Gallery search');
    input(search, personal.name);
    const card = await until(
      () => q(`.neo-library-card[data-paper$=":${personal.hash}"] .neo-library-jump`, galleryDoc),
      'actual indexed Gallery card',
      20000,
    );
    const pageIndex = Number(card.closest('.neo-library-card').dataset.page) - 1;
    const item = personal.items.find(
      ({ id }) => id === card.closest('.neo-library-card').dataset.item,
    );
    const browser = get('browser', doc.getElementById(tab));
    track('Neo Gallery jump control', card);
    const focusGallery = async () => {
      browser.focus();
      search.blur();
      await until(() => galleryDoc.hasFocus(), 'Gallery native browser focused');
    };
    await focusGallery();
    await shot('ecosystem-gallery', 'Neo Gallery with a real indexed PDF', 'Jump history');
    card.click();
    const first = await readerAt(personal.pdf.id, pageIndex);
    const firstID = tabs.selectedID;
    await until(
      () => first.view._highlightedPosition?.pageIndex === pageIndex,
      'native Reader highlighted the Gallery PDF crop',
    );
    check(
      item?.page === pageIndex + 1,
      'Gallery Jump opens and highlights its original PDF position',
      { pageIndex, indexedPage: item?.page, item: item?.id, tab: firstID },
    );
    const pressReader = async (state, key) => {
      get('#viewerContainer', state.frame.document).focus();
      await until(
        () => state.frame.document.hasFocus() && !state.view._scrolling,
        'settled native PDF frame owns keyboard focus',
      );
      await frames();
      press(key, { ctrl: true });
    };
    await pressReader(first, 'o');
    await until(
      () => tabs.selectedID === tab,
      'Ctrl+O returns from Reader to original Gallery tab',
    );
    await focusGallery();
    press('i', { ctrl: true });
    await readerAt(personal.pdf.id, pageIndex);
    check(tabs.selectedID === firstID, 'Gallery Ctrl+I returns to the same Reader page and tab');

    const request = (target) =>
      apiHost().jump.navigate({
        sourceWindow: owner,
        source: 'probe.external',
        target,
        openInNewTab: true,
      });
    const beforeFailure = tabs._tabs.map(({ id }) => id).join();
    const missing = await request({
      libraryID: personal.pdf.libraryID,
      attachmentKey: shared.pdf.key,
      pageIndex: 1,
    });
    check(
      missing.kind === 'unavailable' &&
        missing.recorded === false &&
        tabs.selectedID === firstID &&
        tabs._tabs.map(({ id }) => id).join() === beforeFailure,
      'External Jump using a real key from the wrong library fails without tab or history effects',
      missing,
    );
    const forward = await request({
      libraryID: shared.pdf.libraryID,
      attachmentKey: shared.pdf.key,
      pageIndex: 1,
    });
    const second = await readerAt(shared.pdf.id, 1);
    const secondID = tabs.selectedID;
    check(
      forward.kind === 'completed' && forward.recorded && secondID !== firstID,
      'External Jump records a successful cross-library Reader page change',
      { ...forward, secondID },
    );
    await pressReader(second, 'o');
    await readerAt(personal.pdf.id, pageIndex);
    await pressReader(first, 'o');
    await until(
      () => tabs.selectedID === tab,
      'failed external Jump did not insert a history entry',
    );
    await focusGallery();
    press('i', { ctrl: true });
    await readerAt(personal.pdf.id, pageIndex);
    await pressReader(first, 'i');
    await readerAt(shared.pdf.id, 1);
    check(
      tabs.selectedID === secondID,
      'Ctrl+O and Ctrl+I traverse the shared Gallery and external-Jump history',
    );

    // Leave from a different page in the secondary pane. A tab-only restore,
    // or a restore that always targets the primary pane, must fail this check.
    second.internal.toggleVerticalSplit(true);
    const split = await until(
      () =>
        native(second.internal._secondaryView)?._iframeWindow?.PDFViewerApplication?.pdfDocument &&
        native(second.internal._secondaryView),
      'native secondary PDF loaded',
    );
    await split.initializedPromise;
    const splitFrame = native(split._iframeWindow);
    const splitApp = splitFrame.PDFViewerApplication;
    second.internal.focusView(false);
    splitApp.page = 4;
    get('#viewerContainer', splitFrame.document).focus();
    await until(
      () => splitFrame.document.hasFocus() && splitApp.page === 4 && !split._scrolling,
      'secondary pane focused at page four',
    );
    await frames();
    const splitPosition = () => {
      const { pageNumber, top, left } = splitApp.pdfViewer._location;
      return { pageNumber, top, left };
    };
    const origin = splitPosition();
    const next = await apiHost().jump.navigate({
      sourceWindow: owner,
      source: 'probe.split',
      target: { libraryID: personal.pdf.libraryID, itemID: personal.pdf.id, pageIndex },
    });
    await readerAt(personal.pdf.id, pageIndex);
    check(
      next.kind === 'completed' && next.recorded && tabs.selectedID === firstID,
      'Split departure reuses the requested live attachment',
      { ...next, origin },
    );
    await pressReader(first, 'o');
    await until(
      () => tabs.selectedID === secondID && splitFrame.document.hasFocus() && !split._scrolling,
      'Ctrl+O restores focus to the exact secondary PDF pane',
    );
    const restored = splitPosition();
    check(
      second.app.page === 2 &&
        splitApp.page === 4 &&
        restored.pageNumber === origin.pageNumber &&
        restored.top === origin.top &&
        restored.left === origin.left,
      'Ctrl+O restores the secondary viewport and leaves the primary page untouched',
      { primary: second.app.page, secondary: splitApp.page, origin, restored },
    );
    await pressReader({ frame: splitFrame, view: split }, 'i');
    await readerAt(personal.pdf.id, pageIndex);
    check(tabs.selectedID === firstID, 'Ctrl+I from the secondary pane returns to the target');
    second.internal.toggleVerticalSplit(false);
  }

  async function closeReaders(ids) {
    if (!ids.length) return;
    // A close queued inside a last-read write lets Zotero's item observer
    // look up a retired tab. Retire all its context panes in one event.
    await Zotero.DB.waitForTransaction();
    tabs.close(ids, { skipHistory: true, skipWindowClose: true });
    await until(
      () =>
        ids.every(
          (id) =>
            !Zotero.Reader.getByTabID(id) &&
            !doc.getElementById(id) &&
            !doc.getElementById(`${id}-context`),
        ),
      'native Readers and item panes completely closed',
    );
    await Zotero.DB.waitForTransaction();
  }

  async function readerSlots(papers) {
    const linked = await pdfItem(
      'reader-links',
      'Native internal and external PDF links',
      Zotero.Libraries.userLibraryID,
    );
    await disable('neo');
    const previous = tabs._tabs
      .filter(({ type }) => type === 'reader')
      .map(({ id }) => Zotero.Reader.getByTabID(id)?.itemID);
    check(
      papers.every(({ pdf }) => previous.includes(pdf.id)),
      'Both prior native Readers stay open while the link fixture mounts',
      previous,
    );
    await Zotero.Reader.open(linked.pdf.id, { pageIndex: 0 });
    const live = await readerAt(linked.pdf.id, 0);
    const linkedID = tabs.selectedID;
    const { frame, view, internal, chrome } = live;
    const pdfDoc = frame.document;
    const original = view._getSelectableOverlay;
    const wasOwn = Object.hasOwn(view, '_getSelectableOverlay');
    const internalHit = { pageIndex: 0, rects: [[80, 610, 80, 610]] };
    const externalHit = { pageIndex: 0, rects: [[300, 610, 300, 610]] };
    const lookup = (position) => view._getSelectableOverlay(Cu.cloneInto(position, frame));
    const move = (position) => {
      const page = live.app.pdfViewer.getPageView(position.pageIndex);
      const bounds = page.div.getBoundingClientRect();
      const [x, y] = page.viewport.convertToViewportPoint(...position.rects[0]);
      sendProbeMouse(frame, 'mousemove', bounds.left + x, bounds.top + y);
    };
    await until(
      () =>
        lookup(internalHit)?.type === 'internal-link' &&
        lookup(externalHit)?.type === 'external-link',
      'Zotero extracted both real PDF link annotations',
      12000,
    );
    check(
      typeof original === 'function' && view._tool.type === 'pointer',
      'Unmodified native Reader is in pointer mode with real selectable links',
    );

    await addons.neo.enable();
    await active('neo');
    await markBoth();
    const readerAPI = apiHost().reader;
    const dispatched = [];
    let topClaims = true;
    let topThrows = false;
    let bottomClaims = true;
    const record = (id, { reader, window, pageIndex, x, y }) => {
      dispatched.push({
        id,
        pageIndex,
        x,
        y,
        reader: native(reader) === native(live.reader),
        document: native(window).document === pdfDoc,
      });
    };
    const bottom = readerAPI.registerOverlayOwner({
      id: 'probe.low',
      priority: 10,
      owns(hit) {
        record('low', hit);
        return bottomClaims;
      },
    });
    const top = readerAPI.registerOverlayOwner({
      id: 'probe.high',
      priority: 20,
      owns(hit) {
        record('high', hit);
        if (topThrows) throw new Error('driver sentinel');
        return topClaims;
      },
    });
    await until(
      () => view._getSelectableOverlay !== original,
      'Neo leases the real native Reader overlay callback',
    );
    const wrapped = view._getSelectableOverlay;
    move(externalHit);
    await frames();
    dispatched.length = 0;
    move(internalHit);
    await until(() => dispatched.length, 'native pointer entered the real internal PDF link');
    check(
      dispatched.every(
        ({ id, pageIndex, x, y, reader, document }) =>
          id === 'high' &&
          pageIndex === 0 &&
          Math.abs(x - 80) < 3 &&
          Math.abs(y - 610) < 3 &&
          reader &&
          document,
      ),
      'Higher priority receives native PDF coordinates and suppresses lower owners on a real pointer hit',
      dispatched.slice(),
    );
    dispatched.length = 0;
    check(
      !lookup(internalHit) &&
        lookup(externalHit)?.type === 'external-link' &&
        dispatched.map(({ id }) => id).join() === 'high',
      'Claimed internal link is suppressed; an external link does not invoke either owner',
    );
    topThrows = true;
    dispatched.length = 0;
    check(
      !lookup(internalHit) && dispatched.map(({ id }) => id).join() === 'high,low',
      'An owner exception falls through to the next external owner',
    );
    topThrows = false;
    topClaims = false;
    bottomClaims = false;
    dispatched.length = 0;
    check(
      lookup(internalHit)?.type === 'internal-link' &&
        dispatched.map(({ id }) => id).join() === 'high,low',
      'Unclaimed internal link returns the original selectable overlay',
    );
    top();
    dispatched.length = 0;
    bottomClaims = true;
    check(
      view._getSelectableOverlay === wrapped &&
        !lookup(internalHit) &&
        dispatched.map(({ id }) => id).join() === 'low',
      'Removing a higher-priority owner leaves the same native wrapper and the surviving lower owner',
    );
    bottom();
    dispatched.length = 0;
    check(
      lookup(internalHit)?.type === 'internal-link' && !dispatched.length,
      'Retiring both external owners gives the real PDF link back to Zotero',
    );

    const mounts = [];
    const section = (id, title) =>
      readerAPI.registerSidebarSection({
        id,
        title,
        mount({ reader, window, root }) {
          const mark = root.ownerDocument.createElement('button');
          mark.textContent = `Provider content: ${title}`;
          root.append(mark);
          track(`external Sidebar ${id}`, mark, root.closest('details'));
          const mount = {
            id,
            itemID: reader.itemID,
            document: native(window).document === native(root.ownerDocument),
            count: 0,
          };
          mounts.push(mount);
          return () => {
            mount.count++;
            mark.remove();
          };
        },
      });
    const container = '.neo-reader-sections';
    const sectionA = '[data-neo-reader-section="probe.a"]';
    const sectionB = '[data-neo-reader-section="probe.b"]';
    const a = section('probe.a', 'Audit abstracts');
    section('probe.b', 'Audit findings');
    internal.setSidebarView('outline');
    if (!q('#sidebarContainer', chrome)) get('#sidebarToggle', chrome).click();
    await until(
      () => visible(q(`${sectionA} button`, chrome)) && visible(q(`${sectionB} button`, chrome)),
      'external sections appear in the actual native sidebar',
    );
    const fixtureMounts = () => mounts.filter(({ itemID }) => itemID === linked.pdf.id);
    check(
      fixtureMounts().length === 2 &&
        fixtureMounts().every(({ document }) => document) &&
        all(container, chrome).length === 1 &&
        q(`${sectionA} summary`, chrome)?.textContent === 'Audit abstracts' &&
        q(`${sectionB} summary`, chrome)?.textContent === 'Audit findings',
      'Dynamic registration mounts separately titled sections in the Reader UI document',
      mounts.map((mount) => ({ ...mount })),
    );
    await shot(
      'ecosystem-sidebar',
      'Two external sections in the original native Reader sidebar',
      'Reader slots',
    );
    const beforeSplit = mounts.length;
    internal.toggleVerticalSplit(true);
    await until(
      () => native(internal._secondaryView?._iframeWindow)?.PDFViewerApplication?.pdfDocument,
      'native PDF split view loads',
    );
    check(
      mounts.length === beforeSplit &&
        fixtureMounts().length === 2 &&
        all(container, chrome).length === 1,
      'Splitting the PDF does not remount its Reader sidebar',
    );
    internal.toggleVerticalSplit(false);
    await Zotero.Reader.open(papers[0].pdf.id, { pageIndex: 0 });
    const other = await readerAt(papers[0].pdf.id);
    const otherID = tabs.selectedID;
    // Zotero only renders #sidebarContainer in Readers with an open sidebar.
    if (!q('#sidebarContainer', other.chrome)) get('#sidebarToggle', other.chrome).click();
    await until(
      () => visible(q(sectionA, other.chrome)) && visible(q(sectionB, other.chrome)),
      'second native Reader mounts independent sections',
    );
    check(
      other.chrome !== chrome &&
        q(sectionB, other.chrome) !== q(sectionB, chrome) &&
        mounts.filter(({ itemID }) => itemID === papers[0].pdf.id).length === 2 &&
        mounts.every(({ document }) => document),
      'A different real Reader document gets separate roots and callbacks',
      mounts.map((mount) => ({ ...mount })),
    );
    await closeReaders([otherID]);
    await until(
      () =>
        mounts.filter(({ itemID, count }) => itemID === papers[0].pdf.id && count === 1).length ===
        2,
      'closing the second native Reader cleans exactly its mounts',
    );
    await Zotero.Reader.open(papers[0].pdf.id, { pageIndex: 0 });
    const reopened = await readerAt(papers[0].pdf.id);
    if (!q('#sidebarContainer', reopened.chrome)) get('#sidebarToggle', reopened.chrome).click();
    await until(
      () => visible(q(sectionA, reopened.chrome)) && visible(q(sectionB, reopened.chrome)),
      'reopened Reader has a new mounted Sidebar',
    );
    check(
      reopened.chrome !== other.chrome &&
        mounts.filter(({ itemID, count }) => itemID === papers[0].pdf.id && !count).length === 2,
      'A replacement Reader document remounts after the previous one was disposed',
      mounts.map((mount) => ({ ...mount })),
    );
    tabs.select(linkedID);
    await frames();
    if (!q('#sidebarContainer', chrome)) get('#sidebarToggle', chrome).click();
    await until(
      () => visible(q(sectionA, chrome)) && visible(q(sectionB, chrome)),
      'both live providers remain available in the original Reader',
    );
    a();
    await until(
      () => !q(sectionA, chrome) && q(sectionB, chrome),
      'one sidebar registration retires without disturbing the other',
    );
    await disable('neo');
    check(
      !q(container, chrome) &&
        mounts.every(({ count }) => count === 1) &&
        view._getSelectableOverlay === original &&
        Object.hasOwn(view, '_getSelectableOverlay') === wasOwn &&
        lookup(internalHit)?.type === 'internal-link',
      'Neo retirement restores the exact original native method and disposes each Sidebar mount once',
      { mounts, wasOwn },
    );
    await addons.neo.enable();
    await active('neo');
    await markBoth();
  }

  async function residuals() {
    await disable('bases');
    await disable('neo');
    const readers = tabs._tabs.filter(({ type }) => type.startsWith('reader')).map(({ id }) => id);
    for (const id of readers) {
      const { chrome, frame } = viewOf(Zotero.Reader.getByTabID(id));
      check(
        !q('.neo-reader-sections, #zotero-vim-mode-indicator', chrome) &&
          !q(
            '#neo-paper-workbench, #neo-paper-style, .neo-paper-references, .neo-paper-flash',
            frame.document,
          ),
        'Reader stays alive without any plugin UI after both extensions stop',
        { id },
      );
    }
    await closeReaders(readers);
    for (const name of Object.keys(addons)) {
      await addons[name].uninstall();
      await until(async () => !(await AddonManager.getAddonByID(ids[name])), `uninstall ${name}`);
    }
    function sample() {
      const workers = [];
      for (const entry of registry.getWorkerDebuggerEnumerator()) {
        const worker = entry.QueryInterface(Ci.nsIWorkerDebugger);
        if (ownsWorker(worker)) workers.push(worker.url);
      }
      const focus = owner.ZoteroPane.lastFocusedElement;
      return {
        focus:
          focus && !Cu.isDeadWrapper(focus) && focus.closest?.('.zb-workspace, .zb-popover')
            ? [focus.className]
            : [],
        tabs: tabs._tabs
          .filter(({ type }) => /^(?:reader|neo-visuals|zoterobases)/u.test(type))
          .map(({ type }) => type),
        markup: all(
          '[data-zotero-bases], .zb-popover, .zb-page-cache-frame, [id^="neo-"], [id^="zotero-neo-"], .neo-appearance, [data-zotero-neo-preset], [data-neo-visual-library], [data-neo-paper-batch], [data-neo-paper-batch-menu], [src^="chrome://zotero-neo-ui/"], [href^="chrome://zotero-neo-ui/"], .neo-reader-sections, .neo-settings',
        ).map((node) => node.localName),
        readerListeners: Zotero.Reader._registeredListeners
          .filter(({ pluginID }) => Object.values(ids).includes(pluginID))
          .map(({ type }) => type),
        listeners: listenerResidue(),
        registeredWorkers: [...activeWorkers.values()],
        notifier: Zotero.Notifier.getLeakedObserverIDs().filter((id) =>
          /^(?:zotero-bases|zotero-neo|neo)(?:[-_]|$)/u.test(id),
        ),
        namespaces: ['ZoteroNeo', 'Neo', 'ZoteroBases'].filter((name) => name in Zotero),
        workers,
      };
    }
    const deadline = Date.now() + 6000;
    let remaining = sample();
    while (Object.values(remaining).some(({ length }) => length) && Date.now() < deadline) {
      await wait(35);
      remaining = sample();
    }
    let retained = await retainedObjects();
    if (retained.length) {
      await new Promise((resolve) => owner.requestIdleCallback(resolve, { timeout: 1000 }));
      retained = await retainedObjects();
    }
    result.residuals = {
      ...sample(),
      references: { tracked: weak.length, retained },
      workerStarts,
      pluginErrors: result.errors.slice(),
      hostErrors: result.hostErrors.slice(),
    };
    check(
      weak.length > 0 &&
        !retained.length &&
        Object.values(sample()).every(({ length }) => !length) &&
        !result.errors.length &&
        !result.hostErrors.length,
      'Both XPIs uninstall without live weak references, plugin listeners, workers, surfaces or console errors',
      result.residuals,
    );
  }

  await until(() => IOUtils.exists('/run/rdp-ready'), 'guarded native Gecko RDP handshake', 45000);
  const build = await IOUtils.readUTF8('/run/rdp-ready');
  check(
    build === Services.appinfo.appBuildID &&
      Zotero.version.startsWith('11.') &&
      !(await AddonManager.getAddonByID(ids.bases)) &&
      !(await AddonManager.getAddonByID(ids.neo)) &&
      !(await Zotero.DB.valueQueryAsync('SELECT COUNT(*) FROM items')),
    'Fresh, empty Zotero 11 profile and verified in-sandbox RDP build',
    { build, order: plan.ecosystem },
  );
  await resize(1640, 1010);
  registry.addListener(workerListener);
  Services.obs.addObserver(observe, topic);
  try {
    await lifecycle();
    if (plan.ecosystem === 'bases-first') {
      await exerciseReaderAndFigures();
    }
    await residuals();
    await report();
  } finally {
    Services.obs.removeObserver(observe, topic);
    registry.removeListener(workerListener);
  }

  async function exerciseReaderAndFigures() {
    await leader();
    const gallery = await indexAndCompare();
    await jumpAndHistory(gallery);
    await readerSlots(gallery.papers);
  }
};
