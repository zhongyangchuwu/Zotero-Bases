import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// The immutable PDF inputs used by Neo's release verification. No previous
// library, measurements, or detection data cross into the sandbox.
const sources = [
  ['paper-06', 14, 'r00000002', '5a3e73e2ef7601839a7856679f7708076a26753d619f490355a8d14c7e848fb6'],
  ['paper-04', 12, 'r00000001', '30f412be58eb8a8d73eca27f4daa8d755f7a89ebe66bcfac83928b46dc2d7718'],
];
const hashFile = async (file) =>
  createHash('sha256')
    .update(await readFile(file))
    .digest('hex');

export async function prepareDual(path, ecosystem) {
  const neoID = 'zotero-neo@zotero-neo';
  const neo = resolve(
    process.env.NEO_XPI ||
      (ecosystem
        ? '../Zotero-Neo/build/zotero-neo.xpi'
        : '../Zotero-Neo/build/zotero-neo-1.0.0-full.xpi'),
  );
  const neoHash = await hashFile(neo);
  let model;
  if (ecosystem) {
    await copyFile(neo, `${path}/neo.xpi`);
    await copyFile(
      new URL('../../Zotero-Neo/tools/dev-rdp-client.mjs', import.meta.url),
      `${path}/rdp-client.mjs`,
    );
    if (ecosystem === 'neo-first') return { neoID, neoHash };
    const { writePaperModelPack } = await import('../../Zotero-Neo/tools/paper-engine.mjs');
    const assets = JSON.parse(
      await readFile(
        new URL('../../Zotero-Neo/src/core/paper-model-assets.json', import.meta.url),
        'utf8',
      ),
    );
    const models = `${path}/profile/zotero-neo/models`;
    await mkdir(models, { recursive: true });
    const onnx = resolve(
      process.env.WORKBENCH_MODEL || '../pdf-figures/build/v4/vision/model.onnx',
    );
    const name = `v${assets.version}.bin`;
    const pack = writePaperModelPack(onnx, `${models}/${name}`);
    model = { name, engineVersion: assets.version, sha256: pack.sha256 };
  }
  const vault = resolve(process.env.WORKBENCH_VAULT || '../figure-lab/Vault/dev');
  const files = [];
  for (const [name, pages, source, hash] of sources) {
    const pdf = resolve(vault, source, 'pdf', `${hash}.pdf`);
    if ((await hashFile(pdf)) !== hash) throw new Error(`Unexpected PDF: ${pdf}`);
    await copyFile(pdf, `${path}/${name}.pdf`);
    files.push({ name, pages, hash });
  }
  if (ecosystem) return { neoID, neoHash, files, model };
  // Give the table a real scroll range using the bibliography on p. 11 of
  // paper-04. These text-only reference entries never go through the detector.
  const citations = execFileSync(
    'pdftotext',
    ['-raw', '-f', '11', '-l', '11', `${path}/paper-04.pdf`, '-'],
    { encoding: 'utf8' },
  )
    .split(/(?=^\d+\. )/mu)
    .slice(1, 32)
    .map((citation) => citation.replace(/-\n/gu, '').replace(/\s+/gu, ' ').trim());
  if (citations.length !== 31) throw new Error('Cannot read the references of paper-04');
  // The archived full XPI supplied its own model.
  await copyFile(neo, `${path}/profile/extensions/${neoID}.xpi`);
  return { neoID, neoHash, files, citations };
}

// Reuse Neo's RDP client inside the sandbox: no debugger socket on the host.
// A guarded browser-process evaluation releases the independent driver XPI.
export const ecosystemRdp = `
/zotero/zotero -no-remote -profile /run/profile -debug-text -start-debugger-server 6100 > /run/zotero.log 2>&1 &
zotero_pid=$!
trap 'kill "$zotero_pid" 2>/dev/null || true' EXIT
/audit-node --input-type=module <<'RDP'
import { connectRDP } from '/run/rdp-client.mjs';
const client = await connectRDP(6100, 60, 300);
try {
  const root = await client.request({ to: 'root', type: 'getProcess', id: 0 }, 5000);
  const target = await client.request({ to: root.processDescriptor.actor, type: 'getTarget' }, 5000);
  const acknowledged = await client.evaluate(
    target.process.consoleActor,
    \`(async () => {
      const profile = Services.dirsvc.get('ProfD', Components.interfaces.nsIFile).path;
      if (profile !== '/run/profile') throw new Error('Not the disposable audit profile');
      const { Zotero } = Services.wm.getMostRecentWindow('navigator:browser') ?? {};
      if (!Zotero) throw new Error('Missing Zotero main window for RDP dispatch');
      await Zotero.uiReadyPromise;
      if (Zotero.DataDirectory.dir !== '/run/data') throw new Error('Not the audit data directory');
      await IOUtils.writeUTF8('/run/rdp-ready', Services.appinfo.appBuildID);
      return Services.appinfo.appBuildID;
    })()\`,
    30000,
  );
  if (typeof acknowledged !== 'string' || !acknowledged)
    throw new Error('The Gecko RDP gate did not acknowledge the native build');
} finally {
  client.disconnect();
}
RDP
wait "$zotero_pid"
trap - EXIT
`;

// Runs in bwrap's private PID namespace. Sum the Zotero binary and exactly its
// descendants, excluding the shell launcher, Xvfb, bwrap, and this sampler.
export const dualMeter = `
(
  while :; do
    ps -eo pid=,ppid=,rss=,comm= | awk -v time="$EPOCHREALTIME" '
      { parent[$1]=$2; mem[$1]=$3; if ($4=="zotero-bin" && !root) root=$1 }
      END {
        if (!root) exit
        for (pid in mem) {
          p=pid
          while (p && p!=root) p=parent[p]
          if (p==root) {total+=mem[pid]; n++}
        }
        print time, total, n
      }'
    sleep 0.1
  done
) > /run/rss.tsv &
`;

export async function treeMemory(path) {
  const samples = (await readFile(`${path}/rss.tsv`, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => line.split(' ').map(Number))
    .filter(([, kib, count]) => kib > 0 && count > 0);
  if (!samples.length) throw new Error('No Zotero process-tree RSS readings');
  const [at, peakKiB, processes] = samples.reduce((max, sample) =>
    sample[1] > max[1] ? sample : max,
  );
  return {
    peakKiB,
    peakMiB: Math.round(peakKiB / 102.4) / 10,
    processes,
    at: Math.round(at * 1000),
    samples: samples.length,
  };
}
