import {
  isNativeColumn,
  NATIVE_COLUMN_BY_KEY,
  type Column,
  type Property,
  type PropertyValue,
  type Row,
} from './contracts';
import { isDecimal } from './extra';
import { messages, type Language } from './i18n';
import { cellValue } from './query';
import { formatReadingPercent } from './reading-progress';
import { isPortableCiteKey, type CiteKeys } from './review-citekeys';

export type ReviewFormat = 'markdown' | 'latex' | 'typst' | 'csv';

export interface ReviewOptions {
  header: boolean;
  skeleton: boolean;
  wrap: boolean;
  placeholder: string;
  citation: 'column' | 'inline';
  command: 'cite' | 'citep' | 'citet' | 'parencite';
  pandoc: boolean;
}

export interface ReviewData {
  title: string;
  columns: readonly Column[];
  properties: readonly Property[];
  sections: readonly { label?: string; rows: readonly Row[] }[];
  columnName(column: Column): string;
  language: Language;
}

const labels = {
  group: ['Group', '分组'],
  zotero: ['Zotero item', 'Zotero 条目'],
  locate: ['Show in Zotero', '在 Zotero 中定位'],
  yes: ['Yes', '是'],
  no: ['No', '否'],
} as const;

const LINE_BREAK = /\r\n|[\r\n\u0085\u2028\u2029]/gu;
const HTML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
const TEX_ESCAPES: Readonly<Record<string, string>> = {
  '\\': '\\textbackslash{}',
  '{': '\\{',
  '}': '\\}',
  // A leading bracket on the next row must not become an optional argument of \\.
  '[': '{[}',
  ']': '{]}',
  '#': '\\#',
  $: '\\$',
  '%': '\\%',
  '&': '\\&',
  _: '\\_',
  '^': '\\textasciicircum{}',
  '~': '\\textasciitilde{}',
  '<': '\\textless{}',
  '>': '\\textgreater{}',
  '|': '\\textbar{}',
  '`': '\\textasciigrave{}',
  '‘': '\\textquoteleft{}',
  '’': '\\textquoteright{}',
  '“': '\\textquotedblleft{}',
  '”': '\\textquotedblright{}',
  '–': '\\textendash{}',
  '—': '\\textemdash{}',
  '≤': '\\ensuremath{\\leq}',
  '≥': '\\ensuremath{\\geq}',
  '×': '\\ensuremath{\\times}',
  '\u00a0': '~',
  '\u202f': '~',
};
const SELECT_LINK = /^zotero:\/\/select\/(?:library|groups\/[1-9]\d*)\/items\/[a-zA-Z0-9]+$/u;

type Labels = (key: keyof typeof labels) => string;

function plainValue(value: PropertyValue, text: Labels): string {
  if (typeof value === 'boolean') return text(value ? 'yes' : 'no');
  if (typeof value === 'string') return value;
  return value?.join('; ') ?? '';
}

type Align = 'left' | 'right' | 'center';

interface ExportColumn {
  key: Column;
  align: Align;
  rating: boolean;
}

interface ExportTable {
  columns: readonly ExportColumn[];
  header: readonly string[] | undefined;
  sections: ReviewData['sections'];
  cells(row: Row): string[];
}

function exportColumn(key: Column, properties: readonly Property[]): ExportColumn {
  const type = isNativeColumn(key)
    ? NATIVE_COLUMN_BY_KEY[key].valueType
    : properties.find((property) => property.key === key.slice('property:'.length))?.type;
  let align: Align = 'left';
  if (type === 'number' || type === 'rating') align = 'right';
  if (type === 'boolean' || type === 'checkbox') align = 'center';
  return { key, align, rating: type === 'rating' };
}

function exportValue(data: ReviewData, text: Labels, row: Row, column: ExportColumn): string {
  const value = cellValue(row, column.key, data.properties);
  if (column.key === 'readingProgress' && typeof value === 'string' && value.trim()) {
    const percent = Number(value);
    return Number.isFinite(percent) ? formatReadingPercent(percent, data.language) : '';
  }
  if (column.rating && typeof value === 'string' && value) return `${value}/5`;
  return plainValue(value, text);
}

