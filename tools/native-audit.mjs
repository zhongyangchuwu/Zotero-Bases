import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { zip } from './zip.mjs';
import { dualMeter, ecosystemRdp, prepareDual, treeMemory } from './dual-audit.mjs';

// No host profile, home, display, data directory or network is mounted in the sandbox.
const client = resolve(process.env.ZOTERO_DIR || 'build/host/app');
const archive = process.argv.includes('--dual-archive');
const ecosystem = process.argv.includes('--dual');
if (archive && ecosystem) throw new Error('Select either --dual or --dual-archive.');
const triage = process.argv.includes('--triage');
const polish = process.argv.includes('--polish');
const exporting = process.argv.includes('--export');
if (exporting && (archive || ecosystem || triage || polish || process.argv.includes('--phase2')))
  throw new Error('Select --export on its own.');
const picker = exporting && (await import('./export-check.mjs'));
const baseline = polish && process.argv.includes('--before');
if (polish && (archive || ecosystem || triage || process.argv.includes('--phase2')))
  throw new Error('Select --polish on its own.');
if (triage && (archive || ecosystem || process.argv.includes('--phase2')))
  throw new Error('Select --triage on its own.');
const dual = archive || ecosystem;
const xvfb = process.env.XVFB_ROOT
  ? resolve(process.env.XVFB_ROOT)
  : dual &&
    (await access('/usr/bin/Xvfb').then(
      () => false,
      () => resolve('../pdf-figures/build/zotero-figure/run/assets/xvfb-root'),
    ));
const xpi = resolve(process.env.BASES_XPI || 'build/zotero-bases.xpi');
const phase2 = !dual && process.argv.includes('--phase2');
const output = resolve(
  exporting
    ? 'build/ui-audit-export'
    : polish
      ? `build/ui-audit-polish${baseline ? '/before' : ''}`
      : ecosystem
        ? 'build/ui-audit-ecosystem'
        : archive
          ? 'build/ui-audit-dual-plugin'
          : triage
            ? 'build/ui-audit-triage'
            : phase2
              ? 'build/ui-audit-phase2'
              : 'build/ui-audit-native-parity',
);
const label = exporting
  ? '矩阵与综述导出'
  : polish
    ? '压力库 · 几何、对比度与键盘'
    : dual
      ? 'Bases × Neo · 跨插件科研闭环'
      : triage
        ? '阅读进度与文献分诊'
        : phase2
          ? 'Phase 2 · 摘要流、画廊与综述'
          : '原生文库工作区';
const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
const productID = manifest.applications.zotero.id;
const driverID = 'workspace-audit@local.invalid';
const driver = zip([
  [
    'manifest.json',
    Buffer.from(
      JSON.stringify({
        manifest_version: 2,
        name: 'Isolated workspace acceptance driver',
        version: '1.0',
        applications: {
          zotero: {
            id: driverID,
            update_url: 'https://127.0.0.1:9/offline-driver-updates.json',
            strict_min_version: '11.0',
            strict_max_version: '11.*',
          },
        },
      }),
    ),
  ],
  [
    'bootstrap.js',
    Buffer.concat([
      await readFile('tools/native-probe.js'),
      ...(phase2 ? [Buffer.from('\n'), await readFile('tools/phase2-probe.js')] : []),
      ...(triage ? [Buffer.from('\n'), await readFile('tools/triage-probe.js')] : []),
      ...(polish || exporting
        ? [
            Buffer.from('\n'),
            await readFile('tools/polish-geometry.js'),
            Buffer.from('\n'),
            await readFile('tools/polish-probe.js'),
          ]
        : []),
      ...(exporting
        ? [
            Buffer.from('\n'),
            await readFile('tools/export-geometry.js'),
            Buffer.from('\n'),
            await readFile('tools/export-probe.js'),
          ]
        : []),
      ...(ecosystem
        ? [
            Buffer.from(
              `\n${(await import('../../Zotero-Neo/tools/dev-rdp-client.mjs')).sendProbeMouse}\n`,
            ),
            await readFile('tools/ecosystem-probe.js'),
          ]
        : []),
      ...(archive
        ? await Promise.all(
            ['dual-probe', 'dual-notes', 'dual-reader', 'dual-lifetime'].map(async (name) =>
              Buffer.from(`\n${await readFile(`tools/${name}.js`, 'utf8')}`),
            ),
          )
        : []),
    ]),
  ],
]);
await Promise.all([access(xpi), access(`${client}/zotero`), access(`${xvfb || ''}/usr/bin/Xvfb`)]);
const packageBytes = await readFile(xpi);
const sha256 = createHash('sha256').update(packageBytes).digest('hex');
const run = await mkdtemp(resolve('build/native-run-'));
console.log('Isolated profile:', run);
await mkdir(`${run}/audit`);
if (!dual) await writeFile(`${run}/article.pdf`, article());

