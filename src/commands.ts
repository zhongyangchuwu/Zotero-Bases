import { pinyin } from 'pinyin-pro';
import type { LibraryScope, Row, View, ViewLayout } from './contracts';
import type { GlobalPreferences } from './global-preferences';
import type { Language } from './i18n';
import type { Popover } from './popover';

interface Command {
  label: string;
  kind: string;
  alias?: string;
  value?: string;
  keys?: string[];
  run(): void;
}
interface Actions {
  language: Language;
  popovers: Popover;
  triage?: {
    active(): boolean;
    label(): string;
    source(): string | undefined;
    toggle(): void;
  };
  views(): readonly View[];
  viewName(view: View): string;
  scopes(): readonly LibraryScope[];
  rows(): readonly Row[];
  select(id: string): void;
  navigate(id: string): void;
  layout(layout: ViewLayout): void;
  theme(theme: GlobalPreferences['appearance']): void;
  exportView(): void;
  move(rows: readonly Row[], scope: LibraryScope): void;
  tag(rows: readonly Row[], value: string): void;
  pdf(row: Row): void;
  cite(rows: readonly Row[]): void;
}

function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\p{M}\s\p{P}]/gu, '')
    .toLowerCase();
}

function score(needle: string, target: string): number {
  if (needle === target) return 0;
  const at = target.indexOf(needle);
  if (at >= 0) return at === 0 ? 1 : 2;
  let index = -1;
  for (const char of needle) {
    index = target.indexOf(char, index + 1);
    if (index === -1) return Infinity;
  }
  return 3 + index - needle.length;
}

const han = /\p{Script=Han}/u;
function rank(entry: Command, needle: string): number {
  if (!entry.keys) {
    const keys = [normalize(entry.label), normalize(entry.alias ?? '')];
    if (han.test(entry.label)) {
      const parts = pinyin(entry.label, { type: 'array', toneType: 'none', v: true });
      keys.push(normalize(parts.join('')), normalize(parts.map((part) => part[0]).join('')));
    }
    entry.keys = keys;
  }
  let best = Infinity;
  for (const key of entry.keys) best = Math.min(best, score(needle, key));
  return best;
}

