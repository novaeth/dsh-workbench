import { toolRegistryOf } from '../tools/tool-registry-guard';
import type { DshHostContext, DshToolDefinition } from '@dsh-workbench/shared/host';
import type { DiscoverPayload } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { BundleChange, ModuleUpdateBlock, ModuleVersion } from '@/kernel/contract/bundle-install';
import { depOnlyOutdated, hostSurface, runningVersionOf, seamOf } from '@dsh-workbench/shared/host';
import { moduleVersionsHandler } from '@/shared/api/host/release/bundle-routes';
import type { InstalledModule } from '@dsh-workbench/shared/host';
import type { BundleSupply, MarketEntry } from './market';
import { marketWriteIntentOf, type MarketWriter } from '../market-write/intent';
import type { SharedDependency } from '../market-install/market-dependency';
import { pluginKeptText, type PluginUninstallOutcome } from '../publish/plugin-actions';
import { pluginTermOf } from '@/shared/api/host/prompt/plugin-term';
import { installedBlockedText } from '../market-install/market-blocked-text';
import { marketCategoriesTool } from './market-categories-tool';
import { marketSourcesTool } from './market-sources-tool';
import { marketSourceToolsOf, textArg, type MarketSourceGateway } from './market-source-tools';

export type { MarketSourceGateway } from './market-source-tools';
import { textOutput } from '../tools/tool-output';
import {
  MODULES_INSTALL_BUNDLE_TOOL,
  MODULES_INSTALL_TOOL,
  MODULES_LIST_TOOL,
  MODULES_UNINSTALL_PLUGIN_TOOL,
  MODULES_UNINSTALL_TOOL,
  MODULES_UPDATE_DEPENDENCY_TOOL,
  MODULES_UPDATE_PLUGIN_TOOL,
  MODULES_UPDATE_TOOL,
  MODULES_UPDATE_WORKBENCH_TOOL,
} from '../../unit';

interface ListedModule extends MarketEntry {
  readonly installed?: string;
  readonly latest?: string;
  readonly refused?: readonly string[];
  readonly installedBlocked?: ModuleUpdateBlock;
}

async function readModuleVersions(ctx: DshHostContext): Promise<readonly ModuleVersion[]> {
  try {
    const payload = (await moduleVersionsHandler(
      ctx,
      seamOf(ctx),
      runningVersionOf(import.meta.url),
    )(new URLSearchParams())) as {
      readonly modules?: readonly ModuleVersion[];
    };
    return payload.modules ?? [];
  } catch (error) {
    ctx.logger?.warn?.(
      `[dsh-workbench] 读模块版本失败：${error instanceof Error ? error.message : String(error)}`,
    );
    return [];
  }
}

function supplyNamesOf(entry: MarketEntry): readonly string[] {
  return entry.needs
    .filter((need) => need.kind === 'extension' || need.kind === 'lib')
    .map((need) => need.name);
}