function markdown(value: string): string {
  return value
    .replace(/[&<>]/gu, (character) => HTML_ESCAPES[character]!)
    .replace(/[\\|`*_~[\]()!#$:@^{}]/gu, '\\$&')
    .replace(LINE_BREAK, '<br>');
}

function csv(value: string): string {
  // Quoting alone does not stop a spreadsheet from evaluating a cell as a formula.
  if (/^[\s\p{Cc}]*[=+@＝＋－＠-]/u.test(value) && !isDecimal(value.trim())) value = `'${value}`;
  return /[",\r\n]/u.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

function tex(value: string): string {
  return value
    .replace(LINE_BREAK, ' ')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu, '')
    .replace(/[\\{}[\]#$%&_^~<>|`‘’“”–—≤≥×\u00a0\u202f]/gu, (character) => TEX_ESCAPES[character]!);
}

function typst(value: string): string {
  return value
    .replace(/\r\n|[\v\f\r\n\u0085\u2028\u2029]/gu, ' ')
    .replace(/[\\#$@<>*_`[\]~{}:+=."'|-]|\/(?=[/*\s]|$)/gu, '\\$&');
}

function html(value: string): string {
  return value
    .replace(/[&<>"']/gu, (character) => HTML_ESCAPES[character]!)
    .replace(LINE_BREAK, '<br>');
}

function markdownKey(key: string): string {
  // Preserve ordinary keys without turning edge underscores or URL-shaped keys into markup.
  const alphanumeric = /[a-z0-9]/iu;
  return key.replace(/_+|(?<=www)\.|:(?=\/\/)/giu, (part, offset: number) => {
    if (part === '.' || part === ':') return `\\${part}`;
    return alphanumeric.test(key.charAt(offset - 1)) &&
      alphanumeric.test(key.charAt(offset + part.length))
      ? part
      : part.replaceAll('_', '\\_');
  });
}

function citationsIn(format: ReviewFormat, options: ReviewOptions): (key: string) => string {
  switch (format) {
    case 'markdown':
      return options.pandoc ? (key) => `[@${key}]` : markdownKey;
    case 'latex': {
      const { command } = options;
      const safe = command === 'citep' || command === 'citet' || command === 'parencite';
      return (key) => `\\${safe ? command : 'cite'}{${key}}`;
    }
    case 'typst':
      return (key) => (/[+/]/u.test(key) ? `#cite(label("${key}"))` : `@${key}`);
    case 'csv':
      return (key) => key;
  }
}

const escapeCell: Readonly<Record<ReviewFormat, (value: string) => string>> = {
  markdown,
  latex: tex,
  typst,
  csv: (value) => value,
};

function exportTable(
  data: ReviewData,
  format: ReviewFormat,
  options: ReviewOptions,
  citations: CiteKeys,
  text: Labels,
): ExportTable {
  const inline =
    options.citation === 'inline' &&
    data.columns.includes('citationKey') &&
    data.columns.some((key) => key !== 'citationKey');
  const columns: ExportColumn[] = [];
  for (const key of data.columns) {
    if (!inline || key !== 'citationKey') columns.push(exportColumn(key, data.properties));
  }
  const citationIndex = inline ? 0 : columns.findIndex(({ key }) => key === 'citationKey');
  const citation = citationsIn(format, options);
  const escape = escapeCell[format];
  const placeholder = escape(options.placeholder);
  return {
    columns,
    sections: data.sections,
    header: options.header ? columns.map(({ key }) => escape(data.columnName(key))) : undefined,
    cells: (row) => {
      const key = citationIndex === -1 ? undefined : citations.keys.get(row.id);
      const reference = isPortableCiteKey(key) ? citation(key) : '';
      return columns.map((column, index) => {
        if (column.key === 'citationKey') return reference || placeholder;
        const value = exportValue(data, text, row, column);
        const content = (value && escape(value)) || placeholder;
        if (!inline || index !== citationIndex || !reference) return content;
        return content ? `${content} ${reference}` : reference;
      });
    },
  };
}

function markdownTable(table: ExportTable): string {
  const delimiter = { left: ':---', right: '---:', center: ':---:' } as const;
  const tableRow = (values: readonly string[]) => `| ${values.join(' | ')} |`;
  const header = tableRow(table.header ?? table.columns.map(() => ''));
  const align = tableRow(table.columns.map((column) => delimiter[column.align]));
  const lines: string[] = [];
  for (const { label, rows } of table.sections) {
    if (!rows.length) continue;
    if (label) lines.push(`## ${markdown(label)}`, '');
    lines.push(header, align);
    for (const row of rows) lines.push(tableRow(table.cells(row)));
    lines.push('');
  }
  return lines.join('\n');
}

function csvTable(table: ExportTable, text: Labels): string {
  const grouped = table.sections.some(({ label }) => label !== undefined);
  const csvRow = (values: readonly string[]) =>
    values.length === 1 && values[0] === '' ? '""' : values.map(csv).join(',');
  const lines: string[] = [];
  if (table.header) {
    lines.push(csvRow(grouped ? [text('group'), ...table.header] : table.header));
  }
  for (const { label, rows } of table.sections) {
    for (const row of rows) {
      const values = table.cells(row);
      lines.push(csvRow(grouped ? [label ?? '', ...values] : values));
    }
  }
  return lines.length ? `\uFEFF${lines.join('\r\n')}\r\n` : '\uFEFF';
}

function latexTable(table: ExportTable, title: string, options: ReviewOptions): string {
  const tableRow = (values: readonly string[]) => `${values.join(' & ')} \\\\`;
  const align = table.columns
    .map(({ key, align }) =>
      options.wrap && align === 'left' && key !== 'citationKey' ? 'X' : align.charAt(0),
    )
    .join('');
  const wide = align.includes('X');
  const begin = wide ? `\\begin{tabularx}{\\linewidth}{${align}}` : `\\begin{tabular}{${align}}`;
  const end = wide ? '\\end{tabularx}' : '\\end{tabular}';
  const slug = options.skeleton
    ? title
        .normalize('NFKD')
        .toLowerCase()
        .replace(/\p{M}/gu, '')
        .replace(/[^a-z0-9]+/gu, '-')
        .slice(0, 48)
        .replace(/^-|-$/gu, '') || 'review'
    : '';
  const header = table.header && tableRow(table.header);
  const lines: string[] = [];
  let tableNumber = 1;
  for (const { label, rows } of table.sections) {
    if (!rows.length) continue;
    if (options.skeleton) {
      if (!lines.length) {
        lines.push('% requires \\usepackage{booktabs}');
        if (wide) lines.push('% requires \\usepackage{tabularx}');
        lines.push('');
      }
      const caption = label ? `${title} — ${label}` : title;
      lines.push(
        '\\begin{table}[t]',
        '\\centering',
        `\\caption{${tex(caption)}}`,
        `\\label{tab:bases-${slug}-${tableNumber++}}`,
      );
    } else if (label) {
      lines.push(`\\subsection*{${tex(label)}}`);
    }
    lines.push(begin, '\\toprule');
    if (header !== undefined) lines.push(header, '\\midrule');
    for (const row of rows) lines.push(tableRow(table.cells(row)));
    lines.push('\\bottomrule', end);
    if (options.skeleton) lines.push('\\end{table}');
    lines.push('');
  }
  return lines.join('\n');
}

function typstTable(table: ExportTable): string {
  const tableRow = (values: readonly string[]) => values.map((value) => `[${value}]`).join(', ');
  const align = table.columns.map((column) => `${column.align},`).join(' ');
  const header = table.header && `  table.header(${tableRow(table.header)}),`;
  const lines: string[] = [];
  for (const { label, rows } of table.sections) {
    if (!rows.length) continue;
    if (label) lines.push(`= ${typst(label)}`, '');
    lines.push(
      '#table(',
      `  columns: ${table.columns.length},`,
      `  align: (${align}),`,
      '  stroke: none,',
      '  table.hline(),',
    );
    if (header !== undefined) lines.push(header, '  table.hline(),');
    for (const row of rows) lines.push(`  ${tableRow(table.cells(row))},`);
    lines.push('  table.hline(),', ')', '');
  }
  return lines.join('\n');
}

export function reviewText(
  data: ReviewData,
  format: ReviewFormat,
  options: ReviewOptions,
  citations: CiteKeys,
): string {
  if (!data.columns.length) return format === 'csv' ? '\uFEFF' : '';
  const text = messages(labels, data.language);
  const table = exportTable(data, format, options, citations, text);
  switch (format) {
    case 'markdown':
      return markdownTable(table);
    case 'latex':
      return latexTable(table, data.title, options);
    case 'typst':
      return typstTable(table);
    case 'csv':
      return csvTable(table, text);
  }
}

export function reviewNote(data: ReviewData, link: (row: Row) => string): string {
  const text = messages(labels, data.language);
  const linkColumn = !data.columns.includes('title');
  const names = data.columns.map((column) => data.columnName(column));
  if (linkColumn) names.push(text('zotero'));
  const header = `<tr>${names.map((name) => `<th><p>${html(name)}</p></th>`).join('')}</tr>`;
  const locate = html(text('locate'));
  const blocks = [`<h1>${html(data.title)}</h1>`];
  for (const { label, rows } of data.sections) {
    if (label !== undefined) blocks.push(`<h2>${html(label)}</h2>`);
    blocks.push('<table><tbody>', header);
    for (const row of rows) {
      const href = link(row);
      const startLink = SELECT_LINK.test(href) ? `<a href="${href}">` : '';
      const values = data.columns.map((column) => {
        const content = html(plainValue(cellValue(row, column, data.properties), text));
        return column === 'title' && startLink ? `${startLink}${content || locate}</a>` : content;
      });
      if (linkColumn) values.push(startLink ? `${startLink}${locate}</a>` : '');
      blocks.push(`<tr>${values.map((value) => `<td><p>${value}</p></td>`).join('')}</tr>`);
    }
    blocks.push('</tbody></table>');
  }
  return blocks.join('\n');
}
