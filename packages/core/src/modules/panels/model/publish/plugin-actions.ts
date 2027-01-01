import { pluginRetentionOf, type PluginLedgerEntry } from '@dsh-workbench/shared/host-internal/supply';
import type { ActivityKept } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { SupplyPort } from '@dsh-workbench/shared/host-internal/adapters';
import type { PluginPlanStep } from '@dsh-workbench/shared/host-internal/base';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import { sourceProblemText } from '../market-transaction/market-dependency';
import { approvalDirsOf, runInstallStep, type BuildApproval } from '../market-transaction/market-pending-builds';
import type { ActionProgressReport, InstallRunOptions } from '../market-transaction/market-run-types';

export interface PluginUpdateOptions {
  readonly approvedBuilds?: readonly string[] | undefined;
  readonly report?: ActionProgressReport | undefined;
}
import { pluginNameOf, type PluginFiles } from './plugin-name';
import type { PluginLedger } from './plugin-ledger';
import type { PrereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';

export type PluginKept = ActivityKept;

export interface PluginUninstallOutcome {
  readonly removed: boolean;
  readonly name?: string;
  readonly kept?: PluginKept;
}

export interface PluginUpdateOutcome {
  readonly name?: string;
}

export interface PluginReferences {
  readonly trustworthy: boolean;
  readonly unreadable: readonly string[];
}

export function pluginKeptOf(
  retention: 'keep-held' | 'keep-claimed' | 'keep-unsure',
  detail: { readonly by: readonly string[]; readonly unreadable: readonly string[] },
): PluginKept {
  if (retention === 'keep-held') return { kind: 'held' };
  if (retention === 'keep-unsure') return { kind: 'unsure', unreadable: [...detail.unreadable] };
  return { kind: 'claimed', by: [...detail.by] };
}

export function pluginKeptText(kept: PluginKept): string {
  if (kept.kind === 'held') return '文件保留：用户自行安装的那一份，模块卸载时不删除。';
  if (kept.kind === 'unnamed') return '文件暂时保留：无法判断是哪个插件，无法确认使用方。';
  if (kept.kind === 'unsure') {
    return kept.unreadable.length === 0
      ? '文件暂时保留：无法确认其他使用方。'
      : `文件暂时保留：${kept.unreadable.join('、')} 无法读取使用了什么，无法确认它们是否使用它。`;
  }
  return `文件保留：${kept.by.join('、')} 仍在使用它。`;
}

export function pluginRemovedText(pkg: string): string {
  return `「${pkg}」已卸载：没有其他使用者，文件已删除。`;
}

export function pluginSweptText(pkg: string): string {
  return `已清理 ${pkg}：此前需要它的模块都已卸载，没有其他使用者，文件已删除。`;
}

export interface PluginActions {
  update(pkg: string, options?: PluginUpdateOptions): Promise<PluginUpdateOutcome>;
  uninstall(pkg: string, options?: PluginUpdateOptions): Promise<PluginUninstallOutcome>;
  sweep(claimedBy?: (plugin: string) => readonly string[]): Promise<readonly string[]>;
}

export function createPluginActions(options: {
  readonly ledger?: PluginLedger | undefined;
  readonly seam?: Seam | undefined;
  readonly command: string;
  readonly runAll: (steps: readonly PluginPlanStep[], options?: InstallRunOptions) => Promise<void>;
  readonly claimedBy?: ((plugin: string) => readonly string[]) | undefined;
  readonly references?: (() => PluginReferences) | undefined;
  readonly logger?: { info?(message: string): void; warn?(message: string): void } | undefined;
  readonly supply: SupplyPort;
  readonly readRegistry?: ((pkg: string) => string | undefined) | undefined;
  readonly readPrereleaseChannels: PrereleaseChannelsOf;
  readonly buildApproval?: BuildApproval | undefined;
}): PluginActions {
  const { ledger, seam, command, runAll, logger } = options;
  const supply = options.supply;
  const pluginFilesOf = (): PluginFiles | undefined => {
    const dir = supply.modules.vendorPluginsDir?.();
    const manifest = supply.modules.pluginManifestFile?.();
    return dir === undefined || manifest === undefined ? undefined : { dir, manifest };
  };

  function requireLedger(): PluginLedger {
    if (ledger === undefined) throw new Error('这个模块市场没有插件记录，无法操作已安装插件。');
    return ledger;
  }

  function requireHeld(pkg: string): { readonly entry: PluginLedgerEntry; readonly key: string } {
    const held = requireLedger();
    const direct = held.read(pkg);
    if (direct !== undefined) return { entry: direct, key: direct.package };
    const named = held.heldAsPlugin(pkg);
    if (named !== undefined) return { entry: named, key: named.package };
    const known = held.list().map((entry) => entry.name ?? entry.package);
    throw new Error(
      `插件记录中没有「${pkg}」（包名与插件名均可）；已安装插件：${known.join('、') || '（空）'}`,
    );
  }

  function referencesOf(): PluginReferences {
    return options.references?.() ?? { trustworthy: false, unreadable: [] };
  }

  type PluginDecision =
    | { readonly act: 'remove'; readonly plugin: string }
    | { readonly act: 'keep'; readonly kept: PluginKept; readonly plugin?: string };

  function decide(
    entry: PluginLedgerEntry,
    held: boolean,
    claimedBy?: (plugin: string) => readonly string[],
  ): PluginDecision {
    const plugin = pluginNameOf(entry, pluginFilesOf());
    if (plugin === undefined) return { act: 'keep', kept: { kind: 'unnamed' } };
    const refs = referencesOf();
    const by = claimedBy?.(plugin) ?? options.claimedBy?.(plugin) ?? [];
    const retention = pluginRetentionOf({ held, claimedBy: by, trustworthy: refs.trustworthy });
    if (retention === 'remove') return { act: 'remove', plugin };
    return { act: 'keep', kept: pluginKeptOf(retention, { by, unreadable: refs.unreadable }), plugin };
  }

  async function removeFiles(plugin: string, packageName: string, report?: ActionProgressReport): Promise<void> {
    if (seam === undefined) throw new Error('本机没有 shell 服务，无法删除插件文件。');
    const options: InstallRunOptions | undefined = report === undefined ? undefined : { report, source: 'plugin-remove' };
    const plan = supply.env.resolvePluginSource(undefined, process.env, {
      command,
      plugin,
      package: packageName,
      mode: 'remove',
    });
    if (!plan.ok) throw new Error(sourceProblemText(plan.problem, plan.env));
    await runAll(plan.steps, options);
  }

  return {
    async update(pkg, updateOptions) {
      const { entry } = requireHeld(pkg);
      const registry = options.readRegistry?.(entry.package) ?? entry.registry;
      if (entry.local === true || registry === undefined) {
        throw new Error(`「${entry.package}」从本地安装，没有可查询的新版本。`);
      }
      if (seam === undefined) throw new Error('本机没有 shell 服务，无法更新。');
      const latest = await supply.env.latestVersion({
        seam,
        name: entry.package,
        registry,
        force: true,
        prereleaseChannels: options.readPrereleaseChannels(),
      });
      if (latest === undefined) throw new Error(`读不到「${entry.package}」的新版本。`);
      const plan = supply.env.pluginInstallPlan({
        spec: `${entry.package}@${latest}`,
        command,
        registry,
        ...(entry.name === undefined ? {} : { pluginName: entry.name }),
      });
      if (!plan.ok) throw new Error(sourceProblemText(plan.problem, plan.env));
      const runOptions: InstallRunOptions | undefined =
        updateOptions?.report === undefined ? undefined : { report: updateOptions.report, source: 'plugin-update' };
      const approval = options.buildApproval ?? approvalDirsOf(undefined, supply.modules.buildPolicyDirs?.() ?? []);
      await runInstallStep({ command: plan.line, steps: plan.steps }, updateOptions?.approvedBuilds, approval, {
        run: (line) => runAll([{ kind: 'run', line }], runOptions),
        runAll: (steps) => runAll(steps, runOptions),
      });
      logger?.info?.(`[dsh-workbench] 把 ${entry.package} 更新到 ${latest}`);
      return { name: pluginNameOf(entry, pluginFilesOf()) ?? entry.name ?? entry.package };
    },

    async uninstall(pkg, uninstallOptions) {
      const ledger = requireLedger();
      const { entry, key } = requireHeld(pkg);
      ledger.release(key);
      const decision = decide(entry, false);
      if (decision.act === 'keep') {
        logger?.info?.(`[dsh-workbench] ${pluginKeptText(decision.kept)}`);
        return {
          removed: false,
          ...(decision.plugin === undefined ? {} : { name: decision.plugin }),
          kept: decision.kept,
        };
      }
      await removeFiles(
        decision.plugin,
        entry.local === true ? '' : entry.package,
        uninstallOptions?.report,
      );
      ledger.drop(key);
      logger?.info?.(`[dsh-workbench] ${pluginRemovedText(key)}`);
      return { removed: true, name: decision.plugin };
    },

    async sweep(claimedBy) {
      if (ledger === undefined) return [];
      const removed: string[] = [];
      for (const entry of ledger.all()) {
        if (entry.releasedAt === undefined) continue;
        const decision = decide(entry, false, claimedBy);
        if (decision.act === 'keep') continue;
        try {
          await removeFiles(decision.plugin, entry.local === true ? '' : entry.package);
        } catch (error) {
          logger?.warn?.(`[dsh-workbench] 清理 ${entry.package} 失败：${String(error)}`);
          continue;
        }
        ledger.drop(entry.package);
        removed.push(entry.package);
        logger?.info?.(`[dsh-workbench] ${pluginSweptText(entry.package)}`);
      }
      return removed;
    },
  };
}
