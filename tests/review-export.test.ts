// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Row } from '../src/contracts';
import { reviewNote, reviewText, type ReviewData } from '../src/review-export';

function article(title: string, fields: Partial<Row> = {}): Row {
  return {
    id: 1,
    title,
    year: '2024',
    creators: 'Alice García; John Doe',
    source: 'Hidden publication',
    type: 'Journal Article',
    writable: true,
    tags: ['Read', 'Methods'],
    pdf: false,
    added: '2025-01-23',
    extra: '',
    ...fields,
  };
}

function view(data: Partial<ReviewData> = {}): ReviewData {
  return {
    title: 'Literature review',
    columns: ['title', 'tags'],
    properties: [],
    sections: [],
    columnName: (column) =>
      ({ title: 'Paper', tags: 'Labels' })[column as 'title' | 'tags'] ?? column,
    language: 'en',
    ...data,
  };
}

function parseNote(markup: string): Document {
  return new DOMParser().parseFromString(markup, 'text/html');
}

describe('review text', () => {
  it('exports only the visible columns in supplied section and row order, with inert Markdown', () => {
    const output = reviewText(
      view({
        title: '# Review <script>alert(1)</script>',
        columns: ['tags', 'title'],
        columnName: (column) => (column === 'title' ? '[Paper]' : 'Labels | notes'),
        sections: [
          {
            label: 'Later | _first_',
            rows: [article('A | B\r\n![x](javascript:alert(1))'), article('`code` & *bold*')],
          },
          { label: 'Earlier', rows: [article('Third')] },
        ],
      }),
      'markdown',
    );
    expect(output.split('\n')).toEqual([
      String.raw`# \# Review &lt;script&gt;alert\(1\)&lt;/script&gt;`,
      '',
      String.raw`## Later \| \_first\_`,
      '',
      String.raw`| Labels \| notes | \[Paper\] |`,
      '| --- | --- |',
      String.raw`| Read; Methods | A \| B<br>\!\[x\]\(javascript\:alert\(1\)\) |`,
      '| Read; Methods | \\`code\\` &amp; \\*bold\\* |',
      '',
      '## Earlier',
      '',
      String.raw`| Labels \| notes | \[Paper\] |`,
      '| --- | --- |',
      '| Read; Methods | Third |',
      '',
    ]);
  });

  it('gives spreadsheet readers a BOM, CRLF records, quoted content and safe formulas', () => {
    const output = reviewText(
      view({
        title: '综述',
        language: 'zh-CN',
        columns: ['title', 'property:Score', 'property:Reviewed'],
        properties: [
          { key: 'Score', type: 'number' },
          { key: 'Reviewed', type: 'checkbox' },
        ],
        columnName: (column) =>
          column === 'title' ? '标题,原文' : column.slice('property:'.length),
        sections: [
          {
            label: '进行中',
            rows: [article('A, "quoted"\nsecond line', { extra: 'Score: -2\nReviewed: true' })],
          },
          {
            label: '已完成',
            rows: [article(' \t=HYPERLINK("https://example.test")', { extra: 'Reviewed: false' })],
          },
        ],
      }),
      'csv',
    );
    expect(output).toBe(
      '\uFEFF分组,"标题,原文",Score,Reviewed\r\n' +
        '进行中,"A, ""quoted""\nsecond line",-2,是\r\n' +
        '已完成,"\' \t=HYPERLINK(""https://example.test"")",,否\r\n',
    );
    expect(reviewText(view({ sections: [{ rows: [article('A')] }] }), 'csv')).toBe(
      '\uFEFFPaper,Labels\r\nA,Read; Methods\r\n',
    );
  });

  it('adds safe citation commands even when the citation key is not a visible column', () => {
    const sections = [
      {
        label: 'Survey & systems',
        rows: [
          article('Native', { citationKey: 'Native_2024', extra: 'Citation Key: Ignored' }),
          article('Extra', {
            citationKey: 'bad}\\input{file}',
            extra: 'Citation Key: bad,key\n  citation key: Legacy-2024',
          }),
          article('Fallback_#%$&~^\\{x}', { extra: 'Citation Key: bad,key' }),
          article('Unknown\nsecond line', {
            creators: '',
            year: '',
            extra: 'Citation Key: bad}\\begin{tabular}',
          }),
        ],
      },
    ];
    const output = reviewText(view({ columns: ['title'], sections }), 'latex');
    expect(output).toContain(String.raw`\subsection*{Survey \& systems}`);
    expect(output).toContain(String.raw`\begin{tabular}{ll}`);
    expect(output).toContain(String.raw`\toprule`);
    expect(output).toContain(String.raw`\bottomrule`);
    expect(output).toContain(
      String.raw`Fallback\_\#\%\$\&\textasciitilde{}\textasciicircum{}\textbackslash{}\{x\} & Alice García (2024) \\`,
    );
    expect(output).toContain(String.raw`\shortstack[l]{Unknown \\ second line} &  \\`);
    expect(output.match(/\\cite\{[^}]*\}/gu)).toEqual([
      String.raw`\cite{Native_2024}`,
      String.raw`\cite{Legacy-2024}`,
    ]);
    expect(output).not.toContain('Ignored');
    expect(output).not.toContain(String.raw`\input`);
    expect(output).not.toContain('Hidden publication');

    const withKey = reviewText(view({ columns: ['citationKey', 'title'], sections }), 'latex');
    expect(withKey).toContain(String.raw`Native\_2024 & Native & \cite{Native_2024} \\`);
    expect(withKey).toContain(
      String.raw`bad\}\textbackslash{}input\{file\} & Extra & \cite{Legacy-2024} \\`,
    );
  });
});