function article(index = 0, linked = false, pages = 2) {
  const [accent, title] = [
    ['0.04 0.34 0.40', 'A field guide to urban biodiversity'],
    ['0.26 0.29 0.59', 'Adaptive design for habitat surveys'],
    ['0.66 0.29 0.12', 'Canopy structure and thermal comfort'],
    ['0.17 0.42 0.29', 'Seasonal observations in public gardens'],
    ['0.36 0.23 0.45', 'Connectivity in fragmented landscapes'],
  ][index];
  const line = (x, y, size, text, bold = false) =>
    `BT /F${bold ? 2 : 1} ${size} Tf ${x} ${y} Td (${text}) Tj ET`;
  // The first page has a colored masthead and a chart. The second is solid red
  // so a live page-number error cannot pass the thumbnail pixel check.
  const stream = [
    `${accent} rg 0 715 612 77 re f`,
    '1 1 1 rg',
    line(44, 746, 20, 'FIELD   /   ECOLOGY', true),
    line(470, 748, 11, `Vol. 0${index + 1}     202${5 - index}`),
    ...(linked
      ? [line(44, 605, 14, 'Go to page two'), line(250, 605, 14, 'Open external link')]
      : []),
    line(44, 660, 24, title, true),
    line(
      44,
      628,
      14,
      ['Clara Rivera', 'Jo Chen', 'Alex Morgan', 'Arun Shah', 'Taylor Clark'][index],
    ),
    `${accent} rg`,
    line(44, 578, 14, 'ABSTRACT', true),
    '0.19 0.22 0.25 rg',
    ...[
      'Repeated seasonal surveys reveal how local conditions shape the distribution',
      'of native species. We compare neighborhood transects across a network of',
      'connected habitats and discuss implications for urban planning.',
    ].map((text, i) => line(44, 553 - i * 19, 13, text)),
    '0.94 0.96 0.97 rg 44 274 524 198 re f',
    ...Array.from(
      { length: 12 },
      (_, i) => `${accent} rg ${67 + 41 * i} 300 24 ${33 + ((i * 53 + index * 37) % 120)} re f`,
    ),
    '0.24 0.30 0.34 rg',
    line(44, 247, 11, 'FIGURE 1.   Seasonal abundance by study site.', true),
    ...[0, 1].flatMap((i) => [
      line(44 + 272 * i, 196, 16, i ? 'Results' : 'Study design', true),
      ...Array.from(
        { length: 7 },
        (_, j) =>
          `0.45 0.49 0.52 rg ${44 + 272 * i} ${170 - j * 15} ${j === 6 ? 145 : 237 - ((j * 13) % 25)} 3 re f`,
      ),
    ]),
    line(44, 31, 10, 'URBAN FIELD STUDIES     /     LOCAL TEST EDITION'),
    line(551, 31, 10, '1'),
    '',
  ].join('\n');
  const second = '1 0 0 rg 0 0 612 792 re f\n';
  const continuation = Array.from({ length: pages - 2 }, (_, i) => 9 + 2 * i);
  const kids = [3, 7, ...continuation].map((id) => `${id} 0 R`).join(' ');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages} /Kids [${kids}] >>`,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 6 0 R >> >> /Contents 5 0 R${linked ? ' /Annots [9 0 R 10 0 R]' : ''} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents 8 0 R >>',
    `<< /Length ${second.length} >>\nstream\n${second}endstream`,
    ...(linked
      ? [
          '<< /Type /Annot /Subtype /Link /Rect [44 601 155 620] /Border [0 0 0] /Dest [7 0 R /Fit] >>',
          '<< /Type /Annot /Subtype /Link /Rect [250 601 390 620] /Border [0 0 0] /A << /S /URI /URI (https://example.invalid/) >> >>',
        ]
      : []),
    ...continuation.flatMap((id, index) => {
      const page = stream.replace(line(551, 31, 10, '1'), line(551, 31, 10, String(index + 3)));
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 6 0 R >> >> /Contents ${id + 1} 0 R >>`,
        `<< /Length ${page.length} >>\nstream\n${page}endstream`,
      ];
    }),
  ];
  let pdf = '%PDF-1.4\n';
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const [index, object] of objects.entries()) {
    xref += `${String(pdf.length).padStart(10, '0')} 00000 n \n`;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  return `${pdf}${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`;
}