export function createCommands(doc: Document, actions: Actions) {
  const zh = actions.language === 'zh-CN';
  const { popovers } = actions;
  const modifier = doc.defaultView?.navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl+';
  const title = zh ? '命令面板' : 'Command palette';
  function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') {
    const node = doc.createElementNS(
      'http://www.w3.org/1999/xhtml',
      tag,
    ) as HTMLElementTagNameMap[K];
    node.className = className;
    node.textContent = text;
    return node;
  }
  const trigger = el('button', 'zb-tool zb-command-trigger', `${modifier}K`);
  trigger.type = 'button';
  trigger.title = `${title} · ${modifier}K`;
  trigger.setAttribute('aria-label', title);
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.dataset.action = 'commands';
  trigger.addEventListener('click', () => open());

  function open(previous?: HTMLElement, picker?: 'move' | 'tag') {
    const pane = el('div', 'zb-pane zb-commands');
    const { triage } = actions;
    const triaging = triage?.active();
    const source = triaging ? triage?.source() : undefined;
    if (picker) pane.classList.add('zb-triage-picker');
    pane.setAttribute('aria-label', title);
    const field = el('input', 'zb-command-input');
    field.type = 'text';
    field.autocomplete = 'off';
    field.spellcheck = false;
    field.setAttribute('role', 'combobox');
    field.setAttribute('aria-expanded', 'true');
    field.setAttribute('aria-label', title);
    const list = el('div', 'zb-command-list');
    list.setAttribute('role', 'listbox');
    const hint = el(
      'div',
      'zb-command-hint',
      zh ? '↑ ↓ 选择　Enter 执行　Esc 关闭' : '↑ ↓ Select　Enter Run　Esc Close',
    );
    const heading = el('div', 'zb-command-heading');
    heading.append(field, el('kbd', '', 'Esc'));
    pane.append(heading, list, hint);
    const commands: Command[] = [];
    let candidates = commands;
    let matches: Command[] = [];
    let index = 0;
    let addingTag = false;
    const rows = actions.rows();
    const scopes = actions.scopes();
    const usable = rows.filter((row) => !row.deleted);
    const writable = usable.filter((row) => row.writable);
    const item = zh ? '条目' : 'Items';
    const target = usable.find((row) => row.pdf);
    const prompt = zh ? '搜索视图、集合或命令…' : 'Search views, collections or commands…';
    field.placeholder = prompt;
    function run(action: () => void) {
      popovers.close(false);
      if (previous?.isConnected) previous.focus({ preventScroll: true });
      else trigger.focus({ preventScroll: true });
      action();
    }
    function step(entries: Command[], placeholder: string, tags = false) {
      candidates = entries;
      addingTag = tags;
      field.placeholder = placeholder;
      field.value = '';
      field.focus();
      search();
    }
    if (triage)
      commands.push({
        kind: zh ? '分诊' : 'Triage',
        label: triage.label(),
        alias: 'triage queue 分诊',
        value: 'triage',
        run: () => run(triage.toggle),
      });
    if (target)
      commands.push({
        kind: item,
        label: zh ? '打开 PDF' : 'Open PDF',
        alias: 'open pdf',
        value: 'pdf',
        run: () => run(() => actions.pdf(target)),
      });
    if (writable.length) {
      const destinations = scopes.filter(
        (scope) =>
          scope.kind === 'collection' &&
          scope.id !== source &&
          scope.writable &&
          writable.some((row) => row.libraryID === scope.libraryID),
      );
      const move = zh ? '移入集合' : 'Move to collection';
      if (destinations.length || picker === 'move')
        commands.push({
          kind: item,
          label: move,
          alias: 'move collection',
          value: 'move',
          run: () =>
            step(
              destinations.map((scope) => ({
                kind: move,
                label: scope.label,
                alias: scope.name,
                value: scope.id,
                run: () => run(() => actions.move(rows, scope)),
              })),
              move,
            ),
        });
      const tag = zh ? '添加标签' : 'Add tag';
      commands.push({
        kind: item,
        label: tag,
        alias: 'tag',
        value: 'tag',
        run: () => step([], tag, true),
      });
    }
    if (usable.length)
      commands.push({
        kind: item,
        label: zh ? '复制引用' : 'Copy citation',
        alias: 'citation quick copy',
        value: 'cite',
        run: () => run(() => actions.cite(usable)),
      });
    if (!triaging)
      commands.push({
        kind: zh ? '综述' : 'Review',
        label: zh ? '导出视图' : 'Export view',
        alias: 'export matrix markdown latex booktabs typst csv note 矩阵',
        value: 'export',
        run: () => run(actions.exportView),
      });
    if (!triaging)
      for (const [layout, en, cn] of [
        ['table', 'Table', '表格'],
        ['board', 'Board', '看板'],
        ['digest', 'Digest', '摘要流'],
        ['gallery', 'Gallery', '画廊'],
      ] as const) {
        commands.push({
          kind: zh ? '布局' : 'Layout',
          label: zh ? cn : en,
          alias: layout === 'digest' ? 'digest feed' : en,
          value: layout,
          run: () => run(() => actions.layout(layout)),
        });
      }
    for (const theme of ['classic', 'terminal', 'modern'] as const) {
      commands.push({
        kind: zh ? '主题' : 'Theme',
        label: theme[0]!.toUpperCase() + theme.slice(1),
        value: theme,
        run: () => run(() => actions.theme(theme)),
      });
    }
    if (!triaging)
      for (const view of actions.views())
        commands.push({
          kind: zh ? '视图' : 'View',
          label: actions.viewName(view),
          value: view.id,
          run: () => run(() => actions.select(view.id)),
        });
    if (!triaging)
      for (const scope of scopes)
        commands.push({
          kind: zh ? '跳转' : 'Go to',
          label: scope.label,
          value: scope.id,
          run: () => run(() => actions.navigate(scope.id)),
        });

    function choose(position: number) {
      if (!matches.length) return;
      index = (position + matches.length) % matches.length;
      if (index >= list.childElementCount) appendThrough(index + 1);
      const row = list.children[index] as HTMLElement | undefined;
      if (!row) return;
      list.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected', 'false');
      row.setAttribute('aria-selected', 'true');
      field.setAttribute('aria-activedescendant', row.id);
      row.scrollIntoView?.({ block: 'nearest' });
    }
    function appendThrough(limit: number) {
      for (let i = list.childElementCount; i < Math.min(matches.length, limit); i++) {
        const command = matches[i]!;
        const choice = el('button', 'zb-command-choice');
        choice.type = 'button';
        choice.id = `${list.id}-${i}`;
        choice.dataset.command = command.value ?? '';
        choice.tabIndex = -1;
        choice.setAttribute('role', 'option');
        choice.append(el('span', 'zb-command-label', command.label), el('small', '', command.kind));
        choice.addEventListener('pointermove', () => {
          if (index !== i) choose(i);
        });
        choice.addEventListener('click', command.run);
        list.append(choice);
      }
    }
    list.addEventListener('scroll', () => {
      if (list.scrollHeight - list.scrollTop - list.clientHeight < 80)
        appendThrough(list.childElementCount + 40);
    });
    function paint() {
      list.replaceChildren();
      list.scrollTop = 0;
      field.removeAttribute('aria-activedescendant');
      appendThrough(40);
      if (!matches.length)
        list.append(
          el(
            'div',
            'zb-empty',
            addingTag ? field.placeholder : zh ? '无匹配命令' : 'No matching commands',
          ),
        );
      choose(0);
    }
    function search() {
      const text = field.value.trim();
      const needle = normalize(text);
      if (addingTag) {
        matches = text
          ? [
              {
                label: text,
                kind: field.placeholder,
                run: () => run(() => actions.tag(rows, text)),
              },
            ]
          : [];
      } else if (!needle) matches = candidates;
      else {
        matches = candidates
          .map((entry) => ({ entry, weight: rank(entry, needle) }))
          .filter((result) => Number.isFinite(result.weight))
          .sort((a, b) => a.weight - b.weight)
          .map((result) => result.entry);
      }
      paint();
    }
    field.addEventListener('input', search);
    field.addEventListener('keydown', (event) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp')
        choose(index + (event.key === 'ArrowDown' ? 1 : -1));
      else if (event.key === 'Enter') matches[index]?.run();
      else if (event.key === 'Backspace' && !field.value && candidates !== commands)
        step(commands, prompt);
      else return;
      event.preventDefault();
      event.stopPropagation();
    });
    const bounds = trigger.closest('.zb-workspace')!.getBoundingClientRect();
    popovers.open(trigger, pane, {
      point: { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height * 0.13 },
      initialFocus: () => field,
      returnFocus: () => (previous?.isConnected ? previous : trigger),
    });
    list.id = `${pane.id}-list`;
    field.setAttribute('aria-controls', list.id);
    if (picker) commands.find((command) => command.value === picker)?.run();
    else search();
  }
  return {
    trigger,
    open,
    setBindingClaimed(claimed: boolean) {
      trigger.textContent = claimed ? title : `${modifier}K`;
      trigger.title = claimed ? title : `${title} · ${modifier}K`;
    },
  };
}
