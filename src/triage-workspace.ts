import type { Catalog, LibraryScope, Row, WorkspaceHost } from './contracts';
import { messages, type Language } from './i18n';
import { TriageQueue, type TriageStore } from './triage';

const words = {
  start: ['Start triage queue', '开始分诊队列'],
  resume: ['Resume triage', '继续分诊'],
  triage: ['Triage', '分诊'],
  pause: ['Pause and exit', '暂停退出'],
  reset: ['Reset queue', '重置队列'],
  previous: ['Previous', '上一条'],
  next: ['Next', '下一条'],
  keep: ['Keep', '保留'],
  skip: ['Skip', '跳过'],
  move: ['Move', '移入集合'],
  tag: ['Tag', '打标'],
  open: ['Open PDF', '打开 PDF'],
  trash: ['Trash', '移至回收站'],
  undo: ['Undo', '撤销'],
  review: ['Review skipped', '回看跳过条目'],
  complete: ['Queue complete', '分诊完成'],
  back: ['Return to view', '返回视图'],
  kept: ['Kept. Z to undo.', '已保留。按 Z 撤销。'],
  deferred: ['Skipped. Z to undo.', '已跳过。按 Z 撤销。'],
  moved: ['Moved to collection. Z to undo.', '已移入集合。按 Z 撤销。'],
  tagged: ['Tagged. Z to undo.', '已打标。按 Z 撤销。'],
  trashed: ['Moved to trash. Z to undo.', '已移至回收站。按 Z 撤销。'],
  undone: ['Last action undone.', '已撤销上一步操作。'],
  paused: ['Queue paused.', '已暂停队列。'],
  cleared: ['Queue reset.', '已重置队列。'],
  empty: ['No items to triage in this view.', '当前视图没有可分诊的条目。'],
  failed: [
    'Could not complete this action. Check the item and try again.',
    '操作未完成，请检查条目后重试。',
  ],
  saveError: ['Could not save the local queue.', '无法保存本地分诊队列。'],
} as const;

interface Options {
  host: WorkspaceHost;
  language: Language;
  snapshot(): { scope: string; rows: readonly Row[] };
  mode(active: boolean): void;
  render(): void;
  focusItem(): boolean;
  refresh(): void;
  picker(kind: 'move' | 'tag'): void;
  open(row: Row): void;
  status(message: string, error?: boolean): void;
}