const table = {
  id: 'articles',
  name: 'Articles',
  scope: 'user',
  columns: exporting
    ? ['title', 'year', 'source', 'pdf']
    : [
        'title',
        'creators',
        'year',
        'pdf',
        'notesCount',
        'attachmentsCount',
        'tags',
        ...(triage ? [] : ['source']),
      ],
  columnWidths: {
    title: 305,
    creators: 155,
    year: 82,
    pdf: 70,
    notesCount: 86,
    attachmentsCount: 128,
  },
  filters: [],
  sorts: [{ column: 'title', direction: 'asc' }],
  frozenCount: 1,
};
const sandbox = `
set -eu
umask 077
export HOME=/run/home XDG_CONFIG_HOME=/run/home/config XDG_DATA_HOME=/run/home/share XDG_CACHE_HOME=/run/home/cache
export XDG_RUNTIME_DIR=/run/home/runtime TMPDIR=/tmp GDK_BACKEND=x11 MOZ_ENABLE_WAYLAND=0 LIBGL_ALWAYS_SOFTWARE=1
export __EGL_VENDOR_LIBRARY_FILENAMES=/usr/share/glvnd/egl_vendor.d/50_mesa.json
mkdir -m 700 -p "$HOME" "$XDG_RUNTIME_DIR"
mkdir -m 1777 /tmp/.X11-unix
coproc DISPLAY_SERVER { LD_LIBRARY_PATH=/xvfb/usr/lib /usr/bin/Xvfb -displayfd 1 -screen 0 1920x1200x24 -nolisten tcp -extension GLX 2>/run/xvfb.log; }
read -r -t 10 -u "\${DISPLAY_SERVER[0]}" display
export DISPLAY=:$display
${picker ? picker.pickerScript : ''}
${dual ? dualMeter : ''}
${ecosystem ? ecosystemRdp : 'exec /zotero/zotero -no-remote -profile /run/profile -debug-text > /run/zotero.log 2>&1'}
`;

