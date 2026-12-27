import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const REPOSITORY = 'zhongyangchuwu/Zotero-Bases';
const RELEASES = `https://github.com/${REPOSITORY}/releases`;
const STABLE_URL = `${RELEASES}/latest/download/updates.json`;
const BETA_URL = `https://raw.githubusercontent.com/${REPOSITORY}/update-feeds/updates-beta.json`;
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(beta|rc)\.(0|[1-9]\d*))?$/u;

function parseVersion(version) {
  const match = typeof version === 'string' && VERSION.exec(version);
  assert(
    match && match[0] === version,
    `Invalid release version: ${version}. Expected X.Y.Z, X.Y.Z-beta.N or X.Y.Z-rc.N.`,
  );
  const [, major, minor, patch, prerelease, serial = '0'] = match;
  const numbers = [major, minor, patch, serial].map(Number);
  assert(
    numbers.every((value) => value <= 0x7fffffff),
    `Version component out of range: ${version}`,
  );
  return {
    prerelease: !!prerelease,
    order: [
      ...numbers.slice(0, 3),
      prerelease === 'beta' ? 0 : prerelease === 'rc' ? 1 : 2,
      numbers[3],
    ],
  };
}

export function compareReleaseVersions(a, b) {
  // An already published feed may still have an unnumbered prerelease.
  const normalize = (version) =>
    typeof version === 'string' ? version.replace(/-(?:beta|rc)$/u, '$&.0') : version;
  const left = parseVersion(normalize(a)).order;
  const right = parseVersion(normalize(b)).order;
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return left[i] - right[i];
  return 0;
}

export function releaseTargets(version) {
  const { prerelease } = parseVersion(version);
  const name = `zotero-bases-${version}`;
  const beta = {
    asset: `${name}${prerelease ? '' : '-beta-channel'}.xpi`,
    feed: 'updates-beta.json',
    updateURL: BETA_URL,
  };
  // A stable release needs another XPI for Beta clients. Otherwise installing
  // that update replaces their update_url and silently leaves the Beta channel.
  return prerelease
    ? [beta]
    : [{ asset: `${name}.xpi`, feed: 'updates.json', updateURL: STABLE_URL }, beta];
}

export function releaseManifest(template, version, target) {
  return {
    ...template,
    version,
    browser_specific_settings: {
      ...template.browser_specific_settings,
      gecko: { ...template.browser_specific_settings.gecko, update_url: target.updateURL },
    },
    applications: {
      ...template.applications,
      zotero: { ...template.applications.zotero, update_url: target.updateURL },
    },
  };
}

export function createUpdateFeed(manifest, xpi) {
  const zotero = manifest.applications?.zotero;
  const { version } = manifest;
  const target = releaseTargets(version).find(({ updateURL }) => updateURL === zotero?.update_url);
  assert(target, 'The XPI must declare the public HTTPS update_url for its release channel');
  const { id, strict_min_version, strict_max_version } = zotero;
  const gecko = manifest.browser_specific_settings?.gecko;
  assert.equal(gecko?.update_url, zotero.update_url, 'The Gecko and Zotero update_urls must match');
  assert(
    typeof id === 'string' &&
      id.length > 0 &&
      id === gecko.id &&
      typeof strict_min_version === 'string' &&
      strict_min_version.length > 0 &&
      strict_min_version === gecko.strict_min_version &&
      typeof strict_max_version === 'string' &&
      strict_max_version.length > 0 &&
      strict_max_version === gecko.strict_max_version,
    'The Gecko and Zotero add-on IDs and compatibility bounds must match',
  );

  return {
    addons: {
      [id]: {
        updates: [
          {
            version,
            update_link: `${RELEASES}/download/v${version}/${target.asset}`,
            update_hash: `sha256:${createHash('sha256').update(xpi).digest('hex')}`,
            applications: { zotero: { strict_min_version, strict_max_version } },
          },
        ],
      },
    },
  };
}
