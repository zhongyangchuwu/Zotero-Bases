import { describe, expect, it } from 'vitest';
import {
  compareReleaseVersions,
  createUpdateFeed,
  releaseManifest,
  releaseTargets,
} from '../tools/release-metadata.mjs';

const id = 'bases@example.test';
const releases = 'https://github.com/zhongyangchuwu/Zotero-Bases/releases';
const betaURL =
  'https://raw.githubusercontent.com/zhongyangchuwu/Zotero-Bases/update-feeds/updates-beta.json';
const zotero = {
  id,
  update_url: `${releases}/latest/download/updates.json`,
  strict_min_version: '11.0',
  strict_max_version: '11.*',
};
const manifest = {
  version: '0.2.0',
  browser_specific_settings: { gecko: { ...zotero } },
  applications: { zotero },
};
const bytes = Buffer.from('abc');

describe('Zotero update feed', () => {
  it('publishes the checked package version, byte hash, and Zotero compatibility at the tag URL', () => {
    expect(createUpdateFeed(manifest, bytes)).toEqual({
      addons: {
        [id]: {
          updates: [
            {
              version: '0.2.0',
              update_link: `${releases}/download/v0.2.0/zotero-bases-0.2.0.xpi`,
              update_hash:
                'sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
              applications: {
                zotero: { strict_min_version: '11.0', strict_max_version: '11.*' },
              },
            },
          ],
        },
      },
    });
  });

  it.each([
    undefined,
    'updates.json',
    'https://example.org/updates.json',
    zotero.update_url.replace('https:', 'http:'),
  ])('rejects a missing, insecure, or unrelated feed URL: %s', (update_url) => {
    expect(() =>
      createUpdateFeed({ ...manifest, applications: { zotero: { ...zotero, update_url } } }, bytes),
    ).toThrow(/update_url/u);
  });

  it('refuses to publish when the compatibility fields disagree', () => {
    expect(() =>
      createUpdateFeed(
        {
          ...manifest,
          browser_specific_settings: { gecko: { ...zotero, strict_max_version: '12.*' } },
        },
        bytes,
      ),
    ).toThrow(/compatibility bounds/u);
  });

  it.each(['0.2.0-beta.1', '0.2.0-rc.1'])('publishes %s only to Beta', (version) => {
    const [target] = releaseTargets(version);
    expect(releaseTargets(version).map(({ feed }) => feed)).toEqual(['updates-beta.json']);
    const packed = releaseManifest(manifest, version, target);
    expect(packed.applications.zotero.update_url).toBe(betaURL);
    expect(packed.browser_specific_settings.gecko).toEqual(packed.applications.zotero);
    expect(createUpdateFeed(packed, bytes).addons[id].updates[0]).toMatchObject({
      version,
      update_link: `${releases}/download/v${version}/zotero-bases-${version}.xpi`,
    });
    expect(() => createUpdateFeed({ ...manifest, version }, bytes)).toThrow(/update_url/u);
  });

  it('keeps stable and Beta clients on their channel after updating to the same final version', () => {
    const version = '0.2.0';
    const [stable, beta] = releaseTargets(version);
    expect(stable.feed).toBe('updates.json');
    expect(beta.feed).toBe('updates-beta.json');
    const packed = releaseManifest(manifest, version, beta);
    expect(packed.applications.zotero.update_url).toBe(betaURL);
    expect(packed.browser_specific_settings.gecko).toEqual(packed.applications.zotero);
    expect(createUpdateFeed(packed, bytes).addons[id].updates[0].update_link).toBe(
      `${releases}/download/v${version}/zotero-bases-${version}-beta-channel.xpi`,
    );
  });

  it.each(['0.02.0', '0.2.0/other', '0.2.0-alpha.1', '0.2.0-beta', '0.2.0-rc', '0.2.0\n'])(
    'rejects an unsupported release version: %s',
    (version) => {
      expect(() => releaseTargets(version)).toThrow(/release version/u);
    },
  );

  it('prevents out-of-order tags from rolling back either channel', () => {
    const order = ['0.2.0-beta.2', '0.2.0-beta.10', '0.2.0-rc.1', '0.2.0', '0.2.1-beta.1'];
    expect([...order].reverse().sort(compareReleaseVersions)).toEqual(order);
    expect(compareReleaseVersions('0.2.0', '0.2.0')).toBe(0);
  });

  it('orders a numbered candidate after the existing unnumbered Beta history', () => {
    expect(compareReleaseVersions('0.7.0-beta.1', '0.7.0-beta')).toBeGreaterThan(0);
    expect(compareReleaseVersions('0.7.0-beta', '0.7.0')).toBeLessThan(0);
  });
});
