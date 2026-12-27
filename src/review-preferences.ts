import type { Prefs } from './config';
import { isNativeColumn, type Column } from './contracts';
import type { ReviewFormat, ReviewOptions } from './review-export';

const PREF = 'extensions.zotero-bases.export.v1';
export const REVIEW_FORMATS = {
  markdown: 'Markdown',
  latex: 'LaTeX',
  typst: 'Typst',
  csv: 'CSV',
} as const;
export const CITE_COMMANDS = ['cite', 'citep', 'citet', 'parencite'] as const;

interface ColumnPreset {
  name: string;
  columns: Column[];
}

export interface ReviewSettings extends ReviewOptions {
  format: ReviewFormat;
  columns: Column[];
  presets: ColumnPreset[];
  preset: string;
}

export function defaultReviewSettings(view: readonly Column[]): ReviewSettings {
  return {
    format: 'markdown',
    columns: [...view],
    presets: [],
    preset: '',
    header: true,
    skeleton: false,
    wrap: false,
    placeholder: '—',
    citation: 'column',
    command: 'cite',
    pandoc: true,
  };
}

function columns(value: unknown): value is Column[] {
  return (
    Array.isArray(value) &&
    value.every(
      (column) =>
        isNativeColumn(column) || (typeof column === 'string' && /^property:.+/u.test(column)),
    ) &&
    new Set(value).size === value.length
  );
}

function parse(raw: string, view: readonly Column[]): ReviewSettings {
  const defaults = defaultReviewSettings(view);
  const state = JSON.parse(raw) as ReviewSettings & { version: number };
  if (!state || state.version !== 1) return defaults;
  if (typeof state.format === 'string' && Object.hasOwn(REVIEW_FORMATS, state.format))
    defaults.format = state.format;
  if (columns(state.columns)) defaults.columns = state.columns;
  if (CITE_COMMANDS.includes(state.command)) defaults.command = state.command;
  if (state.citation === 'inline') defaults.citation = 'inline';
  if (
    typeof state.placeholder === 'string' &&
    state.placeholder.length <= 24 &&
    !/[\r\n]/u.test(state.placeholder)
  )
    defaults.placeholder = state.placeholder;
  for (const key of ['header', 'skeleton', 'wrap', 'pandoc'] as const) {
    if (typeof state[key] === 'boolean') defaults[key] = state[key];
  }
  if (Array.isArray(state.presets)) {
    const seen = new Set<string>();
    for (const preset of state.presets) {
      if (typeof preset?.name !== 'string' || !columns(preset.columns) || !preset.columns.length)
        continue;
      const name = preset.name.trim();
      if (!name || name.length > 80 || seen.has(name)) continue;
      seen.add(name);
      defaults.presets.push({ name, columns: preset.columns });
      if (name === state.preset) defaults.preset = name;
    }
  }
  return defaults;
}

export interface ReviewStore {
  read(view: readonly Column[]): ReviewSettings;
  write(settings: ReviewSettings): void;
}

export function createReviewStore(prefs: Pick<Prefs, 'get' | 'set'>): ReviewStore {
  return {
    read(view: readonly Column[]): ReviewSettings {
      try {
        const raw = prefs.get(PREF, true);
        if (typeof raw === 'string' && raw) return parse(raw, view);
      } catch {
        // A damaged preference must not block copying or saving the current view.
      }
      return defaultReviewSettings(view);
    },
    write(settings: ReviewSettings) {
      prefs.set(PREF, JSON.stringify({ version: 1, ...settings }), true);
    },
  };
}
