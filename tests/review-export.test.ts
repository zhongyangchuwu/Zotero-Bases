// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Row } from '../src/contracts';
import { resolveCiteKeys, type CiteKeys } from '../src/review-citekeys';
import { reviewNote, reviewText, type ReviewData, type ReviewOptions } from '../src/review-export';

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

const options: ReviewOptions = {
  header: true,
  skeleton: false,
  wrap: false,
  placeholder: '',
  citation: 'column',
  command: 'cite',
  pandoc: false,
};

function citations(...pairs: [number, string][]): CiteKeys {
  return { keys: new Map(pairs), fallback: 0, invalid: 0 };
}

function gfmColumnCounts(markup: string): number[] {
  return markup
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) => {
      let delimiters = 0;
      for (let index = 0; index < line.length; index++) {
        if (line[index] === '\\') index++;
        else if (line[index] === '|') delimiters++;
      }
      return delimiters - 1;
    });
}

describe('review text', () => {
  it('exports only the visible columns in supplied section and row order, with inert Markdown', () => {
    const output = reviewText(
      view({
        columns: ['tags', 'title'],
        columnName: (column) => (column === 'title' ? '[Paper]' : 'Labels | notes'),
        sections: [
          {
            label: 'Later | _first_',
            rows: [
              article('A | B\r\n![x](javascript:alert(1))'),
              article('`code` & *bold* \\| tail'),
            ],
          },
          { label: 'Earlier', rows: [article('Third')] },
        ],
      }),
      'markdown',
      options,
      citations(),
    );
    expect(output.split('\n')).toEqual([
      String.raw`## Later \| \_first\_`,
      '',
      String.raw`| Labels \| notes | \[Paper\] |`,
      '| :--- | :--- |',
      String.raw`| Read; Methods | A \| B<br>\!\[x\]\(javascript\:alert\(1\)\) |`,
      '| Read; Methods | \\`code\\` &amp; \\*bold\\* \\\\\\| tail |',
      '',
      '## Earlier',
      '',
      String.raw`| Labels \| notes | \[Paper\] |`,
      '| :--- | :--- |',
      '| Read; Methods | Third |',
      '',
    ]);
    expect(gfmColumnCounts(output)).toEqual([2, 2, 2, 2, 2, 2, 2]);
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
      options,
      citations(),
    );
    expect(output).toBe(
      '\uFEFF分组,"标题,原文",Score,Reviewed\r\n' +
        '进行中,"A, ""quoted""\nsecond line",-2,是\r\n' +
        '已完成,"\' \t=HYPERLINK(""https://example.test"")",,否\r\n',
    );
    expect(
      reviewText(view({ sections: [{ rows: [article('A')] }] }), 'csv', options, citations()),
    ).toBe('\uFEFFPaper,Labels\r\nA,Read; Methods\r\n');
  });

  it('aligns logical field types and keeps zero, missing values and localized booleans distinct', () => {
    const data = view({
      columns: [
        'title',
        'year',
        'readingProgress',
        'annotationsCount',
        'property:Rating',
        'property:Checked',
        'property:Removed',
      ],
      properties: [
        { key: 'Rating', type: 'rating' },
        { key: 'Checked', type: 'checkbox' },
      ],
      sections: [
        {
          rows: [
            article('Paper A', {
              pdf: true,
              readingProgress: '64.285714',
              annotationsCount: '0',
              extra: 'Rating: 4\nChecked: true\nRemoved: Do not export',
            }),
            article('Paper B', { pdf: true, readingProgress: '0' }),
            article('Paper C', { year: '', readingProgress: '' }),
          ],
        },
      ],
    });
    const settings = { ...options, header: false, placeholder: '<none>' };
    const md = reviewText(data, 'markdown', settings, citations());
    expect(md.startsWith('|  |  |  |  |  |  |  |\n')).toBe(true);
    expect(md).toContain('| :--- | ---: | ---: | ---: | ---: | :---: | :--- |');
    expect(md).toContain('| Paper A | 2024 | 64% | 0 | 4/5 | Yes | &lt;none&gt; |');
    expect(md).toContain(
      '| Paper B | 2024 | 0% | &lt;none&gt; | &lt;none&gt; | No | &lt;none&gt; |',
    );
    expect(md).toContain(
      '| Paper C | &lt;none&gt; | &lt;none&gt; | &lt;none&gt; | &lt;none&gt; | No | &lt;none&gt; |',
    );
    expect(gfmColumnCounts(md)).toEqual([7, 7, 7, 7, 7]);
    expect(md).not.toContain('Do not export');

    const latex = reviewText(data, 'latex', settings, citations());
    expect(latex.startsWith('\\begin{tabular}{lrrrrcl}\n\\toprule\n')).toBe(true);
    expect(latex).toContain(
      String.raw`Paper A & 2024 & 64\% & 0 & 4/5 & Yes & \textless{}none\textgreater{} \\`,
    );
    expect(latex).not.toContain('\\midrule');
    expect(latex).not.toContain('★');

    const typst = reviewText(data, 'typst', settings, citations());
    expect(typst).toContain('align: (left, right, right, right, right, center, left,),');
    expect(typst).not.toContain('table.header');
    const csv = reviewText({ ...data, language: 'zh-CN' }, 'csv', settings, citations());
    expect(csv).toContain('\uFEFFPaper A,2024,64%,0,4/5,是,<none>\r\n');
    expect(csv).toContain('Paper B,2024,0%,<none>,<none>,否,<none>\r\n');
  });

  it('keeps mixed punctuation and multiline metadata inert without touching citation syntax', () => {
    const mixed =
      '&_#%$\\^{}~|[]<>@`\'"\r\n中文 “双” ‘单’ – — ≤ ≥ ×\u00a0A\u202fB\u200bZ // /* \\input{demo} #include "plugin.typ"';
    const data = view({
      title: 'Preview only',
      columns: ['title', 'citationKey'],
      sections: [{ rows: [article(mixed)] }],
    });
    const keys = citations([1, 'foo_bar']);

    const md = reviewText(data, 'markdown', { ...options, pandoc: true }, keys);
    expect(gfmColumnCounts(md)).toEqual([2, 2, 2]);
    expect(md.startsWith('| Paper')).toBe(true);
    expect(md).toContain(String.raw`&amp;\_\#%\$\\\^\{\}\~\|\[\]&lt;&gt;\@`);
    expect(md).toContain('<br>中文 “双” ‘单’ – — ≤ ≥ ×');
    expect(md).toContain(' | [@foo_bar] |');

    const latex = reviewText(data, 'latex', options, keys);
    expect(latex.startsWith('\\begin{tabular}{ll}\n\\toprule\n')).toBe(true);
    expect(latex).toContain('\\midrule\n');
    expect(latex).toContain('\\bottomrule\n\\end{tabular}');
    expect(latex).toContain(
      String.raw`\&\_\#\%\$\textbackslash{}\textasciicircum{}\{\}\textasciitilde{}\textbar{}{[}{]}\textless{}\textgreater{}@\textasciigrave{}`,
    );
    expect(latex).toContain(
      String.raw`中文 \textquotedblleft{}双\textquotedblright{} \textquoteleft{}单\textquoteright{} \textendash{} \textemdash{} \ensuremath{\leq} \ensuremath{\geq} \ensuremath{\times}~A~BZ`,
    );
    expect(latex).toContain(String.raw`\textbackslash{}input\{demo\} \#include`);
    expect(latex).toContain(String.raw` & \cite{foo_bar} \\`);
    expect(latex).not.toMatch(/\||\\hline|\\input|\u200b/u);

    const typst = reviewText(data, 'typst', options, keys);
    expect(typst.startsWith('#table(\n')).toBe(true);
    expect(typst).toContain('columns: 2,');
    expect(typst).toContain('table.header([Paper], [citationKey]),');
    expect(typst).toContain('stroke: none,');
    expect(typst.match(/table\.hline\(\)/gu)).toHaveLength(3);
    expect(typst).toContain(String.raw`&\_\#%\$\\^\{\}\~\|\[\]\<\>\@`);
    expect(typst).toContain('\\`\\\'\\" 中文');
    expect(typst).toContain(String.raw`\/\/ \/\*`);
    expect(typst).toContain(String.raw`\#include \"plugin\.typ\"], [@foo_bar],`);
  });

  it('keeps a leading bracket in the next LaTeX row out of the line break option', () => {
    const data = view({
      columns: ['title'],
      sections: [{ rows: [article('First'), article('[draft] Second')] }],
    });
    expect(reviewText(data, 'latex', options, citations())).toContain(
      'First \\\\\n{[}draft{]} Second',
    );
  });

  it('keeps citations in their selected position and never reads the native field behind the resolver', () => {
    const sections = [
      {
        rows: [
          article('Example', {
            citationKey: 'NativeNotChosen',
            extra: 'Citation Key: ExtraNotChosen',
          }),
        ],
      },
    ];
    const keys = citations([1, 'r_2024']);
    for (const [columns, expected] of [
      [['citationKey', 'title', 'year'], '| r_2024 | Example | 2024 |'],
      [['title', 'citationKey', 'year'], '| Example | r_2024 | 2024 |'],
      [['year', 'title', 'citationKey'], '| 2024 | Example | r_2024 |'],
    ] as const) {
      const md = reviewText(view({ columns, sections }), 'markdown', options, keys);
      expect(md).toContain(expected);
      expect(gfmColumnCounts(md)).toEqual([3, 3, 3]);
    }
    const data = view({ columns: ['title'], sections });
    for (const format of ['markdown', 'latex', 'typst', 'csv'] as const) {
      for (const citation of ['column', 'inline'] as const) {
        const output = reviewText(data, format, { ...options, citation }, keys);
        expect(output).not.toMatch(/r_2024|NativeNotChosen|ExtraNotChosen/u);
      }
    }
  });

  it('keeps Markdown plain keys literal even when they resemble emphasis or links', () => {
    const data = view({
      columns: ['citationKey'],
      sections: [
        { rows: [article('Underscores'), article('Domain', { id: 2 }), article('URL', { id: 3 })] },
      ],
    });
    const output = reviewText(
      data,
      'markdown',
      options,
      citations([1, '_word_'], [2, 'www.example.test'], [3, 'https://example.test']),
    );
    expect(output).toContain(String.raw`| \_word\_ |`);
    expect(output).toContain(String.raw`| www\.example.test |`);
    expect(output).toContain(String.raw`| https\://example.test |`);
  });

  it('merges a selected citation only into the first non-key column and keeps a key-only table', () => {
    const sections = [{ rows: [article('Example')] }];
    const data = view({ columns: ['year', 'citationKey', 'title'], sections });
    const settings = { ...options, citation: 'inline', pandoc: true } as const;
    const keys = citations([1, 'foo/bar+2024']);
    const md = reviewText(data, 'markdown', settings, keys);
    expect(md).toContain('| 2024 [@foo/bar+2024] | Example |');
    expect(gfmColumnCounts(md)).toEqual([2, 2, 2]);
    expect(reviewText(data, 'latex', settings, keys)).toContain(
      String.raw`2024 \cite{foo/bar+2024} & Example \\`,
    );
    expect(reviewText(data, 'typst', settings, keys)).toContain(
      '[2024 #cite(label("foo/bar+2024"))], [Example],',
    );
    expect(reviewText(data, 'csv', settings, keys)).toBe(
      '\uFEFFyear,Paper\r\n2024 foo/bar+2024,Example\r\n',
    );
    const keyOnly = view({ columns: ['citationKey'], sections });
    const only = reviewText(keyOnly, 'markdown', { ...settings, header: false }, keys);
    expect(only).toBe('|  |\n| :--- |\n| [@foo/bar+2024] |\n');
    expect(gfmColumnCounts(only)).toEqual([1, 1, 1]);
    expect(reviewText(keyOnly, 'typst', settings, keys)).toContain(
      '[#cite(label("foo/bar+2024"))],',
    );
  });

  it('renders the same native fallback in each citation syntax and placement', () => {
    const sections = [{ rows: [article('Example', { itemKey: 'FSHVY3H8' })] }];
    const data = view({ columns: ['title', 'citationKey'], sections });
    const keys = resolveCiteKeys(sections);
    for (const citation of ['column', 'inline'] as const) {
      const settings = { ...options, citation, pandoc: true };
      expect(reviewText(data, 'markdown', settings, keys)).toContain('[@FSHVY3H8]');
      expect(reviewText(data, 'latex', settings, keys)).toContain('\\cite{FSHVY3H8}');
      expect(reviewText(data, 'typst', settings, keys)).toContain('@FSHVY3H8');
    }
  });

  it('allows only known LaTeX citation commands and rejects keys that could change syntax', () => {
    const data = view({
      columns: ['citationKey'],
      sections: [
        {
          rows: [
            article('Valid'),
            article('Bad braces', { id: 2 }),
            article('Bad ends', { id: 3 }),
            article('Bad whitespace', { id: 4 }),
            article('Missing', { id: 5 }),
            article('Starts like a formula', { id: 6 }),
          ],
        },
      ],
    });
    const keys = citations(
      [1, '_a.b:c+d-2024/x_'],
      [2, 'bad}\\input{evil}'],
      [3, 'bad/'],
      [4, 'bad\n'],
      [6, '+sum'],
    );
    for (const command of ['cite', 'citep', 'citet', 'parencite', 'input{evil}'] as const) {
      const settings = { ...options, command: command as ReviewOptions['command'] };
      const output = reviewText(data, 'latex', settings, keys);
      const safeCommand = command === 'input{evil}' ? 'cite' : command;
      expect(output.match(/\\(?:cite|citep|citet|parencite)\{[^}]*\}/gu)).toEqual([
        `\\${safeCommand}{_a.b:c+d-2024/x_}`,
      ]);
      expect(output).not.toContain('evil');
    }
    for (const format of ['markdown', 'latex', 'typst', 'csv'] as const) {
      const output = reviewText(data, format, { ...options, placeholder: '(missing)' }, keys);
      expect(output.match(/missing/gu)).toHaveLength(5);
      expect(output).not.toMatch(/bad|evil|\+sum/u);
    }
  });

  it('builds an optional LaTeX float with safe distinct labels and wraps text columns only', () => {
    const data = view({
      title: 'Réview \u00a0%\\input{x}',
      columns: ['title', 'year', 'pdf', 'citationKey', 'creators'],
      sections: [
        { label: 'Repeat & group', rows: [article('Earlier')] },
        { label: 'Repeat & group', rows: [article('Later')] },
      ],
    });
    const latex = reviewText(
      data,
      'latex',
      { ...options, skeleton: true, wrap: true },
      citations(),
    );
    expect(latex).toContain('% requires \\usepackage{booktabs}');
    expect(latex).toContain('% requires \\usepackage{tabularx}');
    expect(latex.match(/\\begin\{table\}\[t\]|\\end\{table\}/gu)).toEqual([
      '\\begin{table}[t]',
      '\\end{table}',
      '\\begin{table}[t]',
      '\\end{table}',
    ]);
    expect(latex).toContain('\\centering\n');
    expect(latex).toContain(
      String.raw`\caption{Réview ~\%\textbackslash{}input\{x\} \textemdash{} Repeat \& group}`,
    );
    const labels = [...latex.matchAll(/\\label\{([a-z0-9:-]+)\}/gu)].map((match) => match[1]);
    expect(labels).toHaveLength(2);
    expect(new Set(labels).size).toBe(2);
    expect(latex).toContain(String.raw`\begin{tabularx}{\linewidth}{XrclX}`);
    expect(latex.indexOf('Earlier')).toBeLessThan(latex.indexOf('Later'));
    expect(latex).not.toContain(String.raw`\input`);

    const direct = reviewText(data, 'latex', options, citations());
    expect(direct.split('\n').slice(0, 2)).toEqual([
      '\\subsection*{Repeat \\& group}',
      '\\begin{tabular}{lrcll}',
    ]);
    expect(direct).not.toContain('\\caption');
    const typst = reviewText(data, 'typst', options, citations());
    expect(typst.match(/^= Repeat & group$/gmu)).toHaveLength(2);
    expect(typst.indexOf('Earlier')).toBeLessThan(typst.indexOf('Later'));
  });

  it('preserves all 28 authors and a 508-character title in a one-row table', () => {
    const creators = Array.from({ length: 28 }, (_, index) => `Author ${index + 1}`).join('; ');
    const title = 'A detailed review '.repeat(30).slice(0, 508);
    const data = view({
      columns: ['creators', 'title'],
      sections: [{ rows: [article(title, { creators })] }],
    });
    for (const format of ['markdown', 'latex', 'typst', 'csv'] as const) {
      const output = reviewText(data, format, { ...options, wrap: true }, citations());
      expect(output).toContain(creators);
      expect(output).toContain(title);
    }
  });

  it('avoids empty markup tables while preserving valid empty CSV files and records', () => {
    const empty = view({ sections: [{ label: 'Empty group', rows: [] }] });
    const noColumns = view({ columns: [], sections: [{ label: 'Group', rows: [article('A')] }] });
    const settings = { ...options, skeleton: true, wrap: true };
    for (const format of ['markdown', 'latex', 'typst'] as const) {
      expect(reviewText(empty, format, settings, citations())).toBe('');
      expect(reviewText(noColumns, format, settings, citations())).toBe('');
    }
    expect(reviewText(empty, 'csv', options, citations())).toBe('\uFEFFGroup,Paper,Labels\r\n');
    expect(reviewText(noColumns, 'csv', options, citations())).toBe('\uFEFF');
    const headerless = { ...options, header: false };
    expect(reviewText(empty, 'csv', headerless, citations())).toBe('\uFEFF');
    const oneBlank = view({ columns: ['title'], sections: [{ rows: [article('')] }] });
    expect(reviewText(oneBlank, 'csv', headerless, citations())).toBe('\uFEFF""\r\n');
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
