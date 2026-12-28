import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, copyFile, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// The GTK file chooser is outside Gecko. Send X11 input only on the sandbox display.
export async function pickerMount() {
  const root = resolve(process.env.XDOTOOL_ROOT || 'build/xdotool');
  if (
    await access(`${root}/usr/bin/xdotool`).then(
      () => true,
      () => false,
    )
  )
    return ['--ro-bind', root, '/xdotool'];
  await access('/usr/bin/xdotool');
  return [];
}
export const pickerScript = `
export GTK_USE_PORTAL=0 GSETTINGS_BACKEND=memory
if [[ ! -e /audit/matrix.tex ]]; then
  (
    export PATH=/xdotool/usr/bin:$PATH LD_LIBRARY_PATH=/xdotool/usr/lib
    for ext in tex typ md; do
      timeout 50 bash -c 'until [[ -s "$1" ]]; do sleep 0.1; done' _ "/audit/clipboard.$ext"
      dialog=
      for ((attempt=0; attempt<60; attempt++)); do
        for id in $(xdotool search --onlyvisible --maxdepth 1 --name '.*'); do
          attributes=$(xprop -id "$id" _NET_WM_NAME WM_NAME WM_WINDOW_ROLE _NET_WM_WINDOW_TYPE 2>/dev/null) || continue
          if ((attempt==4)); then echo "$id: $attributes"; fi
          if [[ $attributes == *'Save review'* || $attributes == *'GtkFileChooserDialog'* ]]; then
            dialog=$id
            break 2
          fi
        done
        sleep 0.1
      done
      [[ -n "$dialog" ]] || exit 1
      echo "Saving $ext in $dialog: $attributes"
      xdotool windowfocus --sync "$dialog"
      xdotool sleep 0.25 key ctrl+a
      xdotool type --delay 15 "/audit/matrix.$ext"
      xdotool key Return
      timeout 12 bash -c 'until [[ -s "$1" ]]; do sleep 0.1; done' _ "/audit/matrix.$ext"
    done
  ) >/run/picker.log 2>&1 &
fi
`;

function checkGFM(text, fallbackKey) {
  const rows = text
    .trim()
    .split('\n')
    .map((line) => {
      assert.match(line, /^\|.*\|$/u);
      const cells = [];
      let start = 1;
      for (let i = 1; i < line.length; i++) {
        if (line[i] === '\\') i++;
        else if (line[i] === '|') {
          cells.push(line.slice(start, i).trim());
          start = i + 1;
        }
      }
      assert.equal(start, line.length);
      assert.equal(cells.length, 5, line);
      return cells;
    });
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[1], [':---', '---:', ':---:', '---:', ':---']);
  assert.ok(
    rows[2][0].includes('\\|') && rows[2][0].includes('&lt;') && rows[2][0].includes('&gt;'),
  );
  assert.equal(rows[2][4], '[@foo_bar]');
  assert.equal(rows[3][4], `[@${fallbackKey}]`);
  return 'GFM · 表头、对齐、2 条数据均为 5 列';
}

export async function checkExports(cwd, output, fallbackKey) {
  assert.match(fallbackKey, /^[A-Z0-9]{8}$/u, 'Expected the native fixture item key');
  const files = [];
  for (const ext of ['tex', 'typ', 'md']) {
    const file = `matrix.${ext}`;
    const saved = await readFile(`${cwd}/${file}`);
    const clipboard = await readFile(`${cwd}/clipboard.${ext}`);
    assert.ok(saved.length && saved.equals(clipboard), `Clipboard mismatch: ${file}`);
    const text = saved.toString();
    let proof;
    if (ext === 'md') proof = checkGFM(text, fallbackKey);
    if (ext === 'tex') {
      assert.ok(text.includes('\\cite{foo_bar}') && text.includes(`\\cite{${fallbackKey}}`));
      assert.doesNotMatch(text, /\||\\hline/u);
      await writeFile(
        `${cwd}/review.tex`,
        String.raw`\documentclass[UTF8,fontset=fandol]{ctexart}
\usepackage{booktabs,tabularx}
\usepackage[paperwidth=36cm,paperheight=20cm,margin=2cm]{geometry}
\begin{document}
\input{matrix.tex}
\begin{thebibliography}{9}
\bibitem{foo_bar} Rivera, 2025. Field observations.
\bibitem{${fallbackKey}} Chen, 2024. Sampling methods.
\end{thebibliography}
\end{document}`,
      );
      for (let pass = 0; pass < 2; pass++) {
        execFileSync(
          'xelatex',
          ['-no-shell-escape', '-interaction=nonstopmode', '-halt-on-error', 'review.tex'],
          { cwd },
        );
      }
      const log = await readFile(`${cwd}/review.log`, 'utf8');
      assert.doesNotMatch(
        log,
        /^! |undefined (citations|references)|Citation .+ undefined|Missing character:/imu,
      );
      proof = 'XeLaTeX · 2 遍编译，0 错误，0 未解析引用';
      await copyFile(`${cwd}/review.pdf`, `${output}/latex.pdf`);
    }
    if (ext === 'typ') {
      assert.ok(text.includes('@foo_bar') && text.includes(`@${fallbackKey}`));
      await writeFile(
        `${cwd}/matrix.bib`,
        `@article{foo_bar, author={Rivera, Clara}, title={Field observations}, year={2025}, journal={Ecology Letters}}
@article{${fallbackKey}, author={Chen, Jo}, title={Sampling methods}, year={2024}, journal={Urban Ecology}}
`,
      );
      await writeFile(
        `${cwd}/review.typ`,
        `#set page(width: 36cm, height: auto, margin: 2cm)
#set text(font: ("Libertinus Serif", "Noto Sans CJK SC"))
#include "matrix.typ"
#bibliography("matrix.bib")
`,
      );
      execFileSync('typst', ['compile', 'review.typ', 'typst.pdf'], { cwd });
      proof = 'Typst · #bibliography 编译 0 错误';
      await copyFile(`${cwd}/typst.pdf`, `${output}/typst.pdf`);
    }
    const sha256 = createHash('sha256').update(saved).digest('hex');
    files.push({ file, bytes: saved.length, sha256, proof });
    await copyFile(`${cwd}/${file}`, `${output}/${file}`);
    await copyFile(`${cwd}/clipboard.${ext}`, `${output}/clipboard.${ext}`);
    console.log(file, saved.length, sha256, proof);
  }
  for (const file of ['review.tex', 'review.typ', 'review.log', 'matrix.bib']) {
    await copyFile(`${cwd}/${file}`, `${output}/${file}`);
  }
  return files;
}
