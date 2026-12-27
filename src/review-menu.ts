import { NATIVE_COLUMNS, type Column, type LibraryScope } from './contracts';
import type { Language } from './i18n';
import type { Popover } from './popover';
import { resolveCiteKeys, type CiteKeys } from './review-citekeys';
import { reviewText, type ReviewData, type ReviewFormat } from './review-export';
import type { ReviewHost } from './review-native';
import { CITE_COMMANDS, defaultReviewSettings, REVIEW_FORMATS } from './review-preferences';
import { withChevron } from './select-chevron';

interface Options {
  language: Language;
  popovers: Popover;
  review?: ReviewHost;
  snapshot(): ReviewData;
  selected(): ReadonlySet<number>;
  destination(): LibraryScope | undefined;
  copy?(text: string): void | boolean;
  openNote?(id: number): Promise<void>;
  status(text: string, error?: boolean): void;
}

const NO_CITATIONS: CiteKeys = { keys: new Map(), fallback: 0, invalid: 0 };

function counted(value: number, noun: string): string {
  return `${value} ${noun}${value === 1 ? '' : 's'}`;
}

export function createReviewMenu(doc: Document, options: Options) {
  const { review, popovers, status } = options;
  const zh = options.language === 'zh-CN';
  const label = zh ? '导出视图' : 'Export view';
  function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', part = '') {
    const node = doc.createElementNS(
      'http://www.w3.org/1999/xhtml',
      tag,
    ) as HTMLElementTagNameMap[K];
    if (part) node.className = `zb-review-${part}`;
    if (text) node.textContent = text;
    return node;
  }
  function button(action: string, text: string, run: () => void) {
    const node = el('button', text);
    node.type = 'button';
    node.dataset.export = action;
    node.addEventListener('click', run);
    return node;
  }
  function select(action: string, name: string, values: [string, string][]) {
    const node = el('select');
    node.dataset.export = action;
    node.setAttribute('aria-label', name);
    for (const [value, text] of values) node.append(option(value, text));
    return node;
  }
  function option(value: string, text: string) {
    const node = el('option', text);
    node.value = value;
    return node;
  }
  function input(action: string, name: string, limit: number) {
    const node = el('input');
    node.type = 'text';
    node.dataset.export = action;
    node.setAttribute('aria-label', name);
    node.maxLength = limit;
    return node;
  }
  const trigger = el('button', label);
  trigger.type = 'button';
  trigger.className = 'zb-tool zb-review-export';
  trigger.dataset.action = 'export';
  trigger.title = label;
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.addEventListener('click', () => open(trigger));
  let writing = false;

  function open(previous = doc.activeElement as HTMLElement | null) {
    if (trigger.disabled || writing) return;
    if (trigger.getAttribute('aria-expanded') === 'true') {
      popovers.close();
      return;
    }
    const source = options.snapshot();
    const selected = options.selected();
    const checked = selected.size
      ? source.sections
          .map((section) => ({
            ...section,
            rows: section.rows.filter((row) => selected.has(row.id)),
          }))
          .filter((section) => section.rows.length)
      : [];
    const target = options.destination();
    const settings = review?.store.read(source.columns) ?? defaultReviewSettings(source.columns);
    const available = new Set<Column>([...source.columns, ...NATIVE_COLUMNS]);
    const menu = el('div', '', 'menu');
    menu.classList.add('zb-pane');
    menu.setAttribute('aria-label', label);
    const top = el('div', '', 'top');
    const format = select(
      'format',
      zh ? '导出格式' : 'Export format',
      Object.entries(REVIEW_FORMATS),
    );
    format.value = settings.format;
    format.addEventListener('change', () => {
      settings.format = format.value as ReviewFormat;
      update();
    });
    const scope = select('scope', zh ? '导出范围' : 'Export scope', [
      ['all', zh ? '全部筛选结果' : 'All matching rows'],
    ]);
    if (checked.length) {
      scope.prepend(
        option('selected', zh ? `已选条目 (${selected.size})` : `Selected (${selected.size})`),
      );
      scope.value = 'selected';
    }
    scope.addEventListener('change', () => {
      citations = undefined;
      update(false);
    });
    top.append(
      el('h2', label, 'title'),
      withChevron(scope),
      withChevron(format),
      button('close', zh ? '关闭' : 'Close', () => popovers.close()),
    );

    const presets = el('div', '', 'presets');
    const preset = select('preset', zh ? '列预设' : 'Column preset', []);
    const name = input('name', zh ? '预设名称' : 'Preset name', 80);
    name.placeholder = zh ? '预设名称' : 'Preset name';
    const savePreset = button('save-preset', zh ? '保存预设' : 'Save preset', () => {
      const title = name.value.trim();
      const existing = settings.presets.find((p) => p.name === title);
      if (existing) existing.columns = [...columns];
      else settings.presets.push({ name: title, columns: [...columns] });
      settings.preset = title;
      settings.columns = [...columns];
      preset.focus();
      refreshPresets();
      update();
      if (!feedback.textContent)
        feedback.textContent = zh ? '已保存列预设。' : 'Column preset saved.';
    });
    const removePreset = button('delete-preset', zh ? '删除' : 'Delete', () => {
      settings.presets = settings.presets.filter((p) => p.name !== settings.preset);
      settings.preset = '';
      preset.focus();
      refreshPresets();
      update();
      if (!feedback.textContent)
        feedback.textContent = zh ? '已删除列预设。' : 'Column preset removed.';
    });
    function refreshPresets() {
      preset.replaceChildren(
        option('', zh ? '自选列' : 'Custom columns'),
        ...settings.presets.map((p) => option(p.name, p.name)),
      );
      preset.value = settings.preset;
      name.value = '';
      removePreset.disabled = !settings.preset;
    }
    preset.addEventListener('change', () => {
      const chosen = settings.presets.find((p) => p.name === preset.value);
      settings.preset = chosen?.name ?? '';
      if (chosen) settings.columns = [...chosen.columns];
      refreshPresets();
      update();
      renderColumns();
    });
    name.addEventListener('input', () => {
      savePreset.disabled = !name.value.trim() || !columns.length;
    });
    name.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        savePreset.click();
      }
    });
    const reset = button('reset', zh ? '恢复当前视图列' : 'Use view columns', () =>
      changeColumns([...source.columns]),
    );
    presets.append(withChevron(preset), name, savePreset, removePreset, reset);

    const body = el('div', '', 'body');
    const list = el('div', '', 'columns');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', zh ? '导出列和顺序' : 'Export columns and order');
    let columns: Column[];
    function changeColumns(next: Column[], focus?: Column, action?: string) {
      settings.columns = next;
      if (focus && settings.preset && !name.value) name.value = settings.preset;
      settings.preset = '';
      preset.value = '';
      removePreset.disabled = true;
      update();
      renderColumns(focus, action);
    }
    function renderColumns(focus?: Column, action?: string) {
      const order = new Set([...columns, ...available]);
      const fragment = doc.createDocumentFragment();
      let restore: HTMLElement | undefined;
      let index = 0;
      for (const column of order) {
        const position = index++;
        const row = el('div', '', 'column');
        row.dataset.column = column;
        const caption = column === 'citationKey' ? 'Citation Key' : source.columnName(column);
        const field = el('input');
        field.type = 'checkbox';
        field.checked = position < columns.length;
        field.addEventListener('change', () =>
          changeColumns(
            field.checked ? [...columns, column] : columns.filter((c) => c !== column),
            column,
          ),
        );
        const title = el('label');
        title.append(field, el('span', caption));
        row.append(title);
        if (column === focus) restore = field;
        if (field.checked) {
          for (const delta of [-1, 1]) {
            const direction = delta < 0 ? 'up' : 'down';
            const to = position + delta;
            const move = button(direction, delta < 0 ? '↑' : '↓', () => {
              const next = [...columns];
              next[position] = next[to]!;
              next[to] = column;
              changeColumns(next, column, direction);
            });
            move.disabled = to < 0 || to >= columns.length;
            move.setAttribute(
              'aria-label',
              zh ? `${delta < 0 ? '上移' : '下移'} ${caption}` : `Move ${caption} ${direction}`,
            );
            if (column === focus && direction === action && !move.disabled) restore = move;
            row.append(move);
          }
        }
        fragment.append(row);
      }
      list.replaceChildren(fragment);
      if (restore) restore.focus();
      else list.scrollTop = 0;
    }

    const output = el('div', '', 'output');
    const layout = el('div', '', 'options');
    const placeholderLabel = el('label', zh ? '空值' : 'Empty');
    const placeholder = input('placeholder', zh ? '空值占位符' : 'Empty value', 24);
    placeholder.value = settings.placeholder;
    placeholder.addEventListener('input', () => {
      settings.placeholder = placeholder.value;
      update();
    });
    placeholderLabel.append(placeholder);
    function toggle(key: 'header' | 'skeleton' | 'wrap' | 'pandoc', text: string) {
      const node = el('label');
      const check = el('input');
      check.type = 'checkbox';
      check.dataset.export = key;
      check.checked = settings[key];
      check.addEventListener('change', () => {
        settings[key] = check.checked;
        update();
      });
      node.append(check, el('span', text));
      return node;
    }
    const skeleton = toggle('skeleton', zh ? '表格骨架' : 'Table float');
    const wrap = toggle('wrap', zh ? '长列换行' : 'Wrap text');
    layout.append(placeholderLabel, toggle('header', zh ? '表头' : 'Header'), skeleton, wrap);
    const references = el('div', '', 'options');
    const citation = select('citation', zh ? '引文位置' : 'Citations', [
      ['none', zh ? '不含引文' : 'No citations'],
      ['column', zh ? '单独引文列' : 'Reference column'],
      ['inline', zh ? '引文并入首列' : 'Cite in first column'],
    ]);
    citation.addEventListener('change', () => {
      if (citation.value !== 'none')
        settings.citation = citation.value === 'inline' ? 'inline' : 'column';
      if (citation.value === 'none') changeColumns(columns.filter((c) => c !== 'citationKey'));
      else if (!columns.includes('citationKey')) changeColumns([...columns, 'citationKey']);
      else update();
    });
    const command = select(
      'command',
      zh ? '引文命令' : 'Citation command',
      CITE_COMMANDS.map((cmd) => [cmd, `\\${cmd}`]),
    );
    command.value = settings.command;
    command.addEventListener('change', () => {
      settings.command = command.value as typeof settings.command;
      update();
    });
    const pandoc = toggle('pandoc', 'Pandoc [@key]');
    const commandControl = withChevron(command);
    references.append(withChevron(citation), commandControl, pandoc);
    const preview = el('pre', '', 'preview');
    preview.setAttribute('aria-label', zh ? '导出预览' : 'Export preview');
    preview.tabIndex = 0;
    output.append(layout, references, preview);
    body.append(list, output);

    const info = el('div', '', 'info');
    const summary = el('strong', '', 'summary');
    const hint = el('span', '', 'hint');
    info.append(summary, hint);
    const feedback = el('div', '', 'feedback');
    feedback.setAttribute('role', 'status');
    const actions = el('div', '', 'actions');
    const note = button(
      'note',
      zh ? '生成 Zotero 综述笔记' : 'Create Zotero review note',
      () => void deliver('note'),
    );
    const copy = button('copy', zh ? '复制' : 'Copy', () => void deliver('copy'));
    const save = button('save', zh ? '保存…' : 'Save…', () => void deliver('save'));
    actions.append(note, copy, save);
    menu.append(top, presets, body, info, feedback, actions);
    let data: ReviewData;
    let citations: CiteKeys | undefined;
    let text = '';
    function update(persist = true) {
      columns = settings.columns.filter((column) => available.has(column));
      const skipped = settings.columns.length - columns.length;
      const sections = scope.value === 'selected' ? checked : source.sections;
      data = { ...source, columns, sections };
      const count = sections.reduce((n, section) => n + section.rows.length, 0);
      const hasKey = columns.includes('citationKey');
      const { format } = settings;
      const caption = REVIEW_FORMATS[format];
      citation.value = hasKey ? settings.citation : 'none';
      commandControl.hidden = !hasKey || format !== 'latex';
      skeleton.hidden = wrap.hidden = format !== 'latex';
      pandoc.hidden = !hasKey || format !== 'markdown';
      const messages: string[] = [];
      if (skipped)
        messages.push(
          zh ? `已跳过 ${skipped} 个失效列` : `Skipped ${counted(skipped, 'unavailable column')}`,
        );
      if (!columns.length) messages.push(zh ? '请勾选导出列' : 'Select a column');
      if (hasKey) {
        citations ??= resolveCiteKeys(sections, review?.lookup);
        if (citations.fallback)
          messages.push(
            zh ? `${citations.fallback} 条使用回退键` : counted(citations.fallback, 'fallback key'),
          );
        if (citations.invalid)
          messages.push(
            zh
              ? `${citations.invalid} 条键无效或重复`
              : counted(citations.invalid, 'invalid or duplicate key'),
          );
      }
      const merged = hasKey && settings.citation === 'inline' && columns.length > 1;
      const width =
        columns.length -
        Number(merged) +
        Number(format === 'csv' && sections.some((s) => s.label !== undefined));
      summary.textContent = zh
        ? `${count} 行 · ${width} 列`
        : `${counted(count, 'row')} · ${counted(width, 'column')}`;
      hint.textContent = messages.join(' · ');
      text =
        columns.length && count
          ? reviewText(data, format, settings, citations ?? NO_CITATIONS)
          : '';
      preview.textContent = text;
      preview.scrollTop = preview.scrollLeft = 0;
      copy.disabled = !text || !options.copy;
      save.disabled = !text || !review;
      note.disabled = !text || !review || !target?.writable || target.kind === 'trash';
      note.title =
        !target?.writable || target.kind === 'trash'
          ? zh
            ? '请选择可写文库或集合。'
            : 'Select a writable library or collection.'
          : '';
      savePreset.disabled = !name.value.trim() || !columns.length;
      for (const [node, action] of [
        [copy, 'copy'],
        [save, 'save'],
      ] as const) {
        node.dataset.export = `${action}-${format}`;
        node.setAttribute('aria-label', `${node.textContent} ${caption}`);
      }
      feedback.textContent = '';
      if (persist) remember();
    }

    let remembered = false;
    function remember() {
      try {
        review?.store.write(settings);
        remembered = true;
      } catch {
        feedback.textContent = zh
          ? '无法记住本次选项，仍可导出。'
          : 'Could not remember options. Export is still available.';
      }
    }

    async function deliver(action: 'copy' | 'save' | 'note') {
      if (writing || !text) return;
      writing = true;
      feedback.textContent = '';
      if (!remembered) remember();
      const { format } = settings;
      const caption = `${REVIEW_FORMATS[format]}${zh ? ' 表格' : ' table'} (${summary.textContent})`;
      const report = (message: string) => {
        if (popovers.isOpen(menu)) feedback.textContent = message;
        else if (trigger.isConnected) status(message);
      };
      try {
        if (action === 'copy') {
          const copied = options.copy!(text);
          if (copied === false) report(zh ? '未能导出当前视图。' : 'Could not export this view.');
          else report(zh ? `已复制 ${caption}` : `Copied ${caption}`);
        } else if (action === 'save') {
          if (await review!.save(data, format, text))
            report(zh ? `已保存 ${caption}` : `Saved ${caption}`);
        } else {
          popovers.close();
          const id = await review!.note(data, target!);
          if (!trigger.isConnected) return;
          status(zh ? '已创建综述笔记。' : 'Review note created.');
          try {
            await options.openNote?.(id);
          } catch {
            status(zh ? '笔记已保存，请在文库中打开。' : 'Note saved. Open it in the library.');
          }
        }
      } catch {
        report(zh ? '未能导出当前视图。' : 'Could not export this view.');
      } finally {
        writing = false;
      }
    }
    menu.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey) return;
      const controls = menu.querySelectorAll<HTMLElement>(
        'button:enabled, select:enabled, input:enabled, [tabindex="0"]',
      );
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (doc.activeElement !== (event.shiftKey ? first : last)) return;
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    });
    refreshPresets();
    update(false);
    renderColumns();
    popovers.open(trigger, menu, {
      initialFocus: () => format,
      returnFocus: () => {
        if (previous?.isConnected && previous !== doc.body && !previous.matches(':disabled'))
          return previous;
        return trigger.disabled ? trigger.closest<HTMLElement>('.zb-workspace') : trigger;
      },
    });
  }
  return { trigger, open };
}
