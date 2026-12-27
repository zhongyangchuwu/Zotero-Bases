const sizes = [
  ['narrow', '窄窗口'],
  ['wide', '宽窗口'],
];
const themes = [
  ['classic', '经典'],
  ['terminal', '终端'],
  ['modern', '现代'],
];
const modes = [
  ['light', '浅色'],
  ['dark', '深色'],
];
const views = [
  ['table', '表格'],
  ['digest', '摘要'],
  ['gallery', '画廊'],
  ['board', '看板'],
  ['triage', '分诊'],
];
const categories = {
  overflow: '溢出',
  clip: '裁切',
  overlap: '重叠',
  occlusion: '遮挡',
  contrast: '对比度',
  progress: '进度',
  stability: '切条位置稳定',
  feedback: '操作反馈',
  completion: '完成统计与返回入口',
  content: '极端内容',
};
const ratioNames = { text: '文字', badge: '标签', ring: '焦点环', bar: '进度条' };

const escapeHTML = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
const display = (value) =>
  typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value ?? '');
const number = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const ratio = (value) => {
  const n = number(value);
  return n === null ? '未采样' : `${n.toFixed(2)}:1`;
};
const imagePath = (prefix, file) => `${prefix}${encodeURIComponent(file)}`;

function collect(audit) {
  const reports = audit?.reports || [];
  const shots = new Map();
  const cases = new Map();
  for (const report of reports) {
    for (const shot of report.shots || []) shots.set(shot.file, shot);
    for (const item of report.polish || []) cases.set(item.key, item);
  }
  return { audit, reports, shots, cases };
}

function summary(data) {
  const counts = {};
  const violations = {};
  const ratios = {};
  let focusTotal = 0;
  let focusPassed = 0;
  for (const item of data.cases.values()) {
    for (const metric of item.metrics || []) {
      for (const [key, value] of Object.entries(metric.counts || {})) {
        const n = number(value);
        if (n !== null) counts[key] = (counts[key] || 0) + n;
      }
      for (const violation of metric.violations || []) {
        const key = violation.kind;
        violations[key] = (violations[key] || 0) + 1;
      }
      for (const [key, value] of Object.entries(metric.ratios || {})) {
        const n = number(value);
        if (n !== null) ratios[key] = key in ratios ? Math.min(ratios[key], n) : n;
      }
    }
    for (const focus of item.focus || []) {
      focusTotal++;
      if (focus.ok === true) focusPassed++;
    }
  }
  return { counts, violations, ratios, focusTotal, focusPassed };
}

function image(data, file, prefix, label) {
  const shot = data.shots.get(file);
  if (!shot) return `<div class="missing"><strong>${label}</strong><p>此记录没有该截图。</p></div>`;
  const path = escapeHTML(imagePath(prefix, shot.file));
  const title = escapeHTML(shot.title || shot.file);
  const dimensions =
    number(shot.width) !== null && number(shot.height) !== null
      ? `${shot.width} × ${shot.height} px`
      : '尺寸未记录';
  const sizeAttributes =
    number(shot.width) > 0 && number(shot.height) > 0
      ? ` width="${shot.width}" height="${shot.height}"`
      : '';
  return `<figure><figcaption><strong>${label}</strong><span>${title} · ${dimensions}</span></figcaption><a href="${path}"><img loading="lazy" decoding="async" src="${path}"${sizeAttributes} alt="${label}：${title}"></a><a class="original" href="${path}">查看原图 ↗</a></figure>`;
}

function pair(before, after, file) {
  return `<div class="pair">${image(before, file, 'before/', '修改前')}${image(after, file, './', '修改后')}</div>`;
}

function metric(data, caseKey, view) {
  return (data.cases.get(caseKey)?.metrics || []).find((item) => item.view === view);
}

function metricDetails(item, label) {
  if (!item)
    return `<div class="metric"><strong>${label}</strong><p>没有该视图的测量记录。</p></div>`;
  const counts = Object.entries(item.counts || {});
  const ratios = Object.entries(item.ratios || {});
  const violations = item.violations || [];
  return `<div class="metric"><strong>${label}</strong>
    <p>检测次数：${counts.length ? counts.map(([key, value]) => `${escapeHTML(categories[key] || key)} ${escapeHTML(value)}`).join(' · ') : '未记录'}</p>
    <p>最低对比度：${ratios.length ? ratios.map(([key, value]) => `${escapeHTML(ratioNames[key] || key)} ${escapeHTML(ratio(value))}`).join(' · ') : '未采样'}</p>
    <details><summary>异常记录 ${violations.length} 条</summary>${violations.length ? `<ul>${violations.map((v) => `<li><strong>${escapeHTML(categories[v.kind] || v.kind)}</strong> · ${escapeHTML(v.target)}<br><code>${escapeHTML(display(v.detail))}</code></li>`).join('')}</ul>` : '<p>该视图未记录异常。</p>'}</details>
  </div>`;
}