describe('review note markup', () => {
  it('preserves headings, labels, visible data and native item links without accepting injected markup', () => {
    const native = article('<img src=x onerror=alert(1)> & "quotes"\nnext', { id: 1 });
    const noLink = article('Group row', { id: 2 });
    const note = parseNote(
      reviewNote(
        view({
          title: 'Review <svg onload="bad()">',
          columns: ['tags', 'title'],
          columnName: (column) => (column === 'tags' ? '<Tags>' : 'Paper'),
          sections: [
            { label: 'Later <span>', rows: [native] },
            { label: 'Earlier', rows: [noLink] },
          ],
        }),
        (row) =>
          row === native ? 'zotero://select/library/items/ABC12345' : 'javascript:alert(1)',
      ),
    );
    expect(note.querySelector('h1')?.textContent).toBe('Review <svg onload="bad()">');
    expect([...note.querySelectorAll('h2')].map((element) => element.textContent)).toEqual([
      'Later <span>',
      'Earlier',
    ]);
    expect(
      [...note.querySelectorAll('table:first-of-type th')].map((element) => element.textContent),
    ).toEqual(['<Tags>', 'Paper']);
    const cells = [...note.querySelectorAll('td')];
    expect(cells.map((cell) => cell.textContent)).toEqual([
      'Read; Methods',
      '<img src=x onerror=alert(1)> & "quotes"next',
      'Read; Methods',
      'Group row',
    ]);
    expect(cells[1]?.querySelector('br')).not.toBeNull();
    expect([...note.querySelectorAll('a')].map((anchor) => anchor.getAttribute('href'))).toEqual([
      'zotero://select/library/items/ABC12345',
    ]);
    expect(note.querySelector('img,svg,td [onerror],h2 span')).toBeNull();
  });

  it('links rows when Title is hidden without exporting a hidden title', () => {
    const note = parseNote(
      reviewNote(
        view({
          language: 'zh-CN',
          columns: ['tags'],
          sections: [{ rows: [article('Hidden paper'), article('Also hidden', { id: 2 })] }],
        }),
        (row) =>
          row.id === 1
            ? 'zotero://select/groups/12/items/ABCDEFGH'
            : 'zotero://select/library/items/XYZ" onclick="bad()',
      ),
    );
    const links = [...note.querySelectorAll('a')];
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['在 Zotero 中定位', 'zotero://select/groups/12/items/ABCDEFGH'],
    ]);
    expect(note.querySelector('th:last-child')?.textContent).toBe('Zotero 条目');
    expect(note.body.textContent).not.toContain('Hidden paper');
    expect(note.body.textContent).not.toContain('Also hidden');
  });
});
