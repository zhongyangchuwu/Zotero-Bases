import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { crc32 } from 'node:zlib';
import { createUpdateFeed, releaseManifest, releaseTargets } from './release-metadata.mjs';

function members(xpi) {
  const end = xpi.length - 22;
  assert.equal(xpi.readUInt32LE(end), 0x06054b50);
  const count = xpi.readUInt16LE(end + 10);
  const directory = xpi.readUInt32LE(end + 16);
  let pointer = directory;
  let offset = 0;
  const actual = new Map();
  for (let i = 0; i < count; i++) {
    assert.equal(xpi.readUInt32LE(pointer), 0x02014b50);
    assert.equal(xpi.readUInt32LE(offset), 0x04034b50);
    assert.equal(xpi.readUInt32LE(pointer + 42), offset);
    assert.deepEqual(
      xpi.subarray(pointer + 6, pointer + 32),
      xpi.subarray(offset + 4, offset + 30),
    );
    assert.equal(xpi.readUInt16LE(pointer + 10), 0);
    assert.equal(xpi.readUInt32LE(pointer + 12), 33 << 16);
    assert.equal(xpi.readUInt32LE(pointer + 30), 0); // No extra fields or comments.
    const length = xpi.readUInt16LE(pointer + 28);
    const name = xpi.subarray(pointer + 46, pointer + 46 + length);
    assert.deepEqual(name, xpi.subarray(offset + 30, offset + 30 + length));
    const dataStart = offset + 30 + length;
    offset = dataStart + xpi.readUInt32LE(pointer + 20);
    const data = xpi.subarray(dataStart, offset);
    assert.equal(data.length, xpi.readUInt32LE(pointer + 24));
    assert.equal(crc32(data), xpi.readUInt32LE(pointer + 16));
    assert(!actual.has(name.toString()), 'Duplicate ZIP member');
    actual.set(name.toString(), data);
    pointer += 46 + length;
  }
  assert.equal(offset, directory);
  assert.equal(pointer, end);
  assert.deepEqual(
    [...actual.keys()],
    [
      'LICENSE',
      'bootstrap.js',
      'content/preferences.xhtml',
      'content/window.xhtml',
      'manifest.json',
    ],
  );
  return actual;
}

const template = JSON.parse(await readFile('manifest.json', 'utf8'));
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const lock = JSON.parse(await readFile('package-lock.json', 'utf8'));
assert.equal(template.version, version);
assert.equal(lock.version, version);
assert.equal(lock.packages[''].version, version);
const targets = releaseTargets(version);
const primary = await readFile('zotero-bases.xpi');
assert.deepEqual(await readFile('build/zotero-bases.xpi'), primary);
const source = new Map();
for (const path of ['LICENSE', 'content/preferences.xhtml', 'content/window.xhtml']) {
  source.set(path, await readFile(path));
}
const sums = [];
for (const [index, target] of targets.entries()) {
  const xpi = await readFile(`build/${target.asset}`);
  if (index === 0) assert.deepEqual(xpi, primary);
  const files = members(xpi);
  if (index === 0) source.set('bootstrap.js', files.get('bootstrap.js'));
  for (const [name, bytes] of source) assert.deepEqual(files.get(name), bytes);
  const manifest = JSON.parse(files.get('manifest.json'));
  assert.deepEqual(manifest, releaseManifest(template, version, target));
  const zotero = manifest.applications.zotero;
  assert.equal(zotero.strict_min_version, '11.0');
  assert.equal(zotero.strict_max_version, '11.*');
  const expected = createUpdateFeed(manifest, xpi);
  assert.deepEqual(JSON.parse(await readFile(`build/${target.feed}`, 'utf8')), expected);
  const [{ update_hash }] = expected.addons[zotero.id].updates;
  sums.push(`${update_hash.slice('sha256:'.length)}  ${target.asset}`);
  console.log(`Verified ${files.size} XPI members, ${target.asset} → ${target.feed}`);
}
assert.equal(await readFile('build/SHA256SUMS.txt', 'utf8'), sums.join('\n') + '\n');
