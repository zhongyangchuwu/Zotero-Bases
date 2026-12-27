import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { createUpdateFeed, releaseManifest, releaseTargets } from './release-metadata.mjs';
import { zip } from './zip.mjs';

const pinyinLicense = await readFile('node_modules/pinyin-pro/LICENSE', 'utf8');
const result = await build({
  entryPoints: ['src/bootstrap.ts'],
  bundle: true,
  format: 'iife',
  globalName: 'BasesBootstrap',
  charset: 'utf8',
  banner: { js: `/*! pinyin-pro\n${pinyinLicense}*/` },
  target: 'es2022',
  legalComments: 'inline',
  write: false,
  metafile: true,
  footer: {
    js: 'var { install, startup, shutdown, uninstall, onMainWindowLoad, onMainWindowUnload } = BasesBootstrap;',
  },
});
for (const input of Object.keys(result.metafile.inputs)) {
  if (!input.startsWith('src/') && !input.startsWith('node_modules/pinyin-pro/dist/esm/'))
    throw new Error(`Unexpected runtime dependency: ${input}`);
}
const [license, preferences, popup, manifest, pkg] = await Promise.all(
  [
    'LICENSE',
    'content/preferences.xhtml',
    'content/window.xhtml',
    'manifest.json',
    'package.json',
  ].map((path) => readFile(path)),
);
const files = [
  ['LICENSE', license],
  ['bootstrap.js', Buffer.from(result.outputFiles[0].contents)],
  ['content/preferences.xhtml', preferences],
  ['content/window.xhtml', popup],
];
const template = JSON.parse(manifest);
const { version } = JSON.parse(pkg);
if (template.version !== version) throw new Error('The package and manifest versions differ');
const targets = releaseTargets(version);
await mkdir('build', { recursive: true });
const sums = [];
for (const [index, target] of targets.entries()) {
  const manifest = releaseManifest(template, version, target);
  const xpi = zip([
    ...files,
    ['manifest.json', Buffer.from(JSON.stringify(manifest, null, 2) + '\n')],
  ]);
  const feed = createUpdateFeed(manifest, xpi);
  const [{ update_hash }] = feed.addons[manifest.applications.zotero.id].updates;
  const writes = [
    writeFile(`build/${target.asset}`, xpi),
    writeFile(`build/${target.feed}`, JSON.stringify(feed, null, 2) + '\n'),
  ];
  sums.push(`${update_hash.slice('sha256:'.length)}  ${target.asset}`);
  if (index === 0) {
    writes.push(writeFile('zotero-bases.xpi', xpi), writeFile('build/zotero-bases.xpi', xpi));
  }
  await Promise.all(writes);
  console.log(`Built build/${target.asset} and build/${target.feed}`);
}
await writeFile('build/SHA256SUMS.txt', sums.join('\n') + '\n');