function stateOf(entry: MarketEntry): string {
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

function stateOfDependency(dep: SharedDependency): string {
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

function render(entries: readonly ListedModule[], shared: readonly SharedDependency[]): string {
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

function describeInstall(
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

const OUTPUT = textOutput({
  modules: { type: 'array', items: { type: 'object', additionalProperties: true } },
  shared: { type: 'array', items: { type: 'object', additionalProperties: true } },
});



function describePluginUninstall(pkg: string, outcome: PluginUninstallOutcome, plugin: string): string {
  if (outcome.removed) return `已卸载 ${plugin} ${pkg}：没有其他使用者，文件已删除。`;
  return `已从已安装插件中移除 ${pkg}。${outcome.kept === undefined ? '' : pluginKeptText(outcome.kept)}`;
}

function describeWorkbenchUpdate(change: BundleChange): string {
  if (change.application === 'failed' || change.application === 'cancelled') {
    return `更新失败：${failureText(change)}`;
  }
  return change.application === 'restart-required'
    ? `工作台已更新到新版本；要${hostSurface().restartHint} 才生效，重启由用户执行，agent 不要自行重启。`
    : '工作台已更新到新版本；客户端与宿主会自动更新生效，无需重启。';
}

function usersOf(shared: readonly SharedDependency[], names: readonly (string | undefined)[]): string {
  const hit = shared.find(
    (item) => names.some((name) => name !== undefined && name !== '' && item.id === `extension:${name}`),
  );
  if (hit === undefined || hit.usedBy.length === 0) return '';
  return `它被 ${hit.usedBy.join('、')} 使用（本次改动的是它们的供给，状态已重新探测）`;
}

export function registerMarketTools(
  ctx: DshHostContext,
  market: MarketWriter,
  sources?: MarketSourceGateway,
  categories?: () => Promise<DiscoverPayload>,
): Array<() => void> {
  const tools = toolRegistryOf(ctx, '跳过模块市场工具注册');
  if (tools === undefined) return [];

  const noParams = { type: 'object', properties: {}, additionalProperties: false };

  function idParameters(description: string): DshToolDefinition['parameters'] {
    return {
      type: 'object',
      properties: { id: { type: 'string', description } },
      required: ['id'],
      additionalProperties: false,
    };
  }

  function moduleSupplyTool(spec: {
    readonly name: string;
    readonly description: string;
    readonly install: boolean;
  }): DshToolDefinition {
    return {
      name: spec.name,
      description: spec.description,
      parameters: idParameters('模块标识（如 issues）。'),
      output: OUTPUT,
      async execute(raw: unknown) {
        const id = textArg(raw, 'id');
        const entry = spec.install
          ? await market.install(id, { intent: marketWriteIntentOf({ action: 'install', unit: id }) })
          : await market.update(id, { intent: marketWriteIntentOf({ action: 'update', unit: id }) });
        const verb = spec.install ? '已安装' : '已更新';
        return { module: entry, text: `${verb} ${id}：${stateOf(entry)}` };
      },
    };
  }

  const listTool: DshToolDefinition = {
    name: MODULES_LIST_TOOL,
    description: `查看模块市场与已安装模块：每个模块是否安装、是否可用、需要哪些${pluginTermOf(ctx)}。`,
    parameters: noParams,
    output: OUTPUT,
    async execute() {
      const { modules, shared } = await market.list();
      const versions = new Map((await readModuleVersions(ctx)).map((one) => [one.unit, one]));
      const listed: ListedModule[] = modules.map((entry) => {
        const version = versions.get(entry.unit);
        if (version === undefined) return entry;
        return {
          ...entry,
          ...(version.installed === undefined ? {} : { installed: version.installed }),
          ...(version.latest === undefined ? {} : { latest: version.latest }),
          ...(version.refused === undefined ? {} : { refused: version.refused }),
          ...(version.installedBlocked === undefined ? {} : { installedBlocked: version.installedBlocked }),
        };
      });
      return { modules: listed, shared, text: render(listed, shared) };
    },
  };

  const installTool = moduleSupplyTool({
    name: MODULES_INSTALL_TOOL,
    description: `按模块标识安装模块声明的${pluginTermOf(ctx)}与库，不替换模块包本身。`,
    install: true,
  });

  const updateTool = moduleSupplyTool({
    name: MODULES_UPDATE_TOOL,
    description: `按模块标识更新模块声明的${pluginTermOf(ctx)}与库，不替换模块包本身。`,
    install: false,
  });

  function idTool(spec: {
    readonly name: string;
    readonly description: string;
    readonly idDescription: string;
    readonly run: (id: string) => Promise<{ readonly text: string } & Record<string, unknown>>;
  }): DshToolDefinition {
    return {
      name: spec.name,
      description: spec.description,
      parameters: idParameters(spec.idDescription),
      output: OUTPUT,
      async execute(raw: unknown) {
        return spec.run(textArg(raw, 'id'));
      },
    };
  }

  const uninstallTool = idTool({
    name: MODULES_UNINSTALL_TOOL,
    description: '卸载模块：连同模块包一起卸载（只动工作台安装的那一份）；要更换实现先卸载再安装。',
    idDescription: '模块标识（如 issues）。',
    async run(id) {
      const outcome = await market.uninstall(id, {
        intent: marketWriteIntentOf({ action: 'uninstall', unit: id }),
      });
      const change = outcome.change;
      if (change !== undefined && change.application !== 'applied') {
        const code = change.errorCode ?? change.application;
        return {
          module: outcome.entry,
          text:
            `卸载失败：${id} 仍在这份工作台配置中（${code}）；当前版本的 dsh 不能卸载正在加载的模块。` +
            `下一步：让用户在终端执行 dsh plugin --profile <名字> remove <包名>（${id} 对应的包名见模块市场「已安装」），完成后重启一次工作台；` +
            '不要再次调用本工具重试。',
        };
      }
      const kept =
        outcome.keptFor.length === 0
          ? ''
          : `（还有模块在面板上要用其中一份安装，所以那份留着：${outcome.keptFor.join('、')}）`;
      return { module: outcome.entry, text: `已卸载 ${id}：${stateOf(outcome.entry)}${kept}` };
    },
  });
  const installBundleTool: DshToolDefinition = {
    name: MODULES_INSTALL_BUNDLE_TOOL,
    description: '按 spec 把模块包安装到这份工作台配置，同时安装它需要的插件。',
    parameters: {
      type: 'object',
      properties: {
        spec: { type: 'string', description: '包名（可带 @版本）/ git 地址 / tarball / 本地路径。' },
        registry: { type: 'string', description: '安装使用的源；不填则用工作台配置中的源。' },
      },
      required: ['spec'],
      additionalProperties: false,
    },
    output: OUTPUT,
    async execute(raw: unknown) {
      const spec = textArg(raw, 'spec');
      const registry = textArg(raw, 'registry');
      const outcome = await market.installBundle(spec, {
        ...(registry === '' ? {} : { registry }),
        intent: marketWriteIntentOf({ action: 'install-bundle', spec }),
      });
      return {
        change: outcome.change,
        module: outcome.module,
        supply: outcome.supply,
        text: describeInstall(spec, outcome.module, outcome.supply, outcome.change, pluginTermOf(ctx)),
      };
    },
  };

  const updateDependencyTool = idTool({
    name: MODULES_UPDATE_DEPENDENCY_TOOL,
    description: '更新共用依赖（工作台自用的那份）；只支持更新，按依赖 id 指定。',
    idDescription: '共用依赖 id（extension:demo / lib:demo）。',
    async run(id) {
      const shared = await market.updateDependency(id, {
        intent: marketWriteIntentOf({ action: 'update-dependency', id }),
      });
      const dep = shared.find((item) => item.id === id);
      return {
        shared,
        text: `已更新共用依赖 ${id}${dep === undefined ? '' : `：${stateOfDependency(dep)}`}`,
      };
    },
  });

  function pluginTool(spec: { readonly name: string; readonly description: string; readonly update: boolean }): DshToolDefinition {
    return {
      name: spec.name,
      description: spec.description,
      parameters: {
        type: 'object',
        properties: {
          plugin: { type: 'string', description: '包名或插件名（如 inventory）。' },
        },
        required: ['plugin'],
        additionalProperties: false,
      },
      output: OUTPUT,
      async execute(raw: unknown) {
        const plugin = textArg(raw, 'plugin');
        if (spec.update) {
          const updated = await market.updatePlugin(plugin, {
            intent: marketWriteIntentOf({ action: 'update-plugin', name: plugin }),
          });
          const users = usersOf((await market.list()).shared, [updated.name, plugin]);
          return { text: `已更新${pluginTermOf(ctx)} ${plugin}${users === '' ? '。' : `；${users}。`}` };
        }
        const outcome = await market.uninstallPlugin(plugin, {
          intent: marketWriteIntentOf({ action: 'uninstall-plugin', name: plugin }),
        });
        const users = usersOf((await market.list()).shared, [outcome.name, plugin]);
        return {
          removed: outcome.removed,
          ...(outcome.name === undefined ? {} : { name: outcome.name }),
          ...(outcome.kept === undefined ? {} : { kept: outcome.kept }),
          text: `${describePluginUninstall(plugin, outcome, pluginTermOf(ctx))}${users === '' ? '' : `${users}。`}`,
        };
      },
    };
  }

  const updatePluginTool = pluginTool({
    name: MODULES_UPDATE_PLUGIN_TOOL,
    description: `更新用户安装的${pluginTermOf(ctx)}（按包名或插件名）；插件无法运行时先试它。`,
    update: true,
  });

  const uninstallPluginTool = pluginTool({
    name: MODULES_UNINSTALL_PLUGIN_TOOL,
    description: `卸载用户安装的${pluginTermOf(ctx)}：没有使用者时一并删除文件；仍有模块使用则只从已安装列表移除。`,
    update: false,
  });

  const updateWorkbenchTool: DshToolDefinition = {
    name: MODULES_UPDATE_WORKBENCH_TOOL,
    description: '把工作台更新到来源上的新版本；需要重启时结果会说明，重启由用户执行。',
    parameters: noParams,
    output: OUTPUT,
    async execute() {
      const outcome = await market.updateWorkbench('', {
        intent: marketWriteIntentOf({ action: 'update-workbench' }),
      });
      return { change: outcome.change, text: describeWorkbenchUpdate(outcome.change) };
    },
  };

  return [
    tools.register(listTool),
    tools.register(installTool),
    tools.register(updateTool),
    tools.register(uninstallTool),
    tools.register(installBundleTool),
    tools.register(updateDependencyTool),
    tools.register(updatePluginTool),
    tools.register(uninstallPluginTool),
    tools.register(updateWorkbenchTool),
    tools.register(marketSourcesTool(sources === undefined ? undefined : () => sources.read())),
    tools.register(marketCategoriesTool(categories)),
    ...marketSourceToolsOf(sources, OUTPUT).map((tool) => tools.register(tool)),
  ];
}
