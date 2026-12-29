import type { ApprovalCall, DshHostContext, DshToolDefinition, Parsed } from '@dsh-workbench/shared/host-internal';
import { depOnlyOutdated, hostSurface, isFailedApplication, ok, refuse, runningVersionOf, seamOf } from '@dsh-workbench/shared/host-internal';
import {
  type BundleChange,
  type ModuleUpdateBlock,
  type ModuleVersion,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { DiscoverPayload, MarketSourcesPayload } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { InstalledModule } from '@dsh-workbench/shared/host-internal';
import { moduleVersionFactsOf } from '@/shared/api/host/release/module-version-facts';
import type { BundleSupply, MarketEntry } from './market';
import type { MarketWriter } from '../market-write/intent';
import type { SharedDependency } from '../market-transaction/market-dependency';
import { pluginKeptText, type PluginUninstallOutcome } from '../publish/plugin-actions';
import { installedBlockedText } from '../market-transaction/market-blocked-text';
import type { MarketSourceGateway } from './market-source-tools';
import { argsOf, askOf, pair, presentTextOf, shortHeadline, textOf, workbenchModule } from '../approval/approval';
import type { PanelsToolApprovalDeps, PanelsToolDescriptor } from '../tools/tool-descriptor';
import type { PrereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';
import { textOutput } from '../tools/tool-output';

export const MARKET_CATEGORIES_OUTPUT = textOutput({
  categories: { type: 'array', items: { type: 'object', additionalProperties: true } },
  entries: { type: 'number' },
});

export const MARKET_SOURCES_OUTPUT = textOutput({
  sources: { type: 'array', items: { type: 'object', additionalProperties: true } },
});

export interface ListedModule extends MarketEntry {
  readonly installed?: string;
  readonly latest?: string;
  readonly refused?: readonly string[];
  readonly installedBlocked?: ModuleUpdateBlock;
}

export type ModuleVersionsRead =
  | { readonly ok: true; readonly modules: readonly ModuleVersion[] }
  | { readonly ok: false; readonly message: string };

export async function readModuleVersions(
  ctx: DshHostContext,
  readPrereleaseChannels: PrereleaseChannelsOf,
): Promise<ModuleVersionsRead> {
  try {
    const facts = await moduleVersionFactsOf({
      ctx,
      seam: seamOf(ctx),
      readPrereleaseChannels,
      running: runningVersionOf(import.meta.url),
      options: { force: false, check: true, scope: 'all' },
    });
    return { ok: true, modules: facts.modules };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    ctx.logger?.warn?.(`[dsh-workbench] 读模块版本失败：${message}`);
    return { ok: false, message };
  }
}

function supplyNamesOf(entry: MarketEntry): readonly string[] {
  return entry.needs
    .filter((need) => need.kind === 'extension' || need.kind === 'lib')
    .map((need) => need.name);
}

export function stateOf(entry: MarketEntry): string {
  switch (entry.capability.status) {
    case 'ok':
      return '已安装，可用';
    case 'missing':
      return '未安装';
    case 'outdated':
      return depOnlyOutdated(entry.capability)
        ? `已安装，可用（依赖有新版本：${entry.capability.detail ?? ''}）`
        : `已安装，版本较旧（${entry.capability.detail}）`;
    case 'degraded':
      return `可选依赖未安装（${entry.capability.detail}）`;
    case 'unsupported':
      return `需要更新的工作台（${entry.capability.detail}）`;
    default:
      return `无法探测：${entry.capability.detail}`;
  }
}

export function stateOfDependency(dep: SharedDependency): string {
  switch (dep.status) {
    case 'ok':
      return '已就绪';
    case 'outdated':
      return '有新版本';
    case 'unsatisfied':
      return '版本不符';
    case 'missing':
      return '未安装';
    default:
      return '无法探测';
  }
}

function versionArrow(installed: string | undefined, latest: string | undefined): string {
  if (installed === undefined) return '';
  return latest === undefined ? ` · ${installed}` : ` · ${installed} → ${latest}`;
}

function versionsOf(dep: SharedDependency): string {
  return versionArrow(dep.installed, dep.latest);
}

function listedVersionOf(entry: ListedModule): string {
  return versionArrow(entry.installed, entry.latest);
}

export function render(entries: readonly ListedModule[], shared: readonly SharedDependency[]): string {
  const modules =
    entries.length === 0
      ? '没有可安装的模块。'
      : entries
          .map(
            (entry) =>
              `${entry.unit} · ${stateOf(entry)}${listedVersionOf(entry)}${installedBlockedText(entry.installedBlocked)}` +
              (entry.refused === undefined || entry.refused.length === 0
                ? ''
                : ` · 拒因：${entry.refused.join('；')}`) +
              (supplyNamesOf(entry).length === 0 ? '' : ` · 插件 ${supplyNamesOf(entry).join('、')}`),
          )
          .join('\n');
  if (shared.length === 0) return modules;
  const deps = shared
    .map(
      (dep) =>
        `${dep.id} · ${stateOfDependency(dep)}${versionsOf(dep)}` +
        (dep.usedBy.length === 0 ? '' : ` · 供 ${dep.usedBy.join('、')} 使用`),
    )
    .join('\n');
  return `${modules}\n\n共用依赖（只能更新）：\n${deps}`;
}

const REMOVE_BLOCKED = new Set(['not-removable', 'management-required', 'stop-profile', 'bundle-in-use']);

function failureText(change: BundleChange): string {
  const code = change.errorCode ?? change.application;
  if (code === 'already-installed') {
    return '它已在这份工作台配置中，本次未能卸载（当前版本的 dsh 不能就地覆盖安装，需要先卸载再安装）';
  }
  const surface = hostSurface();
  if (REMOVE_BLOCKED.has(code)) {
    return `旧版无法卸载（dsh 不能就地覆盖正在使用的模块），从外部替换也失败。下一步：让用户在终端执行 dsh plugin --profile <名字> add <包>@<版本>，完成后${surface.restartHint}`;
  }
  if (code === 'bundle-list-failed') {
    return `模块已安装，但 dsh 没有加载它。下一步：让用户按安装详情处理，完成后${surface.restartHint}`;
  }
  const detail = (change.errorDetail ?? '').trim();
  return code === 'operation-error' && detail !== '' ? detail : code;
}

export function describeInstall(
  spec: string,
  module: InstalledModule,
  supply: BundleSupply,
  change: BundleChange,
  plugin: string,
): string {
  const verdict =
    change.application === 'applied'
      ? '安装完成，已生效'
      : change.application === 'restart-required'
        ? `安装完成，要${hostSurface().restartHint} 才生效`
        : change.application === 'overridden'
          ? '被更高层的声明覆盖，本次未生效'
          : `安装失败：${failureText(change)}`;
  const who = module.kind === 'module' ? `${module.unit}（${module.pkg}）` : module.pkg;
  const tail =
    supply.state === 'installed'
      ? `；它需要的${plugin}也已安装`
      : supply.state === 'pending-restart'
        ? `；重启后再安装它需要的${plugin}`
        : supply.state === 'not-a-module'
          ? '；但它不是工作台模块（没有 dsh.workbench 声明，不会出现在面板上）'
          : supply.state === 'failed'
            ? `；但它需要的插件未安装：${supply.reason}`
            : '';
  return `${verdict}：${who}${tail}（spec：${spec}）`;
}

export function describePluginUninstall(pkg: string, outcome: PluginUninstallOutcome, plugin: string): string {
  if (outcome.removed) return `已卸载 ${plugin} ${pkg}：没有其他使用者，文件已删除。`;
  return `已从已安装插件中移除 ${pkg}。${outcome.kept === undefined ? '' : pluginKeptText(outcome.kept)}`;
}

export function describeWorkbenchUpdate(change: BundleChange): string {
  if (isFailedApplication(change.application)) {
    return `更新失败：${failureText(change)}`;
  }
  if (change.application === 'overridden') return '被更高层的声明覆盖，本次未生效';
  return change.application === 'restart-required'
    ? `工作台已更新到新版本；要${hostSurface().restartHint} 才生效，重启由用户执行，agent 不要自行重启。`
    : '工作台已更新到新版本；客户端与宿主会自动更新生效，无需重启。';
}

export function usersOf(shared: readonly SharedDependency[], names: readonly (string | undefined)[]): string {
  const hit = shared.find(
    (item) => names.some((name) => name !== undefined && name !== '' && item.id === `extension:${name}`),
  );
  if (hit === undefined || hit.usedBy.length === 0) return '';
  return `它被 ${hit.usedBy.join('、')} 使用（本次改动的是它们的供给，状态已重新探测）`;
}

export interface MarketToolRuntime {
  readonly ctx: DshHostContext;
  readonly market: MarketWriter;
  readonly sources?: MarketSourceGateway | undefined;
  readonly categories?: (() => Promise<DiscoverPayload>) | undefined;
  readonly readSources?: (() => MarketSourcesPayload) | undefined;
  readonly readCategories?: (() => Promise<DiscoverPayload>) | undefined;
  readonly readPrereleaseChannels: PrereleaseChannelsOf;
}

export const noParams = { type: 'object', properties: {}, additionalProperties: false };

export function idParameters(description: string): DshToolDefinition['parameters'] {
  return {
    type: 'object',
    properties: { id: { type: 'string', description } },
    required: ['id'],
    additionalProperties: false,
  };
}

export function modulePrecheck(call: ApprovalCall, deps: PanelsToolApprovalDeps): string | undefined {
  return deps.probes?.moduleDenyOf?.(textOf(argsOf(call), 'id'));
}

export function pluginPrecheck(updating: boolean) {
  return (call: ApprovalCall, deps: PanelsToolApprovalDeps): string | undefined => {
    const lookup = deps.probes?.pluginDenyOf;
    if (lookup === undefined) return undefined;
    return lookup(textOf(argsOf(call), 'plugin'), updating);
  };
}

export function moduleSupplyApproval(install: boolean) {
  return (call: ApprovalCall): ReturnType<NonNullable<PanelsToolDescriptor<MarketToolRuntime>['approval']>> => {
    const raw = argsOf(call);
    const id = presentTextOf(raw, 'id') ?? presentTextOf(raw, 'unit');
    const verb = install ? '安装' : '更新';
    const verbEn = install ? 'installs' : 'updates';
    return askOf(
      `${call.name ?? ''} ${id ?? ''} changes the plugins and libraries a workbench module declares`,
      pair(
        `会${verb}${workbenchModule(id).zh}需要的插件与库，不替换模块包本身，允许吗？`,
        `it ${verbEn} the plugins the ${workbenchModule(id).en} declares, without replacing its package. Allow?`,
      ),
      pair(
        `agent 想${verb}${workbenchModule(id).zh}需要的插件与库，允许吗？`,
        `The agent wants to ${install ? 'install' : 'update'} the plugins ${workbenchModule(id).en} declares. Allow?`,
      ),
      shortHeadline(
        install ? '安装模块依赖' : '更新模块依赖',
        install ? 'Install module deps' : 'Update module deps',
        id,
      ),
    );
  };
}

export function bundleParse(raw: unknown): Parsed<unknown> {
  const record = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return textOf(record, 'spec') === ''
    ? refuse('缺少 spec（包名，可带版本，如 @scope/module@1.2.3）；也可以是 git 地址 / tarball / 本地绝对路径。')
    : ok(raw);
}