export function createTriageControls(doc: Document, store: TriageStore, options: Options) {
  const { host, language } = options;
  const window = doc.defaultView;
  const zh = language === 'zh-CN';
  const t = messages(words, language);
  const queue = new TriageQueue(store);
  let active = false;
  let saving = false;
  let disposed = false;
  let ready = false;
  let feedbackTimer: number | undefined;
  const shortcuts = new Map<string, HTMLButtonElement>();

  function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '') {
    const node = doc.createElementNS(
      'http://www.w3.org/1999/xhtml',
      tag,
    ) as HTMLElementTagNameMap[K];
    node.className = className;
    return node;
  }

  function button(name: keyof typeof words, run: () => void, key?: string) {
    const node = element('button', 'zb-tool');
    node.type = 'button';
    node.dataset.triage = name;
    node.textContent = t(name);
    if (key) {
      const hint = element('kbd');
      hint.textContent = key === 'ArrowLeft' ? '←' : key === 'ArrowRight' ? '→' : key;
      hint.setAttribute('aria-hidden', 'true');
      node.prepend(hint);
      node.title = `${t(name)} · ${hint.textContent}`;
      node.setAttribute('aria-keyshortcuts', key);
      shortcuts.set(key.toLowerCase(), node);
    }
    node.addEventListener('click', () => {
      // Keep keyboard control when a step disables its own button.
      if (key || name === 'review') actions.focus({ preventScroll: true });
      run();
    });
    return node;
  }

  const trigger = button('start', () => toggle());
  trigger.dataset.action = 'triage';
  const bar = element('div', 'zb-triage-bar');
  const position = element('strong');
  const progress = element('progress');
  progress.setAttribute('aria-label', t('triage'));
  const counts = element('span', 'zb-triage-counts');
  const pause = button('pause', () => toggle());
  const reset = button('reset', () => toggle(true));
  bar.append(position, progress, counts, pause, reset);
  const complete = element('div', 'zb-triage-complete');
  const title = element('h2');
  title.textContent = t('complete');
  const summary = element('p');
  const completeActions = element('div', 'zb-triage-complete-actions');
  const back = button('back', () => toggle());
  const skipped = button('review', () => visit(queue.adjacent(1, true, -1)));
  completeActions.append(back, skipped);
  complete.append(title, summary, completeActions);
  const feedback = element('div', 'zb-triage-feedback');
  feedback.setAttribute('role', 'status');
  const actions = element('div', 'zb-triage-actions');
  actions.setAttribute('role', 'group');
  actions.tabIndex = -1;
  actions.setAttribute('aria-label', t('triage'));
  const previous = button('previous', () => visit(queue.adjacent(-1)), 'ArrowLeft');
  const next = button('next', () => visit(queue.adjacent(1)), 'ArrowRight');
  const keep = button('keep', () => decide('processed'), 'K');
  const skip = button('skip', () => decide('skipped'), 'S');
  const move = button('move', () => options.picker('move'), 'M');
  const tag = button('tag', () => options.picker('tag'), 'T');
  const open = button('open', () => options.open(queue.current!), 'O');
  const trash = button('trash', () => void change('trashed', () => queue.trash(host)), 'X');
  const undo = button('undo', () => void change('undone', () => queue.undo(host)), 'Z');
  actions.append(previous, keep, skip, move, tag, open, trash, undo, next);
  bar.hidden = actions.hidden = complete.hidden = true;
  updateTrigger();

  function updateTrigger() {
    const saved = queue.position;
    trigger.textContent = saved ? `${t('resume')} (${saved.current}/${saved.total})` : t('start');
    trigger.hidden = active;
    actions.hidden = bar.hidden = !active;
    complete.hidden = true;
  }

  function focus() {
    if (!active || disposed) return;
    if (!complete.hidden && !back.disabled) back.focus({ preventScroll: true });
    else if (!options.focusItem()) actions.focus({ preventScroll: true });
  }

  function announce(message?: keyof typeof words, error = false) {
    window?.clearTimeout(feedbackTimer);
    feedbackTimer = undefined;
    feedback.textContent = message ? t(message) : '';
    feedback.toggleAttribute('data-error', Boolean(message && error));
    if (message)
      feedbackTimer = window?.setTimeout(() => {
        feedbackTimer = undefined;
        feedback.textContent = '';
        feedback.removeAttribute('data-error');
      }, 6500);
  }

  function toggle(clear = false) {
    if (saving || disposed) return;
    options.status('');
    try {
      if (active) queue.leave(clear);
      else if (!queue.position) {
        const { scope, rows } = options.snapshot();
        if (!queue.start(scope, rows)) return announce('empty');
      }
    } catch {
      return announce('saveError', true);
    }
    active = !active;
    ready = false;
    updateTrigger();
    options.mode(active);
    if (active) {
      announce();
      focus();
    } else {
      trigger.focus({ preventScroll: true });
      announce(clear ? 'cleared' : queue.position?.done ? undefined : 'paused');
    }
  }

  function visit(index: number | undefined) {
    if (index === undefined) return;
    announce();
    queue.visit(index);
    options.render();
    focus();
  }

  function decide(mark: 'processed' | 'skipped') {
    queue.decide(mark);
    options.render();
    focus();
    announce(mark === 'processed' ? 'kept' : 'deferred');
  }

  // Native Notifier can fire before a save resolves. Publish one fresh catalog after
  // the inverse and cursor have been recorded, never skip a just-trashed row twice.
  async function change(
    message: 'trashed' | 'undone' | 'moved' | 'tagged',
    operation: () => Promise<void>,
  ) {
    if (!ready || saving || disposed) return;
    saving = true;
    ready = false;
    paint();
    announce();
    try {
      await operation();
      if (!disposed) announce(message);
    } catch {
      if (!disposed) announce('failed', true);
    } finally {
      saving = false;
      if (!disposed) options.refresh();
    }
  }

  function paint() {
    const { current, total, done } = queue.position!;
    const row = queue.current;
    const { processed, skipped: deferred, unavailable } = queue.counts;
    position.textContent = `${current}/${total}`;
    progress.max = total;
    progress.value = processed + deferred + unavailable;
    counts.textContent = zh
      ? `已处理 ${processed} · 跳过 ${deferred}`
      : `${processed} processed · ${deferred} skipped`;
    if (ready && unavailable)
      counts.append(zh ? ` · 失效 ${unavailable}` : ` · ${unavailable} unavailable`);
    bar.setAttribute('aria-busy', String(!ready));
    pause.disabled = reset.disabled = saving;
    complete.hidden = !(ready || saving) || !done;
    skipped.disabled = back.disabled = saving;
    if (done) summary.textContent = counts.textContent;
    skipped.hidden = !done || queue.adjacent(1, true, -1) === undefined;
    previous.disabled = !ready || queue.adjacent(-1) === undefined;
    next.disabled = !ready || queue.adjacent(1) === undefined;
    keep.disabled = skip.disabled = !ready || !row;
    keep.setAttribute('aria-pressed', String(queue.mark === 'processed'));
    skip.setAttribute('aria-pressed', String(queue.mark === 'skipped'));
    move.disabled = tag.disabled = !ready || !row?.writable;
    trash.disabled = tag.disabled || !host.lifecycle;
    open.disabled = !ready || !row?.pdf;
    undo.disabled = !ready || !queue.canUndo;
  }

  return {
    trigger,
    bar,
    actions,
    complete,
    feedback,
    focus,
    // Gecko's accessor caches can retain a per-mount getter and its entire DOM.
    active: () => active,
    saving: () => saving,
    source: () => queue.source,
    label: () => (active ? t('pause') : trigger.textContent!),
    toggle,
    sync(catalog?: Catalog) {
      if (!saving) {
        if (catalog) queue.sync(catalog);
        ready = !!catalog;
      }
      paint();
      return queue.current;
    },
    key(key: string) {
      const control = shortcuts.get(key.toLowerCase());
      if (!control) return false;
      control.click();
      return true;
    },
    move(row: Row, destination: LibraryScope) {
      if (row.id === queue.current?.id && destination.id !== queue.source)
        void change('moved', () => queue.move(host, destination));
    },
    tag(row: Row, value: string) {
      if (row.id === queue.current?.id) void change('tagged', () => queue.tag(host, value));
    },
    dispose() {
      disposed = true;
      announce();
    },
  };
}