async function runProfile(mode, restart = false, order) {
  const name = order ?? (restart ? 'restart' : mode);
  const path = `${run}/${order ?? mode}`;
  await mkdir(`${path}/profile/extensions`, { recursive: true });
  await mkdir(`${path}/data`, { recursive: true });
  const extra = dual ? await prepareDual(path, order) : {};
  if (order === 'bases-first') await writeFile(`${path}/reader-links.pdf`, article(0, true));
  if (polish) {
    for (const [index, pages] of [100, 12, 8, 14].entries())
      await writeFile(`${path}/reading-${pages}.pdf`, article(index, false, pages));
  }
  if (phase2 && !restart) {
    for (let i = 1; i <= 4; i++) await writeFile(`${path}/paper-${i}.pdf`, article(i));
  }
  if (triage && !restart) {
    await Promise.all(
      [11, 14].map((pages) => writeFile(`${path}/reading-${pages}.pdf`, article(0, false, pages))),
    );
  }
  const prefs = {
    'app.update.enabled': false,
    'app.update.auto': false,
    'extensions.update.enabled': false,
    'extensions.autoDisableScopes': 0,
    'extensions.logging.enabled': true,
    'extensions.systemAddon.update.enabled': false,
    'extensions.zotero.useDataDir': true,
    'extensions.zotero.dataDir': '/run/data',
    'extensions.zotero.sync.autoSync': false,
    'extensions.zotero.showPostUpgradeBanner': false,
    'extensions.zotero.sync.reminder.setUp.enabled': false,
    'extensions.zotero.sync.reminder.autoSync.enabled': false,
    'extensions.zotero.retractions.enabled': false,
    'extensions.zotero.sync.storage.enabled': false,
    'extensions.zotero.autoRecognizeFiles': true,
    'extensions.zotero.firstRun2': false,
    ...(dual && { 'extensions.zotero.firstRun': false }),
    ...(order && {
      'devtools.debugger.remote-enabled': true,
      'devtools.debugger.remote-websocket': false,
      'devtools.debugger.force-local': true,
      'devtools.debugger.prompt-connection': false,
    }),
    'extensions.zotero.reportTranslationFailure': false,
    'extensions.zotero.httpServer.enabled': false,
    'extensions.zotero.automaticScraperUpdates': false,
    'extensions.zotero.streaming.enabled': false,
    'extensions.zoteroOpenOfficeIntegration.skipInstallation': true,
    'intl.locale.requested': 'en-US',
    'browser.theme.toolbar-theme': 1,
    'extensions.zotero.debug.level': 4,
    ...(!((triage || exporting) && restart) && {
      'extensions.zotero-bases.preferences.v1': JSON.stringify({
        language: 'en-US',
        openOnStartup: true,
        openMode: mode,
        ...((polish || exporting) && {
          shell: { leftOpen: true, rightOpen: true, leftWidth: 190, rightWidth: 300 },
        }),
      }),
      'extensions.zotero-bases.schema.v1': '[]',
      'extensions.zotero-bases.views.v1': JSON.stringify({ views: [table], active: table.id }),
    }),
  };
  await Promise.all([
    ...(!restart
      ? [
          writeFile(
            order ? `${path}/bases.xpi` : `${path}/profile/extensions/${productID}.xpi`,
            packageBytes,
          ),
          writeFile(`${path}/profile/extensions/${driverID}.xpi`, driver),
        ]
      : []),
    writeFile(
      `${path}/profile/user.js`,
      Object.entries(prefs)
        .map(([key, value]) => `user_pref(${JSON.stringify(key)}, ${JSON.stringify(value)});`)
        .join('\n'),
    ),
    writeFile(
      `${path}/plan.json`,
      JSON.stringify({
        mode,
        productID,
        basesVersion: manifest.version,
        table,
        phase2,
        restart,
        triage,
        polish,
        exporting,
        dual,
        ecosystem: order,
        sha256,
        ...extra,
      }),
    ),
    ...(restart ? [rm(`${path}/results.json`)] : []),
  ]);
  const result = spawnSync(
    'bwrap',
    [
      '--unshare-net',
      '--unshare-pid',
      '--unshare-ipc',
      '--unshare-uts',
      '--die-with-parent',
      '--new-session',
      '--clearenv',
      '--setenv',
      'PATH',
      '/usr/bin',
      '--setenv',
      'LANG',
      'C.UTF-8',
      '--setenv',
      'LC_ALL',
      'C.UTF-8',
      '--setenv',
      'TZ',
      'UTC',
      '--ro-bind',
      '/usr',
      '/usr',
      ...(xvfb
        ? [
            '--overlay-src',
            '/usr/bin',
            '--overlay-src',
            `${xvfb}/usr/bin`,
            '--ro-overlay',
            '/usr/bin',
            '--ro-bind',
            xvfb,
            '/xvfb',
          ]
        : []),
      '--symlink',
      'usr/bin',
      '/bin',
      '--symlink',
      'usr/lib',
      '/lib',
      '--symlink',
      'usr/lib',
      '/lib64',
      '--symlink',
      'usr/bin',
      '/sbin',
      ...['/etc/fonts', '/etc/ld.so.cache', '/etc/glvnd', '/sys/devices/system/cpu'].flatMap(
        (file) => ['--ro-bind-try', file, file],
      ),
      '--proc',
      '/proc',
      '--dev',
      '/dev',
      '--tmpfs',
      '/tmp',
      '--bind',
      path,
      '/run',
      '--bind',
      `${run}/audit`,
      '/audit',
      ...(picker ? await picker.pickerMount() : []),
      ...(dual ? [] : ['--ro-bind', `${run}/article.pdf`, '/article.pdf']),
      '--ro-bind',
      client,
      '/zotero',
      ...(order ? ['--ro-bind', process.execPath, '/audit-node'] : []),
      '--chdir',
      '/run',
      '/usr/bin/bash',
      '-c',
      sandbox,
    ],
    { stdio: 'inherit', timeout: dual || polish ? 360000 : 150000, killSignal: 'SIGKILL' },
  );
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`Zotero exit: ${result.status} ${result.signal ?? ''}. See ${path}/zotero.log`);
  const report = JSON.parse(await readFile(`${path}/results.json`, 'utf8'));
  const log = await readFile(`${path}/zotero.log`, 'utf8');
  report.mode = name;
  report.removeController = (log.match(/removeController/gu) ?? []).length;
  await copyFile(`${path}/zotero.log`, `${run}/audit/zotero-${name}.log`);
  if (dual) {
    report.neoHash = extra.neoHash;
    report.tree = await treeMemory(path);
    await copyFile(`${path}/rss.tsv`, `${run}/audit/rss${order ? `-${order}` : ''}.tsv`);
  }
  const watchers = new Set();
  let registered = 0;
  for (const [, action, id] of log.matchAll(
    /(Registering notifier observer|Unregistering notifier observer in notifier with id) '((?:zotero-bases|neo-visual-library|zotero-neo)[^']*)'/gi,
  )) {
    if (action.startsWith('Register')) {
      watchers.add(id);
      registered++;
    } else watchers.delete(id);
  }
  report.notifierLog = { registered, remaining: [...watchers] };
  console.log(`${name}:`, report.checks.map(({ name }) => name).join(' / '));
  if (
    report.failure ||
    report.issues?.length ||
    report.errors.length ||
    ((order || triage || polish || exporting) && report.hostErrors.length) ||
    report.removeController ||
    !registered ||
    watchers.size
  ) {
    console.error(report.failure, report.issues, report.errors, report.notifierLog, {
      ...((triage || polish || exporting) && { hostErrors: report.hostErrors }),
      removeController: report.removeController,
    });
    throw new Error(
      `Native audit failed. Diagnostics: ${path}/results.json and ${path}/zotero.log`,
    );
  }
  return report;
}

