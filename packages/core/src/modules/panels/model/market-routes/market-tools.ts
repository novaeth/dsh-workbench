import { panelsToolDefinitionsOf, toolRegistryOf } from '../tools/tool-registry-guard';
import type { DshHostContext, DshToolRunContext } from '@dsh-workbench/shared/host';
import type { DiscoverPayload } from '@dsh-workbench/shared/contract/protocol/market-index';
import { marketWriteIntentFor, type MarketWriter } from '../market-write/intent';
import { pluginTermOf } from '@/shared/api/host/prompt/plugin-term';
import { marketCategoriesToolDescriptors } from './market-categories-tool';
import { marketSourcesToolDescriptors } from './market-sources-tool';
import {
  marketSourceToolDescriptors,
  textArg,
  type MarketSourceGateway,
} from './market-source-tools';
import { MODULE_MARKET_OUTPUT } from '../tools/tool-output';
import { passParse, requiredTextParse } from '../tools/tool-params';
import {
  argsOf,
  askOf,
  headlineOf,
  pair,
  presentTextOf,
  shortHeadline,
  specOf,
  updateAsk,
  workbenchDependency,
  workbenchModule,
  workbenchPlugin,
} from '../approval/approval';
import type { PanelsToolDescriptor } from '../tools/tool-descriptor';
import type { PrereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';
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

import {
  bundleParse,
  describeInstall,
  describePluginUninstall,
  describeWorkbenchUpdate,
  idParameters,
  type ListedModule,
  modulePrecheck,
  moduleSupplyApproval,
  type MarketToolRuntime,
  noParams,
  pluginPrecheck,
  readModuleVersions,
  render,
  stateOf,
  stateOfDependency,
  usersOf,
} from './market-tool-support';

export type { MarketSourceGateway } from './market-source-tools';
export type { MarketToolRuntime } from './market-tool-support';

export const marketToolDescriptors: readonly PanelsToolDescriptor<MarketToolRuntime>[] = [
  {
    name: MODULES_LIST_TOOL,
    writes: false,
    description: (runtime) =>
      `查看模块市场与已安装模块：每个模块是否安装、是否可用、需要哪些${pluginTermOf(runtime.ctx)}。`,
    parameters: noParams,
    output: MODULE_MARKET_OUTPUT,
    async execute(_raw: unknown, _exec: DshToolRunContext, runtime: MarketToolRuntime) {
      const { modules, shared } = await runtime.market.list();
      const read = await readModuleVersions(runtime.ctx, runtime.readPrereleaseChannels);
      const versions = new Map((read.ok ? read.modules : []).map((one) => [one.unit, one]));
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
      const base = render(listed, shared);
      return read.ok
        ? { modules: listed, shared, text: base }
        : {
            modules: listed,
            shared,
            versionsProblem: read.message,
            text: `${base}\n\n已安装模块版本信息读取失败：${read.message}`,
          };
    },
  },
  {
    name: MODULES_INSTALL_TOOL,
    writes: true,
    description: (runtime) =>
      `按模块标识安装模块声明的${pluginTermOf(runtime.ctx)}与库，不替换模块包本身。`,
    parameters: idParameters('模块标识（如 issues）。'),
    output: MODULE_MARKET_OUTPUT,
    parse: requiredTextParse(MODULES_INSTALL_TOOL, 'id', '模块标识，如 issues'),
    precheck: modulePrecheck,
    approval: moduleSupplyApproval(true),
    async execute(raw: unknown, _exec: DshToolRunContext, runtime: MarketToolRuntime) {
      const id = textArg(raw, 'id');
      const entry = await runtime.market.install(id, { intent: marketWriteIntentFor('install', id) });
      return { module: entry, text: `已安装 ${id}：${stateOf(entry)}` };
    },
  },
  {
    name: MODULES_UPDATE_TOOL,
    writes: true,
    description: (runtime) =>
      `按模块标识更新模块声明的${pluginTermOf(runtime.ctx)}与库，不替换模块包本身。`,
    parameters: idParameters('模块标识（如 issues）。'),
    output: MODULE_MARKET_OUTPUT,
    parse: requiredTextParse(MODULES_UPDATE_TOOL, 'id', '模块标识，如 issues'),
    precheck: modulePrecheck,
    approval: moduleSupplyApproval(false),
    async execute(raw: unknown, _exec: DshToolRunContext, runtime: MarketToolRuntime) {
      const id = textArg(raw, 'id');
      const entry = await runtime.market.update(id, { intent: marketWriteIntentFor('update', id) });
      return { module: entry, text: `已更新 ${id}：${stateOf(entry)}` };
    },
  },
  {
    name: MODULES_UNINSTALL_TOOL,
    writes: true,
    description: '卸载模块：连同模块包一起卸载（只动工作台安装的那一份）；要更换实现先卸载再安装。',
    parameters: idParameters('模块标识（如 issues）。'),
    output: MODULE_MARKET_OUTPUT,
    parse: requiredTextParse(MODULES_UNINSTALL_TOOL, 'id', '模块标识，如 issues'),
    precheck: modulePrecheck,
    approval(call) {
      const raw = argsOf(call);
      const id = presentTextOf(raw, 'id') ?? presentTextOf(raw, 'unit');
      const target = workbenchModule(id);
      return askOf(
        `${MODULES_UNINSTALL_TOOL} ${id ?? ''} removes a workbench module from this machine`,
        pair(`会把${target.zh}连同它的包一起卸载，允许吗？`, `it uninstalls ${target.en}, package included. Allow?`),
        pair(`agent 想卸载${target.zh}，允许吗？`, `The agent wants to uninstall ${target.en}. Allow?`),
        shortHeadline('卸载模块', 'Uninstall module', id),
      );
    },
    async execute(raw: unknown, _exec: DshToolRunContext, runtime: MarketToolRuntime) {
      const id = textArg(raw, 'id');
      const outcome = await runtime.market.uninstall(id, { intent: marketWriteIntentFor('uninstall', id) });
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
  },
  {
    name: MODULES_INSTALL_BUNDLE_TOOL,
    writes: true,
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
    output: MODULE_MARKET_OUTPUT,
    parse: bundleParse,
    approval(call) {
      const raw = argsOf(call);
      const spec = specOf(raw);
      return askOf(
        `${MODULES_INSTALL_BUNDLE_TOOL} ${spec} installs a module package into this profile`,
        pair(`会把 [${spec}] 安装为工作台的模块包，允许吗？`, `it installs [${spec}] as a workbench module package. Allow?`),
        pair(`agent 想安装工作台的模块包 [${spec}]，允许吗？`, `The agent wants to install the workbench module package [${spec}]. Allow?`),
        headlineOf('安装模块包', 'Install module package'),
      );
    },
    async execute(raw: unknown, _exec: DshToolRunContext, runtime: MarketToolRuntime) {
      const spec = textArg(raw, 'spec');
      const registry = textArg(raw, 'registry');
      const outcome = await runtime.market.installBundle(spec, {
        ...(registry === '' ? {} : { registry }),
        intent: marketWriteIntentFor('install-bundle', spec),
      });
      return {
        change: outcome.change,
        module: outcome.module,
        supply: outcome.supply,
        text: describeInstall(spec, outcome.module, outcome.supply, outcome.change, pluginTermOf(runtime.ctx)),
      };
    },
  },
  {
    name: MODULES_UPDATE_DEPENDENCY_TOOL,
    writes: true,
    description: '更新共用依赖（工作台自用的那份）；只支持更新，按依赖 id 指定。',
    parameters: idParameters('共用依赖 id（extension:demo / lib:demo）。'),
    output: MODULE_MARKET_OUTPUT,
    parse: requiredTextParse(MODULES_UPDATE_DEPENDENCY_TOOL, 'id', '共用依赖 id，如 extension:demo / lib:demo'),
    approval(call) {
      const raw = argsOf(call);
      const id = presentTextOf(raw, 'id') ?? presentTextOf(raw, 'unit');
      return updateAsk(
        MODULES_UPDATE_DEPENDENCY_TOOL,
        id,
        'a shared dependency',
        workbenchDependency(id),
        shortHeadline('更新共用依赖', 'Update shared dependency', id),
      );
    },
    async execute(raw: unknown, _exec: DshToolRunContext, runtime: MarketToolRuntime) {
      const id = textArg(raw, 'id');
      const shared = await runtime.market.updateDependency(id, {
        intent: marketWriteIntentFor('update-dependency', id),
      });
      const dep = shared.find((item) => item.id === id);
      return {
        shared,
        text: `已更新共用依赖 ${id}${dep === undefined ? '' : `：${stateOfDependency(dep)}`}`,
      };
    },
  },
  {
    name: MODULES_UPDATE_PLUGIN_TOOL,
    writes: true,
    description: (runtime) =>
      `更新用户安装的${pluginTermOf(runtime.ctx)}（按包名或插件名）；插件无法运行时先试它。`,
    parameters: {
      type: 'object',
      properties: {
        plugin: { type: 'string', description: '包名或插件名（如 inventory）。' },
      },
      required: ['plugin'],
      additionalProperties: false,
    },
    output: MODULE_MARKET_OUTPUT,
    parse: requiredTextParse(
      MODULES_UPDATE_PLUGIN_TOOL,
      'plugin',
      '插件包名，如 inventory；名字见模块市场「已安装插件」',
    ),
    precheck: pluginPrecheck(true),
    approval(call) {
      const plugin = presentTextOf(argsOf(call), 'plugin');
      return updateAsk(
        MODULES_UPDATE_PLUGIN_TOOL,
        plugin,
        'a plugin',
        workbenchPlugin(plugin),
        shortHeadline('更新插件', 'Update plugin', plugin),
      );
    },
    async execute(raw: unknown, _exec: DshToolRunContext, runtime: MarketToolRuntime) {
      const plugin = textArg(raw, 'plugin');
      const updated = await runtime.market.updatePlugin(plugin, {
        intent: marketWriteIntentFor('update-plugin', plugin),
      });
      const users = usersOf((await runtime.market.list()).shared, [updated.name, plugin]);
      return { text: `已更新${pluginTermOf(runtime.ctx)} ${plugin}${users === '' ? '。' : `；${users}。`}` };
    },
  },
  {
    name: MODULES_UNINSTALL_PLUGIN_TOOL,
    writes: true,
    description: (runtime) =>
      `卸载用户安装的${pluginTermOf(runtime.ctx)}：没有使用者时一并删除文件；仍有模块使用则只从已安装列表移除。`,
    parameters: {
      type: 'object',
      properties: {
        plugin: { type: 'string', description: '包名或插件名（如 inventory）。' },
      },
      required: ['plugin'],
      additionalProperties: false,
    },
    output: MODULE_MARKET_OUTPUT,
    parse: requiredTextParse(
      MODULES_UNINSTALL_PLUGIN_TOOL,
      'plugin',
      '插件包名，如 inventory；名字见模块市场「已安装插件」',
    ),
    precheck: pluginPrecheck(false),
    approval(call) {
      const plugin = presentTextOf(argsOf(call), 'plugin');
      const target = workbenchPlugin(plugin);
      return askOf(
        `${MODULES_UNINSTALL_PLUGIN_TOOL} ${plugin ?? ''} uninstalls a plugin on this machine`,
        pair(`会卸载${target.zh}，允许吗？`, `it uninstalls ${target.en}. Allow?`),
        pair(`agent 想卸载${target.zh}，允许吗？`, `The agent wants to uninstall ${target.en}. Allow?`),
        shortHeadline('卸载插件', 'Uninstall plugin', plugin),
      );
    },
    async execute(raw: unknown, _exec: DshToolRunContext, runtime: MarketToolRuntime) {
      const plugin = textArg(raw, 'plugin');
      const outcome = await runtime.market.uninstallPlugin(plugin, {
        intent: marketWriteIntentFor('uninstall-plugin', plugin),
      });
      const users = usersOf((await runtime.market.list()).shared, [outcome.name, plugin]);
      return {
        removed: outcome.removed,
        ...(outcome.name === undefined ? {} : { name: outcome.name }),
        ...(outcome.kept === undefined ? {} : { kept: outcome.kept }),
        text: `${describePluginUninstall(plugin, outcome, pluginTermOf(runtime.ctx))}${users === '' ? '' : `${users}。`}`,
      };
    },
  },
  {
    name: MODULES_UPDATE_WORKBENCH_TOOL,
    writes: true,
    description: '把工作台更新到来源上的新版本；需要重启时结果会说明，重启由用户执行。',
    parameters: noParams,
    output: MODULE_MARKET_OUTPUT,
    parse: passParse,
    approval() {
      return askOf(
        `${MODULES_UPDATE_WORKBENCH_TOOL} replaces the workbench itself with the new version from the registry`,
        pair('会把工作台本身更新到来源上的最新版本，允许吗？', 'it updates the workbench itself to the new version from the registry. Allow?'),
        pair('agent 想把工作台本身更新到来源上的最新版本，允许吗？', 'The agent wants to update the workbench itself from the registry. Allow?'),
        headlineOf('更新工作台', 'Update workbench'),
      );
    },
    async execute(_raw: unknown, _exec: DshToolRunContext, runtime: MarketToolRuntime) {
      const outcome = await runtime.market.updateWorkbench('', {
        intent: marketWriteIntentFor('update-workbench'),
      });
      return { change: outcome.change, text: describeWorkbenchUpdate(outcome.change) };
    },
  },
  ...(marketSourcesToolDescriptors as readonly PanelsToolDescriptor<MarketToolRuntime>[]),
  ...(marketCategoriesToolDescriptors as readonly PanelsToolDescriptor<MarketToolRuntime>[]),
  ...(marketSourceToolDescriptors as readonly PanelsToolDescriptor<MarketToolRuntime>[]),
];

export function registerMarketTools(
  ctx: DshHostContext,
  market: MarketWriter,
  readPrereleaseChannels: PrereleaseChannelsOf,
  sources?: MarketSourceGateway,
  categories?: () => Promise<DiscoverPayload>,
): Array<() => void> {
  const tools = toolRegistryOf(ctx, '跳过模块市场工具注册');
  if (tools === undefined) return [];
  const runtime: MarketToolRuntime = {
    ctx,
    market,
    ...(sources === undefined ? {} : { sources, readSources: () => sources.read() }),
    ...(categories === undefined ? {} : { categories, readCategories: categories }),
    readPrereleaseChannels,
  };
  return panelsToolDefinitionsOf(marketToolDescriptors, runtime).map((tool) => tools.register(tool));
}
