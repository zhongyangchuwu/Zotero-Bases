import type { Column, Property, Row } from './contracts';
import { isDecimal } from './extra';
import { messages, type Language } from './i18n';
import { cellValue } from './query';

export type ReviewFormat = 'markdown' | 'latex' | 'csv';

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
  citation: ['Citation', '引用'],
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
};
const CITE_KEY = /^[\p{L}\p{N}_.:/+@!?()=-]+$/u;
const SELECT_LINK = /^zotero:\/\/select\/(?:library|groups\/[1-9]\d*)\/items\/[a-zA-Z0-9]+$/u;

type Labels = (key: keyof typeof labels) => string;

function field(data: ReviewData, text: Labels, row: Row, column: Column): string {
  const value = cellValue(row, column, data.properties);
  if (typeof value === 'boolean') return text(value ? 'yes' : 'no');
  if (typeof value === 'string') return value;
  return value?.join('; ') ?? '';
}

function markdown(value: string): string {
  return value
    .replace(/[&<>]/gu, (character) => HTML_ESCAPES[character]!)
    .replace(/[\\|`*_~[\]()!#=+.$:@^{}-]/gu, '\\$&')
    .replace(LINE_BREAK, '<br>');
}

function csv(value: string): string {
  // Quoting alone does not stop a spreadsheet from evaluating a cell as a formula.
  if (/^[\s\p{Cc}]*[=+@＝＋－＠-]/u.test(value) && !isDecimal(value.trim())) value = `'${value}`;
  return /[",\r\n]/u.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

function tex(value: string): string {
  return value.replace(/[\\{}#$%&_^~<>|`]/gu, (character) => TEX_ESCAPES[character]!);
}

function texCell(value: string): string {
  const lines = value.split(LINE_BREAK).map(tex);
  return lines.length === 1 ? lines[0]! : `\\shortstack[l]{${lines.join(' \\\\ ')}}`;
}

function html(value: string): string {
  return value
    .replace(/[&<>"']/gu, (character) => HTML_ESCAPES[character]!)
    .replace(LINE_BREAK, '<br>');
}

function citeKey(row: Row): string | undefined {
  const native = row.citationKey?.trim();
  if (native && CITE_KEY.test(native)) return native;
  for (const [, raw] of row.extra.matchAll(/^[ \t]*Citation[ \t]+Key[ \t]*:[ \t]*(.*)$/gimu)) {
    const key = raw!.trim();
    if (CITE_KEY.test(key)) return key;
  }
}

function citation(row: Row): string {
  const key = citeKey(row);
  if (key) return `\\cite{${key}}`;
  // An invented BibTeX key would compile to an unresolved citation.
  const author = row.creators.split(';', 1)[0]!.trim();
  const year = /^(?!0000)\d{4}$/u.test(row.year) ? row.year : '';
  return texCell(author && year ? `${author} (${year})` : author || year);
}

function markdownTable(data: ReviewData, names: readonly string[], text: Labels): string {
  const lines = [`# ${markdown(data.title)}`, ''];
  const tableRow = (values: readonly string[]) => `| ${values.join(' | ')} |`;
  for (const { label, rows } of data.sections) {
    if (label !== undefined) lines.push(`## ${markdown(label)}`, '');
    if (!names.length) continue;
    lines.push(tableRow(names.map(markdown)), tableRow(names.map(() => '---')));
    for (const row of rows) {
      lines.push(tableRow(data.columns.map((column) => markdown(field(data, text, row, column)))));
    }
    lines.push('');
  }
  return lines.join('\n');
}

function csvTable(data: ReviewData, names: readonly string[], text: Labels): string {
  const grouped = data.sections.some(({ label }) => label !== undefined);
  if (!grouped && !names.length) return '\uFEFF';
  const csvRow = (values: readonly string[]) => values.map(csv).join(',');
  const lines = [csvRow(grouped ? [text('group'), ...names] : names)];
  for (const { label, rows } of data.sections) {
    for (const row of rows) {
      const values = data.columns.map((column) => field(data, text, row, column));
      lines.push(csvRow(grouped ? [label ?? '', ...values] : values));
    }
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

function latexTable(data: ReviewData, names: readonly string[], text: Labels): string {
  const lines = [
    '% Requires \\usepackage{booktabs}',
    `\\section*{${tex(data.title.replace(LINE_BREAK, ' '))}}`,
    '',
  ];
  const tableRow = (values: readonly string[]) => `${values.join(' & ')} \\\\`;
  const begin = `\\begin{tabular}{${'l'.repeat(names.length + 1)}}`;
  const header = tableRow([...names.map(texCell), tex(text('citation'))]);
  for (const { label, rows } of data.sections) {
    if (label !== undefined) lines.push(`\\subsection*{${tex(label.replace(LINE_BREAK, ' '))}}`);
    lines.push(begin, '\\toprule', header, '\\midrule');
    for (const row of rows) {
      const values = data.columns.map((column) => texCell(field(data, text, row, column)));
      values.push(citation(row));
      lines.push(tableRow(values));
    }
    lines.push('\\bottomrule', '\\end{tabular}', '');
  }
  return lines.join('\n');
}

export function reviewText(data: ReviewData, format: ReviewFormat): string {
  const names = data.columns.map((column) => data.columnName(column));
  const text = messages(labels, data.language);
  switch (format) {
    case 'markdown':
      return markdownTable(data, names, text);
    case 'csv':
      return csvTable(data, names, text);
    case 'latex':
      return latexTable(data, names, text);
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
        const content = html(field(data, text, row, column));
        return column === 'title' && startLink ? `${startLink}${content || locate}</a>` : content;
      });
      if (linkColumn) values.push(startLink ? `${startLink}${locate}</a>` : '');
      blocks.push(`<tr>${values.map((value) => `<td><p>${value}</p></td>`).join('')}</tr>`);
    }
    blocks.push('</tbody></table>');
  }
  return blocks.join('\n');
}