function focusDetails(data, key, label) {
  const focus = data.cases.get(key)?.focus;
  if (!focus?.length)
    return `<div class="metric"><strong>${label}</strong><p>没有焦点检查记录。</p></div>`;
  return `<div class="metric"><strong>${label} · ${focus.filter((item) => item.ok === true).length}/${focus.length} 通过</strong><ul>${focus.map((item) => `<li>${item.ok === true ? '通过' : '未通过'} · ${escapeHTML(item.name)} · 当前焦点 <code>${escapeHTML(display(item.active))}</code>${item.reason ? ` · ${escapeHTML(display(item.reason))}` : ''}</li>`).join('')}</ul></div>`;
}

function totalTable(before, after) {
  const keys = [
    ...new Set([
      ...Object.keys(categories),
      ...Object.keys(before.counts),
      ...Object.keys(after.counts),
      ...Object.keys(before.violations),
      ...Object.keys(after.violations),
    ]),
  ];
  return `<div class="scroll"><table><thead><tr><th scope="col">检测类别</th><th scope="col">修改前 · 尝试</th><th scope="col">修改前 · 异常</th><th scope="col">修改后 · 尝试</th><th scope="col">修改后 · 异常</th></tr></thead><tbody>${keys.map((key) => `<tr><th scope="row">${escapeHTML(categories[key] || key)}</th><td>${key in before.counts ? before.counts[key] : '未记录'}</td><td>${key in before.counts || key in before.violations ? before.violations[key] || 0 : '未记录'}</td><td>${key in after.counts ? after.counts[key] : '未记录'}</td><td>${key in after.counts || key in after.violations ? after.violations[key] || 0 : '未记录'}</td></tr>`).join('')}</tbody></table></div>`;
}

function auditMeta(data, label, prefix) {
  const a = data.audit || {};
  return `<article class="meta"><h3>${label}</h3><p>自动检查 ${escapeHTML(a.checks ?? '未记录')} 项 · 截图 ${data.shots.size} 张 · 场景 ${data.cases.size} 个</p><p>包大小 ${escapeHTML(a.bytes ?? '未记录')} 字节</p><p>SHA-256 <code>${escapeHTML(a.sha256 ?? '未记录')}</code></p><p>${data.reports.map((report) => `Zotero ${escapeHTML(report.version ?? '未记录')} · build ${escapeHTML(report.build ?? '未记录')}`).join('<br>') || '未记录运行版本'}</p><a href="${prefix}results.json">查看原始 JSON ↗</a></article>`;
}

