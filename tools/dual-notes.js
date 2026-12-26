/* global Zotero, IOUtils, doc, win, result, plan, check, q, all, get, cell, row, count, input, shot, until, frames, wait, report */
// Measure from Zotero's native publication of the committed note, separately
// from Neo rendering and persisting its images. Never call Bases refresh/load.
globalThis.dualNotes = function (h) {
  const { papers, tabs, showBases, layout } = h;
  const [first, second] = papers;
  const notes = () =>
    all('.zb-inspector [data-action="open-note"]').map((node) => Number(node.dataset.childId));
  const viewport = () => get('.zb-table-wrap');
  const search = () => get('.zb-search input');
  const state = () => ({
    counts: papers.map(({ parent }) =>
      row(parent.id) ? Number(cell(parent.id, 'notesCount').textContent.trim()) : null,
    ),
    inspector: notes(),
    search: search().value,
    scrollTop: viewport().scrollTop,
  });
  const events = (result.notes = []);
  let baseline;
  async function prepareNotes() {
    const reader = tabs.selectedID;
    await showBases();
    await layout('table');
    await Zotero.DB.executeTransaction(async () => {
      for (const title of plan.citations) {
        const ref = new Zotero.Item('document');
        ref.libraryID = Zotero.Libraries.userLibraryID;
        ref.setField('title', title);
        ref.addTag('Reading list');
        await ref.save({ skipSelect: true });
      }
    });
    await until(() => count('user') >= plan.citations.length + 2, 'bibliography included');
    input(search(), 'Reading list');
    await until(
      () => get('.zb-table-status').textContent.includes(`Matched ${plan.citations.length + 2} /`),
      'non-empty search results',
    );
    viewport().scrollTop = viewport().scrollHeight;
    await until(
      () => row(first.parent.id) && row(second.parent.id),
      'two source rows at end of library',
    );
    cell(first.parent.id, 'notesCount').click();
    await until(
      () => q('.zb-inspector [data-action="new-note"]'),
      'paper-06 inspector in Notes mode',
    );
    await frames();
    baseline = state();
    check(
      baseline.counts.join() === '0,0' &&
        !baseline.inspector.length &&
        baseline.search === 'Reading list' &&
        baseline.scrollTop > 100,
      '导出前：两篇均无笔记，保留非空搜索和非零滚动',
      baseline,
    );
    await shot('before-notes', '导出前 · 原工作区已定位到 paper-06 笔记', '笔记实时回流');
    tabs.select(reader);
    await frames();
  }

  async function note(kind, trigger) {
    const review = kind === 'review';
    const expected = review ? [2, 1] : [1, 0];
    const expectedImages = review ? 38 : 1;
    const started = win.performance.now();
    let published, noteID, rendered;
    const api = Zotero.Notifier.registerObserver(
      {
        notify(action, type, ids) {
          if (type !== 'item' || action !== 'add') return;
          for (const id of ids) {
            const item = Zotero.Items.get(Number(id));
            if (!item?.isNote()) continue;
            if (!noteID) {
              noteID = Number(id);
              published = win.performance.now();
            }
          }
        },
      },
      ['item'],
      'dual-audit-note',
      1,
    );
    function updated() {
      if (!noteID || rendered !== undefined) return;
      const now = state();
      if (
        now.counts.join() === expected.join() &&
        now.inspector.includes(noteID) &&
        now.inspector.length === expected[0]
      )
        rendered = win.performance.now();
    }
    const mutations = new win.MutationObserver(updated);
    mutations.observe(get('.zb-workspace'), {
      childList: true,
      subtree: true,
      characterData: true,
    });
    try {
      await trigger();
      await until(() => noteID, `Neo published ${kind} note`, review ? 120000 : 30000);
      const item = await Zotero.Items.getAsync(noteID);
      const parsed = new win.DOMParser().parseFromString(item.getNote(), 'text/html');
      const images = all('img[data-attachment-key][data-annotation]', parsed);
      const uris = images.map(
        (img) => JSON.parse(decodeURIComponent(img.getAttribute('data-annotation'))).attachmentURI,
      );
      const origins = papers.map(
        (p) => uris.filter((uri) => uri === Zotero.URI.getItemURI(p.pdf)).length,
      );
      const ids = new Set();
      for (const img of images) {
        const file = await Zotero.Items.getByLibraryAndKeyAsync(
          item.libraryID,
          img.getAttribute('data-attachment-key'),
        );
        if (
          file?.parentItemID === noteID &&
          file.attachmentContentType === 'image/png' &&
          (await IOUtils.stat(await file.getFilePathAsync())).size > 0
        )
          ids.add(file.id);
      }
      await Zotero.Items.loadDataTypes([item], ['relations']);
      const links = [...item.relatedItems].sort();
      check(
        item.isNote() &&
          (review ? !item.parentID : item.parentID === first.parent.id) &&
          (!review ||
            links.join() ===
              papers
                .map((p) => p.parent.key)
                .sort()
                .join()) &&
          images.length === expectedImages &&
          ids.size === expectedImages &&
          origins.join() === (review ? '31,7' : '1,0'),
        review
          ? 'Neo 独立对比综述：两篇原文、38 张原生嵌入图'
          : 'Neo 单图：paper-06 子笔记和真实嵌入图',
        {
          noteID,
          parentID: item.parentID || null,
          images: ids.size,
          origins,
          links,
          title: parsed.querySelector('h1,h2,h3')?.textContent,
        },
      );
      const deadline = win.performance.now() + 3500;
      while (rendered === undefined && win.performance.now() < deadline) await wait(30);
      const hidden = state();
      if (review) await showBases();
      await frames();
      const after = state();
      const data = {
        kind,
        id: noteID,
        exportMs: Math.round(published - started),
        notifierMs: rendered === undefined ? null : Math.round(rendered - published),
        hidden,
        after,
      };
      events.push(data);
      h.expect(
        rendered !== undefined &&
          after.counts.join() === expected.join() &&
          after.inspector.includes(noteID) &&
          after.inspector.length === expected[0] &&
          after.search === baseline.search &&
          after.scrollTop === baseline.scrollTop,
        review
          ? '综述通知：两条来源笔记数与检查器同步，搜索及滚动保持'
          : '单图通知：笔记数和检查器自动更新',
        data,
      );
      await report();
    } finally {
      mutations.disconnect();
      Zotero.Notifier.unregisterObserver(api);
    }
  }

  async function review(libraryID) {
    await showBases();
    const visible = state();
    const single = events[0];
    h.expect(
      visible.counts.join() === '1,0' &&
        visible.inspector.join() === String(single.id) &&
        visible.scrollTop === baseline.scrollTop &&
        visible.search === baseline.search,
      '切回原工作区：单图笔记已就绪，搜索和滚动不变',
      visible,
    );
    await shot('single-notes', '单图笔记 · 表格计数和右侧列表自动更新', '笔记实时回流');
    tabs.select(libraryID);
    const library = await until(
      () =>
        doc
          .getElementById(libraryID)
          ?.querySelector('browser')
          ?.contentDocument?.querySelector('#neo-compare-tab[aria-selected="true"]')?.ownerDocument,
      'return to original comparison',
    );
    const control = await until(
      () => q('[data-action="export-review"]:enabled', library),
      'enabled review action',
    );
    control.click();
    h.track('Neo review export focus', control);
    const create = await until(
      () => q('[data-action="confirm-export"]', library),
      'export review confirmation',
    );
    await shot('review', '从对比矩阵导出独立综述 · 保留正文与表注', '跨论文对比');
    await note('review', () => create.click());
    await shot('both-notes', '综述回流 · 两篇计数与同一份独立综述', '笔记实时回流');
    cell(second.parent.id, 'notesCount').click();
    await until(() => q('.zb-inspector [data-action="new-note"]'), 'paper-04 Notes section');
    await frames();
    h.expect(
      notes().join() === String(events[1].id) && !q('.zb-inspector [data-action="trash-note"]'),
      'paper-04 检查器定位到同一份跨论文综述',
      notes(),
    );
  }
  return { prepareNotes, note, review };
};
