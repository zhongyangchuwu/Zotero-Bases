import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// The same immutable inputs as Neo's release verification. Only the two PDFs
// cross into the sandbox; no previous library, measurements or detection data.
const sources = [
  ['paper-06', 14, 'r00000002', '5a3e73e2ef7601839a7856679f7708076a26753d619f490355a8d14c7e848fb6'],
  ['paper-04', 12, 'r00000001', '30f412be58eb8a8d73eca27f4daa8d755f7a89ebe66bcfac83928b46dc2d7718'],
];
const hashFile = async (file) =>
  createHash('sha256')
    .update(await readFile(file))
    .digest('hex');

export async function prepareDual(path) {
  const neoID = 'zotero-neo@zotero-neo';
  const neo = resolve(
    process.env.NEO_XPI || '../Zotero-Neo-reader/build/zotero-neo-1.0.0-full.xpi',
  );
  const vault = resolve(process.env.WORKBENCH_VAULT || '../figure-lab/Vault/dev');
  const files = [];
  for (const [name, pages, source, hash] of sources) {
    const pdf = resolve(vault, source, 'pdf', `${hash}.pdf`);
    if ((await hashFile(pdf)) !== hash) throw new Error(`Unexpected PDF: ${pdf}`);
    await copyFile(pdf, `${path}/${name}.pdf`);
    files.push({ name, pages, hash });
  }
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
  const neoHash = await hashFile(neo);
  await copyFile(neo, `${path}/profile/extensions/${neoID}.xpi`);
  return { neoID, neoHash, files, citations };
}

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
