/* global Zotero, AddonManager, Components, Cc, Ci, Cu, owner, doc, plan, result, wait, check */

globalThis.dualLifetime = function () {
  const registry = Cc['@mozilla.org/dom/workers/workerdebuggermanager;1'].getService(
    Ci.nsIWorkerDebuggerManager,
  );
  const listenerService = Cc['@mozilla.org/eventlistenerservice;1'].getService(
    Ci.nsIEventListenerService,
  );
  const engine = 'chrome://zotero-neo-ui/content/engine/';
  const inference = `${engine}inference-session.mjs`;
  const raster = `${engine}worker.mjs`;
  const neoPDF = `${engine}pdfjs/legacy/build/pdf.worker.mjs`;
  const basesPDF = 'resource://zotero/reader/pdf/build/pdf.worker.mjs';
  const active = new Map();
  const workerStarts = new Map();
  const record = {
    inferenceWorkers: 0,
    maxSessions: 0,
    started: 0,
    pdfWorkers: 0,
    peakRasterRegistrations: 0,
    peakPDFWorkers: 0,
  };
  const tracked = [];
  const seen = new WeakSet();
  const pluginRealms = new WeakSet();
  const tabTypes = new Set(['zoterobases', 'reader', 'reader-unloaded', 'neo-visuals']);
  const basesSurface = '[data-zotero-bases], .zb-popover, .zb-page-cache-frame';
  const neoSurface = [
    '[id^="neo-"]',
    '[id^="zotero-neo-"]',
    '.neo-appearance',
    '[data-zotero-neo-preset]',
    '[data-neo-visual-library]',
    '[data-neo-paper-batch]',
    '[data-neo-paper-batch-menu]',
    '[src^="chrome://zotero-neo-ui/"], [href^="chrome://zotero-neo-ui/"]',
  ].join(', ');
  const tabSurface = `${basesSurface}, browser[src^="chrome://zotero-neo-ui/content/visual-library"]`;
  const pluginSource = /zotero-(?:bases|neo)|paper-workbench\.js|visual-library\.js/i;
  const addons = [
    { id: plan.neoID, apis: ['ZoteroNeo', 'Neo'] },
    { id: plan.productID, apis: ['ZoteroBases'] },
  ];

  function track(label, ...objects) {
    for (const [index, object] of objects.entries()) {
      if (object == null || Cu.isDeadWrapper(object)) continue;
      const target = Cu.waiveXrays(object);
      if (seen.has(target)) continue;
      seen.add(target);
      // Gecko's WeakRef unwraps cross-compartment references to track the referent itself.
      tracked.push({
        label: objects.length > 1 ? `${label} [${index + 1}]` : label,
        ref: new WeakRef(target),
      });
    }
  }

  function trackAPIs(generation) {
    const { ZoteroBases, ZoteroNeo, Neo } = Zotero;
    track(`Bases ${generation}`, ZoteroBases, ZoteroBases.api);
    track(`Neo ${generation}`, ZoteroNeo, ZoteroNeo.api, Neo);
    for (const fn of [ZoteroBases.api.open, ZoteroNeo.api.openComparison]) {
      pluginRealms.add(Cu.waiveXrays(Cu.getGlobalForObject(fn)));
    }
  }

  function workerURL(worker) {
    const url = worker.url;
    if (url.startsWith(engine)) return url;
    // Native Reader and Bases use the same PDF.js URL. Only Bases owns this iframe.
    if (
      url === basesPDF &&
      (active.has(worker.id) || worker.window?.frameElement?.matches('.zb-page-cache-frame'))
    ) {
      return url;
    }
    return '';
  }

  function enumerateWorkers() {
    return registry.getWorkerDebuggerEnumerator();
  }

  let sessions = 0;
  let rasters = 0;
  let pdfs = 0;
  const workerListener = {
    onRegister(worker) {
      const url = workerURL(worker);
      if (!url) return;
      active.set(worker.id, url);
      workerStarts.set(url, (workerStarts.get(url) || 0) + 1);
      if (url === inference) {
        record.inferenceWorkers++;
        record.maxSessions = Math.max(record.maxSessions, ++sessions);
      } else if (url === raster) {
        record.started++;
        record.peakRasterRegistrations = Math.max(record.peakRasterRegistrations, ++rasters);
      } else if (url === neoPDF || url === basesPDF) {
        record.pdfWorkers++;
        record.peakPDFWorkers = Math.max(record.peakPDFWorkers, ++pdfs);
      }
    },
    onUnregister(worker) {
      if (!worker.url.startsWith(engine) && worker.url !== basesPDF) return;
      const url = active.get(worker.id);
      active.delete(worker.id);
      if (url === inference) sessions--;
      else if (url === raster) rasters--;
      else if (url === neoPDF || url === basesPDF) pdfs--;
    },
  };

  function workers() {
    const urls = [];
    for (const entry of enumerateWorkers()) {
      const url = workerURL(entry.QueryInterface(Ci.nsIWorkerDebugger));
      if (url) urls.push(url);
    }
    return { ...record, active: urls.sort() };
  }

  function listenerResidue() {
    const remaining = [];
    for (const target of [owner, doc, owner.visualViewport, ...doc.querySelectorAll('*')]) {
      if (!target) continue;
      for (const { listenerObject, type } of listenerService.getListenerInfoFor(target)) {
        if (!listenerObject) continue;
        const label = `${target.id || target.localName || (target === owner ? 'window' : target === doc ? 'document' : 'visualViewport')}:${type}`;
        if (Cu.isDeadWrapper(listenerObject)) {
          remaining.push(`${label}:dead wrapper`);
          continue;
        }
        if (pluginRealms.has(Cu.waiveXrays(Cu.getGlobalForObject(listenerObject)))) {
          remaining.push(label);
          continue;
        }
        const fn =
          typeof listenerObject === 'function' ? listenerObject : listenerObject.handleEvent;
        if (
          typeof fn !== 'function' ||
          Function.prototype.toString.call(fn).endsWith('{ [native code] }')
        )
          continue;
        let filename;
        try {
          ({ filename } = Cu.getFunctionSourceLocation(fn));
        } catch (error) {
          // Gecko cannot provide a script location for native listener callback wrappers.
          if (
            error.result !== Components.results.NS_ERROR_ILLEGAL_VALUE &&
            error.result !== Components.results.NS_ERROR_FAILURE
          )
            throw error;
        }
        if (pluginSource.test(filename ?? '')) remaining.push(`${label}:${filename}`);
      }
    }
    return remaining;
  }

  const liveAPIs = (names) => names.filter((name) => name in Zotero);
  const describe = (root, selector) =>
    [...root.querySelectorAll(selector)].map(
      (node) => node.id || node.getAttribute('class') || node.localName,
    );
  // Keep the final observation on timeout so the other addon still goes through teardown.
  async function settle(sample, clean) {
    const deadline = Date.now() + 6000;
    let state = await sample();
    while (!clean(state) && Date.now() < deadline) {
      await wait(35);
      state = await sample();
    }
    return state;
  }

  async function collect() {
    for (let i = 0; i < 3; i++) {
      await wait(50);
      Cu.forceGC();
      Cu.forceCC();
    }
    await wait(50);
    return tracked.flatMap(({ label, ref }) => {
      const target = ref.deref();
      return target && !Cu.isDeadWrapper(target) ? [label] : [];
    });
  }

  async function finish() {
    trackAPIs('当前');
    const tabs = owner.Zotero_Tabs;
    const scenarioTabs = () =>
      tabs._tabs.filter(({ type }) => tabTypes.has(type)).map(({ id, type }) => ({ id, type }));
    const open = scenarioTabs();
    const ids = open.map(({ id }) => id);
    for (const nodes of doc.querySelectorAll(tabSurface))
      track('工作区、缩略图或图表标签节点', nodes);
    for (const { id, type } of open) {
      if (type === 'reader') {
        const pdf =
          Zotero.Reader.getByTabID(id)?._internalReader?._primaryView?._iframeWindow?.document;
        if (pdf)
          track(
            '阅读器工作台',
            ...pdf.querySelectorAll(
              '#neo-paper-workbench, #neo-paper-style, .neo-paper-references, .neo-paper-flash',
            ),
          );
      } else if (type === 'neo-visuals') {
        const browser = doc.getElementById(id)?.querySelector('browser');
        track('Neo comparison browser and frame', browser, browser?.contentWindow);
        track('图表库', browser?.contentDocument?.getElementById('neo-visual-library'));
      }
    }
    const before = listenerResidue();
    await Zotero.DB.waitForTransaction();
    // Close one tab at a time so Gecko can detach each browsing context.
    for (const id of [...ids].reverse()) {
      tabs.close(id, { skipHistory: true, skipWindowClose: true });
      await settle(() => !doc.getElementById(id), Boolean);
    }
    const tabsClosed = ({ tabs, containers, readers, dom }) =>
      !tabs.length && !containers.length && !readers.length && !dom.length;
    const closed = await settle(
      () => ({
        tabs: scenarioTabs(),
        containers: ids
          .flatMap((id) => [id, `${id}-context`])
          .filter((id) => doc.getElementById(id)),
        readers: ids.filter((id) => Zotero.Reader.getByTabID(id)),
        dom: describe(doc, tabSurface),
      }),
      tabsClosed,
    );

    const lifecycle = [];
    for (const { id, apis } of addons) {
      const addon = await AddonManager.getAddonByID(id);
      if (!addon?.isActive) throw new Error(`未找到处于启用状态的扩展：${id}`);
      await addon.disable();
      const disabled = await settle(
        () => ({ active: addon.isActive, apis: liveAPIs(apis) }),
        (state) => !state.active && !state.apis.length,
      );
      await addon.uninstall();
      const installed = await settle(
        async () => Boolean(await AddonManager.getAddonByID(id)),
        (state) => !state,
      );
      lifecycle.push({ id, disabled, installed });
    }

    const idle = await settle(workers, ({ active: urls }) => !urls.length && !active.size);
    let retained = await collect();
    if (retained.length) {
      await new Promise((resolve) => owner.requestIdleCallback(resolve, { timeout: 1000 }));
      retained = await collect();
    }
    const remaining = tracked.flatMap(({ label, ref }) => {
      const node = ref.deref();
      if (!node || Cu.isDeadWrapper(node)) return [];
      const document = node.nodeType === 9 ? node : node.ownerDocument;
      return [
        {
          label,
          type: node.localName || (node.nodeType === 9 ? 'document' : typeof node),
          connected: node.isConnected,
          uri: document?.documentURI,
          hasContext: !!document?.defaultView,
          focus: document?.activeElement?.id,
        },
      ];
    });
    const surface = {
      apis: liveAPIs(addons.flatMap(({ apis }) => apis)),
      dom: describe(doc, `${basesSurface}, ${neoSurface}`),
      listenersBefore: before,
      listeners: listenerResidue(),
      readerListeners: Zotero.Reader._registeredListeners
        .filter(({ pluginID }) => addons.some(({ id }) => id === pluginID))
        .map(({ pluginID, type }) => `${pluginID}:${type}`),
      notifier: Zotero.Notifier.getLeakedObserverIDs().filter((id) =>
        /^(?:zotero-bases|zotero-neo|neo)(?:[-_]|$)/.test(id),
      ),
    };
    const workerEvidence = {
      ...idle,
      active: workers().active,
      registered: [...active.values()].sort(),
      registrations: Object.fromEntries(workerStarts),
    };
    const references = {
      observed: tracked.length,
      retained,
      ...(remaining.length && { remaining }),
    };
    const faults = { plugin: result.errors.slice(), host: result.hostErrors.slice() };
    result.lifetime = {
      open,
      closed,
      lifecycle,
      surface,
      workers: workerEvidence,
      references,
      faults,
    };

    check(
      open.some(({ type }) => type === 'zoterobases') &&
        open.some(({ type }) => type.startsWith('reader')) &&
        open.some(({ type }) => type === 'neo-visuals') &&
        tabsClosed(closed),
      '关闭工作区、阅读器和图表库标签，标签节点及原生侧栏清零',
      { open, closed },
    );
    check(
      lifecycle.every(
        ({ disabled, installed }) => !disabled.active && !disabled.apis.length && !installed,
      ) &&
        !surface.apis.length &&
        !surface.dom.length &&
        !surface.listeners.length &&
        !surface.readerListeners.length &&
        !surface.notifier.length,
      '停用并卸载两个扩展，接口、界面和监听无残留',
      { lifecycle, surface },
    );
    check(
      !workerEvidence.active.length &&
        !workerEvidence.registered.length &&
        !retained.length &&
        !faults.plugin.length &&
        !faults.host.length,
      '卸载后工作线程、存活弱引用和运行错误清零',
      { workers: workerEvidence, references, faults },
    );
  }

  trackAPIs('初始');
  for (const entry of enumerateWorkers())
    workerListener.onRegister(entry.QueryInterface(Ci.nsIWorkerDebugger));
  registry.addListener(workerListener);
  let disposed = false;
  function dispose() {
    if (disposed) return;
    registry.removeListener(workerListener);
    disposed = true;
  }
  return { track, workers, finish, dispose };
};
