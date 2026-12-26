import type { LibraryScope } from './contracts';
import type { Language } from './i18n';
import type { Popover } from './popover';
import { reviewText, type ReviewData } from './review-export';
import type { ReviewHost } from './review-native';

interface Options {
  language: Language;
  popovers: Popover;
  review?: ReviewHost;
  snapshot(): ReviewData;
  destination(): LibraryScope | undefined;
  copy?(text: string): void;
  openNote?(id: number): Promise<void>;
  status(text: string, error?: boolean): void;
}

export function createReviewMenu(doc: Document, options: Options) {
  const { review, popovers, status } = options;
  const zh = options.language === 'zh-CN';
  const label = zh ? '导出视图' : 'Export view';
  function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '') {
    const node = doc.createElementNS(
      'http://www.w3.org/1999/xhtml',
      tag,
    ) as HTMLElementTagNameMap[K];
    node.textContent = text;
    return node;
  }
  const trigger = el('button', label);
  trigger.type = 'button';
  trigger.className = 'zb-tool zb-review-export';
  trigger.dataset.action = 'export';
  trigger.title = label;
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.addEventListener('click', open);
  let writing = false;
  function open() {
    if (trigger.disabled || writing) return;
    const menu = el('div');
    menu.className = 'zb-pane zb-review-menu';
    menu.setAttribute('aria-label', label);
    const item = (action: string, name: string, run: (data: ReviewData) => Promise<void>) => {
      const button = el('button', name);
      button.type = 'button';
      button.dataset.export = action;
      button.addEventListener('click', async () => {
        if (writing || trigger.disabled) return;
        const data = options.snapshot();
        popovers.close();
        writing = true;
        status('');
        try {
          await run(data);
        } catch {
          status(zh ? '未能导出当前视图。' : 'Could not export this view.', true);
        } finally {
          writing = false;
        }
      });
      return button;
    };
    for (const [format, caption] of [
      ['markdown', 'Markdown'],
      ['latex', 'LaTeX'],
      ['csv', 'CSV'],
    ] as const) {
      const line = el('div');
      line.className = 'zb-review-format';
      const copy = item(`copy-${format}`, zh ? '复制' : 'Copy', async (data) => {
        options.copy!(reviewText(data, format));
        status(zh ? `已复制 ${caption}。` : `Copied ${caption}.`);
      });
      copy.disabled = !options.copy;
      const save = item(`save-${format}`, zh ? '保存…' : 'Save…', async (data) => {
        if (await review!.save(data, format))
          status(zh ? `已保存 ${caption}。` : `Saved ${caption}.`);
      });
      save.disabled = !review;
      for (const button of [copy, save])
        button.setAttribute('aria-label', `${button.textContent} ${caption}`);
      line.append(el('strong', caption), copy, save);
      menu.append(line);
    }
    const target = options.destination();
    const note = item(
      'note',
      zh ? '生成 Zotero 综述笔记' : 'Create Zotero review note',
      async (data) => {
        const id = await review!.note(data, target!);
        if (!trigger.isConnected) return;
        status(zh ? '已创建综述笔记。' : 'Review note created.');
        try {
          await options.openNote?.(id);
        } catch {
          status(zh ? '笔记已保存，请在文库中打开。' : 'Note saved. Open it in the library.');
        }
      },
    );
    note.disabled = !review || !target?.writable || target.kind === 'trash';
    if (note.disabled)
      note.title = zh ? '请选择可写文库或集合。' : 'Select a writable library or collection.';
    menu.append(note);
    popovers.open(trigger, menu, { initialFocus: () => menu.querySelector('button:enabled') });
  }
  return { trigger, open };
}