const reports = ecosystem
  ? [await runProfile('tab', false, 'bases-first'), await runProfile('tab', false, 'neo-first')]
  : [
      await runProfile('tab'),
      ...(archive || polish
        ? []
        : [
            phase2 || triage || exporting
              ? await runProfile('tab', true)
              : await runProfile('window'),
          ]),
    ];
if ((triage || exporting) && !(reports[1].processStartedAt > reports[0].processStartedAt))
  throw new Error(`Missing a fresh Zotero process for the restart. Diagnostics: ${run}`);
const [main] = reports;
if (picker) {
  await mkdir(output, { recursive: true });
  main.files = await picker.checkExports(`${run}/audit`, output, main.fallbackKey);
  await copyFile(`${run}/tab/picker.log`, `${output}/picker.log`);
}
const checks = reports.flatMap((report) => report.checks);
const shots = reports.flatMap((report) => report.shots);
const escaped = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const html = `<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Zotero Bases · ${label}</title>
<style>
:root{color-scheme:light dark;font:16px/1.65 system-ui,sans-serif;background:light-dark(#f3f5f7,#14171b);color:light-dark(#202935,#e7ecf0)}body{max-width:1600px;margin:0 auto;padding:3vw}h1{font-weight:640;letter-spacing:-.03em;line-height:1.15}header,details,figure{background:light-dark(white,#222831);border:1px solid light-dark(#dce1e7,#3a424e);border-radius:12px;margin:0 0 20px;padding:1.2em}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,590px),1fr));gap:18px}section figure{margin:0}img{display:block;width:100%;height:auto}figcaption,summary{font-weight:600;margin-bottom:.65em}small{float:right;color:light-dark(#566476,#c4cbd4);font-weight:400}a{color:light-dark(#245a9f,#9fbef8)}code{overflow-wrap:anywhere;white-space:pre-wrap}summary{cursor:pointer}header p{margin:0}strong{color:light-dark(#126f53,#6ad6aa)}li{margin-bottom:.45em}
${exporting ? '.files{grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));margin-bottom:20px}' : ''}
</style>
<header><p>ZOTERO BASES　/　${escaped(manifest.version)}${dual ? `　×　ZOTERO NEO　/　${escaped(archive ? '1.0.0 FULL' : main.packages.neo.version)}` : ''}</p><h1>${label} · 视觉验收</h1><p>Zotero ${escaped(main.version)} · Linux / Xvfb · 独立离线 Profile · <strong>${checks.length} 项通过</strong> · 插件控制台错误 0 · removeController 0 · <a href="results.json">原始记录</a></p><code>SHA-256　${sha256}</code>${dual ? `<br><code>Neo SHA-256　${main.neoHash}</code>${reports.map(({ mode, tree }) => `<p>${escaped(mode)} · 进程树峰值 RSS ${tree.peakMiB} MiB · <a href="rss${ecosystem ? `-${mode}` : ''}.tsv">${tree.samples} 次采样</a></p>`).join('')}` : ''}</header>
${
  exporting
    ? `<section class="files">${main.files
        .map(({ file, bytes, proof }) => {
          const pdf = file.endsWith('.tex')
            ? 'latex.pdf'
            : file.endsWith('.typ')
              ? 'typst.pdf'
              : '';
          return `<figure><figcaption><a href="${file}">${file}</a> · ${bytes} B${pdf ? ` · <a href="${pdf}">编译 PDF</a>` : ''}</figcaption>预览、剪贴板、文件一致<br>${escaped(proof)}</figure>`;
        })
        .join('')}</section>`
    : ''
}
<details><summary>展开数据库、交互和清理证据</summary><ol>${checks.map(({ name, evidence }) => `<li>${escaped(name)}　<code>${escaped(JSON.stringify(evidence))}</code></li>`).join('')}</ol></details>
${(dual || triage || polish || exporting
  ? [...new Set(shots.map(({ group }) => group))]
  : phase2
    ? ['学术视图', '筛选与命令', '综述导出', '主题对照', '响应式布局', '大库与缓存']
    : ['工作区', '主题对照', '检查器', '批量与生命周期', '响应式布局']
)
  .map(
    (group) =>
      `<h2>${escaped(group)}</h2><section>${shots
        .filter((shot) => shot.group === group)
        .map(
          ({ file, title, width, height }) =>
            `<figure><figcaption><small>${width} × ${height}</small>${escaped(title)}</figcaption><a href="${file}"><img loading="lazy" src="${file}" width="${width}" height="${height}" alt="${escaped(title)}"></a></figure>`,
        )
        .join('')}</section>`,
  )
  .join('')}</html>`;
