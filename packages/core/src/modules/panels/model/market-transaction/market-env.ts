import type { ExtensionNeed, Need, NeedState, UnitCapability, UnitManifest } from '@dsh-workbench/shared/host-internal/unit';
import { needsOf } from '@dsh-workbench/shared/host-internal/unit';
import { buildSupplyIndex, pluginRetentionOf } from '@dsh-workbench/shared/host-internal/supply';
import { pluginKeptOf, pluginKeptText, type PluginKept, type PluginReferences } from '../publish/plugin-actions';
import type { PluginLedger } from '../publish/plugin-ledger';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

export interface EnvDropper {
  usersOf(plugin: string, except?: string, roster?: readonly UnitManifest[]): string[];
  drop(
    unit: string,
    needs: readonly Need[] | undefined,
    before: UnitCapability,
    roster?: readonly UnitManifest[],
  ): Promise<string[]>;
}

function stateOf(before: UnitCapability, kind: NeedState['kind'], name: string): NeedState | undefined {
  return before.needs.find((item) => item.kind === kind && item.name === name);
}

export function createEnvDropper(options: {
  readonly catalog: () => readonly UnitManifest[];
  readonly isReleased?: ((unit: string) => boolean) | undefined;
  readonly ledger?: PluginLedger | undefined;
  readonly references?: (() => PluginReferences) | undefined;
  readonly run: (line: string, optional?: boolean) => Promise<void>;
  readonly removePlugin: (need: ExtensionNeed) => Promise<void>;
  readonly libUninstallCommand: (need: Need) => string;
  readonly removeReleaseBin?: ((name: string) => Promise<boolean>) | undefined;
  readonly beforeLibCommand?: (() => void) | undefined;
  readonly afterLibCommand?: (() => void) | undefined;
  readonly pluginPackagePrefix?: string | undefined;
  readonly logger?: { info?(message: string): void; warn?(message: string): void } | undefined;
}): EnvDropper {
  const { catalog, isReleased, ledger, run, removePlugin, logger, libUninstallCommand, pluginPackagePrefix } = options;

  function referencesOf(): PluginReferences {
    return options.references?.() ?? { trustworthy: false, unreadable: [] };
  }

  function usersOf(plugin: string, except?: string, roster?: readonly UnitManifest[]): string[] {
    return (roster ?? catalog())
      .filter(
        (item) =>
          item.id !== except &&
          !(isReleased?.(item.id) ?? false) &&
          needsOf(item).some((need) => need.kind === 'extension' && need.name === plugin),
      )
      .map((item) => item.id);
  }

  function libUsersOf(name: string, unit: string, roster: readonly UnitManifest[]): string[] {
    return roster
      .filter(
        (item) =>
          item.id !== unit &&
          !(isReleased?.(item.id) ?? false) &&
          needsOf(item).some((need) => need.kind === 'lib' && need.name === name),
      )
      .map((item) => item.id);
  }

  return {
    usersOf,

    async drop(unit, needs, before, roster) {
      const kept = new Set<string>();
      const known = roster ?? catalog();
      const index = buildSupplyIndex(
        known
          .filter((item) => options.isReleased?.(item.id) !== true)
          .map((item) => ({ id: item.id, needs: needsOf(item) })),
        { env: process.env, ...(pluginPackagePrefix === undefined ? {} : { packagePrefix: pluginPackagePrefix }) },
      );
      const extensions = (needs ?? []).filter((need): need is ExtensionNeed => need.kind === 'extension');
      const libs = (needs ?? []).filter((need) => need.kind === 'lib');
      const onMachine = new Set(
        before.needs
          .filter((state) => state.kind === 'extension' && state.status !== 'missing')
          .map((state) => state.name),
      );
      const unknown = !before.needs.some((state) => state.kind === 'extension');

      for (const need of extensions) {
        const users = usersOf(need.name, unit, known);
        const held = ledger?.heldAsPlugin(need.name) !== undefined;
        const retention = pluginRetentionOf({
          held,
          claimedBy: users,
          trustworthy: referencesOf().trustworthy,
        });
        if (retention !== 'remove') {
          for (const id of users) kept.add(id);
          const reason: PluginKept = pluginKeptOf(retention, {
            by: users,
            unreadable: referencesOf().unreadable,
          });
          hostLogOf(logger).info(`${pluginKeptText(reason)}`);
          continue;
        }
        if (!unknown && !onMachine.has(need.name)) continue;
        if (index.entryOf('extension', need.name)?.conflicted === true) {
          hostLogOf(logger).warn(`${need.name} 的来源声明有冲突，按插件名卸`);
        }
        await removePlugin(need);
      }

      const bins = (needs ?? []).filter(
        (need): need is Extract<Need, { kind: 'bin' }> => need.kind === 'bin' && need.install?.kind === 'release',
      );
      for (const need of bins) {
        const keepers = known
          .filter(
            (item) =>
              item.id !== unit &&
              !(isReleased?.(item.id) ?? false) &&
              needsOf(item).some(
                (one) => one.kind === 'bin' && one.name === need.name && one.install?.kind === 'release',
              ),
          )
          .map((item) => item.id);
        if (keepers.length > 0) {
          for (const id of keepers) kept.add(id);
          continue;
        }
        if (options.removeReleaseBin === undefined) continue;
        if (await options.removeReleaseBin(need.name)) {
          hostLogOf(logger).info(`收回了发布产物 ${need.name}`);
        }
      }

      for (const need of libs) {
        const keepers = libUsersOf(need.name, unit, known);
        if (keepers.length > 0) {
          for (const id of keepers) kept.add(id);
          continue;
        }
        const state = stateOf(before, 'lib', need.name);
        const present = state !== undefined && state.status !== 'missing';
        if (state !== undefined && !present) continue;
        if (index.entryOf('lib', need.name)?.conflicted === true) {
          hostLogOf(logger).warn(`${need.name} 的来源声明有冲突，按库名卸`);
        }
        options.beforeLibCommand?.();
        try {
          await run(libUninstallCommand(need), true);
        } finally {
          options.afterLibCommand?.();
        }
      }

      return [...kept];
    },
  };
}