export function polishReport(before, after) {
  const pre = collect(before);
  const post = collect(after);
  const preSummary = summary(pre);
  const postSummary = summary(post);
  const caseKeys = sizes.flatMap(([size]) =>
    themes.flatMap(([theme]) => modes.map(([mode]) => `${size}-${theme}-${mode}`)),
  );
  const standardFiles = new Set(
    caseKeys.flatMap((key) => views.map(([view]) => `${key}-${view}.png`)),
  );
  const allFiles = [...new Set([...pre.shots.keys(), ...post.shots.keys()])];
  const extras = allFiles.filter((file) => !standardFiles.has(file));
  const focusFile = extras.find(
    (file) => file.startsWith('narrow-classic-light-') && /focus/i.test(file),
  );
  const typical = [
    [
      '超长摘要与 28 位作者：分诊卡片是否完整可见',
      'narrow-classic-light-triage.png',
      'narrow-classic-light',
      'triage',
    ],
    [
      '窄屏标题列：操作按钮与标题的占位',
      'narrow-classic-light-table.png',
      'narrow-classic-light',
      'table',
    ],
    ['15 个标签与阅读进度', 'narrow-terminal-dark-digest.png', 'narrow-terminal-dark', 'digest'],
    [
      '画廊：无 PDF 网页与星标按钮',
      'wide-modern-light-gallery.png',
      'wide-modern-light',
      'gallery',
    ],
    ['回收后的撤销提示', 'narrow-classic-light-trash.png', 'narrow-classic-light', 'triage'],
    [
      '分诊完成：本次统计与键盘返回',
      'narrow-classic-light-complete.png',
      'narrow-classic-light',
      'triage',
    ],
  ];
  const extraTitle = (file) => pre.shots.get(file)?.title || post.shots.get(file)?.title || file;
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Zotero Bases · 工作区视觉审计</title>
<style>
:root{color-scheme:light;font:16px/1.65 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1c2935;background:#f3f5f7}*{box-sizing:border-box}body{max-width:1600px;margin:auto;padding:clamp(16px,3vw,44px)}h1,h2,h3,h4{line-height:1.25;color:#122536}h1{font-size:clamp(2rem,4vw,3.3rem);letter-spacing:-.035em;margin:.25em 0}h2{font-size:1.65rem;margin:0 0 .5em}h3{margin:0 0 .6em}h4{margin:0 0 .8em}p{margin:.5em 0}a{color:#174f92}a:focus-visible,summary:focus-visible{outline:3px solid #a24e00;outline-offset:3px}header,.section{margin:0 0 24px;padding:clamp(18px,3vw,32px);background:#fff;border:1px solid #d9e0e6;border-radius:16px}header{border-top:5px solid #23647a}.eyebrow{color:#386371;font-size:.8rem;font-weight:700;letter-spacing:.12em}.lead{max-width:76ch;color:#435666}nav{display:flex;flex-wrap:wrap;gap:8px 18px;margin-top:1.2em}nav a{font-weight:650}.meta-grid,.metric-pair,.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.meta,.metric,.missing{background:#f6f8fa;border:1px solid #dfe5ea;border-radius:10px;padding:14px;min-width:0}.meta code{overflow-wrap:anywhere}.meta p,.metric p{font-size:.92rem}figure{margin:0;min-width:0;background:#f6f8fa;border:1px solid #dfe5ea;border-radius:10px;overflow:hidden}figcaption{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 12px;padding:10px 12px;font-size:.9rem}figcaption span{color:#526371}img{display:block;width:100%;height:auto;background:#e8edf0}.original{display:inline-block;padding:8px 12px;font-size:.85rem}.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:.92rem}th,td{padding:9px 12px;border-bottom:1px solid #dfe5ea;text-align:left;white-space:nowrap}thead{background:#eef3f5}.ratio-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin:16px 0}.ratio-card{border-left:3px solid #6191a2;padding:4px 10px;background:#f6f8fa}.ratio-card strong{display:block}.case{margin:18px 0 0;border:1px solid #d9e0e6;border-radius:12px;overflow:hidden}.case>summary{padding:14px 16px;background:#eef3f5}.case-body{padding:16px}.view{margin:20px 0;padding-top:18px;border-top:1px solid #dfe5ea}.metric-pair{margin-top:12px}.metric ul{padding-left:1.3em;margin:.5em 0}.metric li{overflow-wrap:anywhere;margin:.3em 0}code{font: .87em ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere}details>summary{cursor:pointer;font-weight:650}.note{color:#526371;font-size:.9rem}.theme-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,560px),1fr));gap:18px}.theme-card{min-width:0}.theme-card .pair{gap:8px}.theme-card figcaption{display:block}.theme-card figcaption span{display:block}.typical{margin-top:24px}.typical+.typical{padding-top:24px;border-top:1px solid #dfe5ea}.extras>details{margin-top:12px}.extras summary{padding:10px;background:#eef3f5;border-radius:8px}.extras .pair{margin-top:10px}@media(max-width:700px){.meta-grid,.metric-pair,.pair{grid-template-columns:1fr}body{padding:12px}.section,header{padding:16px}}
</style></head><body>
<header><div class="eyebrow">ZOTERO BASES / ZOTERO 11 · LINUX / XVFB</div><h1>工作区视觉与键盘验收</h1><p class="lead">同一组 24 篇文献，包含 28 位合作者、15 个混合标签、无作者网页、42 条批注，以及从 0% 到 100% 的阅读进度。按窗口、主题与布局对照两个安装包的实测结果。点击截图查看原图。</p><nav aria-label="报告导航"><a href="#overview">测量总览</a><a href="#typical">典型场景</a><a href="#themes">六种主题</a><a href="#matrix">完整矩阵</a><a href="#extras">其他截图</a></nav></header>
<main><section class="section" id="overview"><h2>测量总览</h2><p class="note">次数是各视图记录的尝试次数之和；异常是记录条数，并非去重后的缺陷数。对比度为已采样值的最小值，未采样不代表通过。前后采样数量可能不同，不能仅凭异常总数判断改善。</p><div class="meta-grid">${auditMeta(pre, '修改前', 'before/')}${auditMeta(post, '修改后', './')}</div><h3>各类别检测</h3>${totalTable(preSummary, postSummary)}<p>键盘焦点检查：修改前 ${preSummary.focusPassed}/${preSummary.focusTotal} 通过；修改后 ${postSummary.focusPassed}/${postSummary.focusTotal} 通过。</p><div class="ratio-grid">${Object.entries(
    ratioNames,
  )
    .map(
      ([key, label]) =>
        `<div class="ratio-card"><strong>${label} · 最低对比度</strong>修改前 ${ratio(preSummary.ratios[key])}<br>修改后 ${ratio(postSummary.ratios[key])}</div>`,
    )
    .join(
      '',
    )}</div><p class="note">计算颜色按实际背景与透明度合成。文字和徽章要求至少 4.5:1，焦点环和 2px 进度条至少 3:1。几何检查区分可滚动的列轨道、泳道和控件自身的非预期溢出。</p></section>
<section class="section" id="typical"><h2>典型场景</h2>${typical.map(([title, file, key, view]) => `<article class="typical"><h3>${title}</h3>${pair(pre, post, file)}<details><summary>查看该布局的测量明细</summary><div class="metric-pair">${metricDetails(metric(pre, key, view), '修改前')}${metricDetails(metric(post, key, view), '修改后')}</div></details></article>`).join('')}<article class="typical"><h3>快速向下 16 次：焦点与粘性表头</h3>${focusFile ? pair(pre, post, focusFile) : ''}<details><summary>查看逐步键盘记录</summary><div class="metric-pair">${focusDetails(pre, 'narrow-classic-light', '修改前')}${focusDetails(post, 'narrow-classic-light', '修改后')}</div></details></article></section>
<section class="section" id="themes"><h2>六种主题 · 同场景对照</h2><p class="note">统一展示窄窗口表格视图；左右分别为修改前与修改后。其他尺寸和视图见完整矩阵。</p><div class="theme-grid">${themes.flatMap(([theme, themeLabel]) => modes.map(([mode, modeLabel]) => `<article class="theme-card"><h3>${themeLabel} · ${modeLabel}</h3>${pair(pre, post, `narrow-${theme}-${mode}-table.png`)}</article>`)).join('')}</div></section>
<section class="section" id="matrix"><h2>完整截图与测量</h2><p class="note">每组包含五个视图的前后截图、各类别检测次数、采样最低对比度和异常明细；键盘焦点记录单独列出。窗口及可用内容宽度取自对应审计记录。</p>${themes
    .map(
      ([theme, themeLabel]) =>
        `<h3>${themeLabel}</h3>${modes
          .map(([mode, modeLabel]) =>
            sizes
              .map(([size, sizeLabel]) => {
                const key = `${size}-${theme}-${mode}`;
                const dimensions = (data, label) => {
                  const item = data.cases.get(key);
                  return item
                    ? `${label} ${escapeHTML(item.width)} × ${escapeHTML(item.height)} · 双侧栏净宽 ${escapeHTML(item.net)} px · 分诊净宽 ${escapeHTML(item.triageNet)} px`
                    : `${label}未记录`;
                };
                return `<details class="case"><summary>${themeLabel} · ${modeLabel} · ${sizeLabel}</summary><div class="case-body"><p class="note">${dimensions(pre, '修改前')}；${dimensions(post, '修改后')}</p>${views.map(([view, label]) => `<section class="view"><h4>${label}</h4>${pair(pre, post, `${key}-${view}.png`)}<div class="metric-pair">${metricDetails(metric(pre, key, view), '修改前')}${metricDetails(metric(post, key, view), '修改后')}</div></section>`).join('')}<section class="view"><h4>键盘焦点检查</h4><div class="metric-pair">${focusDetails(pre, key, '修改前')}${focusDetails(post, key, '修改后')}</div></section></div></details>`;
              })
              .join(''),
          )
          .join('')}`,
    )
    .join('')}</section>
<section class="section extras" id="extras"><h2>其他截图</h2><p class="note">包括完成、空状态及其他实际记录的截图；若只在一侧存在，会明确标出缺失。</p>${extras.length ? extras.map((file) => `<details><summary>${escapeHTML(extraTitle(file))} · ${escapeHTML(file)}</summary>${pair(pre, post, file)}</details>`).join('') : '<p>没有其他截图记录。</p>'}</section></main></body></html>`;
}