await mkdir(output, { recursive: true });
if (dual)
  await Promise.all(
    (ecosystem ? reports.map(({ mode }) => `rss-${mode}.tsv`) : ['rss.tsv']).map((file) =>
      copyFile(`${run}/audit/${file}`, `${output}/${file}`),
    ),
  );
await Promise.all(shots.map(({ file }) => copyFile(`${run}/audit/${file}`, `${output}/${file}`)));
const data = { checks: checks.length, sha256, bytes: packageBytes.length, reports };
await writeFile(`${output}/results.json`, JSON.stringify(data, null, 2) + '\n');
if (polish && !baseline) {
  const { polishReport } = await import('./polish-report.mjs');
  const before = JSON.parse(await readFile(`${output}/before/results.json`, 'utf8'));
  await writeFile(`${output}/index.html`, polishReport(before, data));
} else await writeFile(`${output}/index.html`, html);
for (const report of reports)
  await copyFile(`${run}/audit/zotero-${report.mode}.log`, `${output}/zotero-${report.mode}.log`);
await rm(run, { recursive: true });
if (polish) {
  const faults = main.polish.flatMap(({ key, metrics, focus }) => [
    ...metrics.flatMap(({ view, violations }) => violations.map((v) => ({ key, view, ...v }))),
    ...focus.filter(({ ok }) => !ok).map((v) => ({ key, ...v })),
  ]);
  console.log(
    `${baseline ? 'BEFORE' : 'AFTER'} · ${main.polish.length} cases · ${faults.length} findings`,
  );
  if (faults.length && !baseline) {
    console.error(faults.slice(0, 8));
    throw new Error(`Polish audit failed. Diagnostics: ${output}/results.json`);
  }
}
console.log(
  `${baseline ? 'BASELINE' : 'PASS'} ${checks.length} native checks; ${shots.length} screenshots: ${output}/index.html`,
);
