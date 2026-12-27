import { vi } from 'vitest';
import type { NeoCapability } from '../src/neo';

export function installNeoObservers() {
  const topics = new Map<string, Set<() => void>>();
  vi.stubGlobal('Services', {
    obs: {
      addObserver(listener: () => void, topic: string) {
        if (!topics.has(topic)) topics.set(topic, new Set());
        topics.get(topic)!.add(listener);
      },
      removeObserver(listener: () => void, topic: string) {
        topics.get(topic)?.delete(listener);
      },
    },
  });
  return (topic: string) => {
    for (const listener of topics.get(topic) ?? []) listener();
  };
}

interface CommandContext {
  readonly window: Window;
  readonly surface: string;
  readonly count: number;
}

interface Command {
  readonly id: string;
  readonly surfaces: readonly string[];
  readonly defaultBinding: string;
  isAvailable(context: CommandContext): boolean;
  run(context: CommandContext): void | Promise<void>;
}

export function neoWorkspaceHost() {
  const capabilities = new Map<string, NeoCapability>();
  const commands = new Map<string, Command>();
  const owners = new Set<Window>();
  const listeners = new Set<() => void>();
  let binding: string | null = 'k';
  const changed = () => {
    for (const listener of listeners) listener();
  };
  return {
    version: 1,
    capabilities,
    commands,
    owners,
    setPaletteBinding(key: string | null) {
      binding = key;
      changed();
    },
    registerCapability(capability: NeoCapability) {
      capabilities.set(capability.id, capability);
      return () => capabilities.delete(capability.id);
    },
    registerCommand(command: Command) {
      commands.set(command.id, command);
      changed();
      return () => {
        commands.delete(command.id);
        changed();
      };
    },
    attachCommandSurface(surface: string, owner: Window) {
      if (surface !== 'bases.workspace') throw new Error(`Unexpected command surface: ${surface}`);
      owners.add(owner);
      return () => {
        owners.delete(owner);
        changed();
      };
    },
    isBindingClaimed(commandId: string, owner: Window) {
      return binding !== null && commands.has(commandId) && owners.has(owner);
    },
    onHandoverChange(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispatchKey(event: KeyboardEvent, context: Omit<CommandContext, 'count'>) {
      const command = commands.get('bases.commands');
      if (
        !owners.has(context.window) ||
        !command?.surfaces.includes(context.surface) ||
        event.ctrlKey === event.metaKey ||
        event.key.toLowerCase() !== binding ||
        (event.target as HTMLElement).closest('input, textarea, select, [contenteditable]')
      )
        return false;
      void command.run({ ...context, count: 0 });
      return true;
    },
  };
}
