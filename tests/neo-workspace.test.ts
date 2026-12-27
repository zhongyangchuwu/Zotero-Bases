import { describe, expect, it, vi } from 'vitest';
import type { NeoSource } from '../src/neo';
import { registerNeoWorkspace, resolveNeoWorkspaceOwner } from '../src/neo-workspace';
import { installNeoObservers, neoWorkspaceHost } from './neo-host-fixture';

describe('Neo workspace registration', () => {
  it('publishes the launch API and routes Reader and Main commands to their own live Main', async () => {
    const notify = installNeoObservers();
    const firstHost = neoWorkspaceHost();
    const source: NeoSource = { ZoteroNeo: { host: firstHost } };
    const owner = { closed: false } as Window;
    const other = { closed: false } as Window;
    const reader = { closed: false, top: owner } as Window;
    const browserReader = {
      closed: false,
      top: null,
      browsingContext: { top: { embedderElement: { ownerGlobal: other } } },
    } as unknown as Window;
    const detached = { closed: false, top: null } as Window;
    const api = { version: 1 as const, open: vi.fn(async () => {}) };
    const open = vi.fn(async (_owner: Window) => {});
    const report = vi.fn();
    const neo = registerNeoWorkspace(source, {
      providerId: 'bases',
      instanceId: 'first-startup',
      api,
      resolveOwner(window, surface) {
        return resolveNeoWorkspaceOwner(
          window,
          surface,
          (candidate): candidate is Window => candidate === owner || candidate === other,
        );
      },
      open,
      report,
    });
    try {
      const command = firstHost.commands.get('bases.open')!;
      expect(command.surfaces).toEqual(['main', 'reader']);
      expect(command.defaultBinding).toBe('<leader>ob');
      const palette = firstHost.commands.get('bases.commands')!;
      expect(palette.surfaces).toEqual(['bases.workspace']);
      expect(palette.defaultBinding).toBe('<C-k>');
      const published = firstHost.capabilities.get('bases.workspace');
      expect(published).toMatchObject({
        version: 1,
        providerId: 'bases',
        instanceId: 'first-startup',
      });
      expect(published?.api).toBe(api);
      const mainContext = { window: other, surface: 'main', count: 0 };
      const readerContext = { window: reader, surface: 'reader', count: 0 };
      await command.run(mainContext);
      await command.run(readerContext);
      expect(open.mock.calls[0]?.[0]).toBe(other);
      expect(open.mock.calls[1]?.[0]).toBe(owner);
      await command.run({ ...readerContext, window: browserReader });
      expect(open.mock.calls[2]?.[0]).toBe(other);
      expect(command.isAvailable({ ...readerContext, window: detached })).toBe(false);
      await command.run({ ...readerContext, window: detached });
      expect(open).toHaveBeenCalledTimes(3);

      const replacement = neoWorkspaceHost();
      source.ZoteroNeo = { host: replacement };
      notify('zotero-neo-host-changed');
      expect(firstHost.capabilities.has('bases.workspace')).toBe(false);
      expect(firstHost.commands.has('bases.open')).toBe(false);
      expect(replacement.capabilities.get('bases.workspace')).toMatchObject({
        instanceId: published?.instanceId,
      });
      await command.run(readerContext);
      expect(open).toHaveBeenCalledTimes(3);
      neo.dispose();
      expect(replacement.capabilities.has('bases.workspace')).toBe(false);
      expect(replacement.commands.has('bases.commands')).toBe(false);
      expect(report).not.toHaveBeenCalled();
    } finally {
      neo.dispose();
      vi.unstubAllGlobals();
    }
  });
});
