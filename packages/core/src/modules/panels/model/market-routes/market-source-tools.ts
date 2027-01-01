import type { DshToolDefinition, DshToolRunContext } from '@dsh-workbench/shared/host-internal/dsh';
import type { ApprovalCall } from '@dsh-workbench/shared/host-internal/unit';
import type {
  MarketSourceConfig,
  MarketSourcesPayload,
} from '@dsh-workbench/shared/contract/protocol/market-index';
import { sourceCapabilitiesOf } from '@dsh-workbench/shared/host-internal/supply';
import { marketSourceOf } from '@dsh-workbench/shared/host-internal/supply';
import type { MarketSourceInitializer } from '@/shared/api/host/market/market-source-init';
import { MARKET_DISABLE_TOOL, MARKET_ENABLE_TOOL } from '../../unit';
import { MODULE_MARKET_OUTPUT } from '../tools/tool-output';
import { passParse } from '../tools/tool-params';
import {
  argsOf,
  askOf,
  headlineOf,
  missingSourceVerdict,
  pair,
  presentTextOf,
} from '../approval/approval';
import type { PanelsToolApprovalDeps, PanelsToolDescriptor } from '../tools/tool-descriptor';
import { panelsToolDefinitionsOf } from '../tools/tool-registry-guard';

export interface MarketSourceGateway {
  readonly read: () => MarketSourcesPayload;
  readonly init: MarketSourceInitializer;
  readonly readOnly: (id: string) => Promise<MarketSourceConfig>;
}

export function textArg(raw: unknown, key: string): string {
  if (typeof raw !== 'object' || raw === null) return '';
  const value = (raw as Record<string, unknown>)[key];
  return typeof value === 'string' ? value.trim() : '';
}

const marketSourceParams = {
  type: 'object',
  properties: { id: { type: 'string', description: '模块来源 id；不填则使用当前选中的来源。' } },
  additionalProperties: false,
};

function requiredMarketSourceOf(sources: MarketSourceGateway, raw: unknown): MarketSourceConfig {
  const payload = sources.read();
  const asked = textArg(raw, 'id');
  const source = marketSourceOf(payload, asked);
  if (source === undefined) {
    const known = payload.sources.map((one) => one.id).join('、') || '（空）';
    throw new Error(
      `没有这个模块来源${asked === '' ? '' : `：${asked}`}。现有的：${known}；先在「模块市场 → 发现 → 模块来源」中添加一个。`,
    );
  }
  return source;
}

function marketSourceFromTool(
  sources: MarketSourceGateway | undefined,
  raw: unknown,
  missing: string,
): { readonly gateway: MarketSourceGateway; readonly source: MarketSourceConfig } {
  if (sources === undefined) throw new Error(missing);
  return { gateway: sources, source: requiredMarketSourceOf(sources, raw) };
}

export interface MarketSourceToolRuntime {
  readonly sources?: MarketSourceGateway | undefined;
}

interface MarketSourceToolSpec {
  readonly name: string;
  readonly description: string;
  readonly missing: string;
  readonly kindSuffix: string;
  readonly settledPolicy: MarketSourceConfig['policy'];
  readonly alreadyText: (source: MarketSourceConfig) => string;
  readonly run: (
    gateway: MarketSourceGateway,
    source: MarketSourceConfig,
  ) => Promise<Record<string, unknown>>;
}

function marketSourceDescriptor(spec: MarketSourceToolSpec): PanelsToolDescriptor<MarketSourceToolRuntime> {
  return {
    name: spec.name,
    writes: true,
    description: spec.description,
    parameters: marketSourceParams,
    output: MODULE_MARKET_OUTPUT,
    parse: passParse,
    approval(call: ApprovalCall, deps: PanelsToolApprovalDeps) {
      const raw = argsOf(call);
      const id = presentTextOf(raw, 'id');
      const source = deps.marketSource?.(id);
      if (deps.marketSource !== undefined && source === undefined) return missingSourceVerdict(id);
      if (spec.name === MARKET_ENABLE_TOOL) {
        if (source !== undefined && sourceCapabilitiesOf(source).approval === 'writable') return { kind: 'allow' };
        if (source !== undefined && sourceCapabilitiesOf(source).writable === false) {
          return { kind: 'deny', reason: 'HTTP 模块来源只能读取，不能作为发布目的地；换成可发布的模块来源（git 或产出随仓库发布）再重试。' };
        }
        const where =
          source === undefined
            ? {
                zh: id === undefined ? '工作台当前选中的模块来源' : `工作台的模块来源「${id}」`,
                en: id === undefined ? 'the selected workbench index source' : `the workbench index source "${id}"`,
              }
            : {
                zh: `工作台的模块来源「${source.label}」`,
                en: `the workbench index source "${source.label}"`,
              };
        return askOf(
          `${MARKET_ENABLE_TOOL}${source === undefined ? '' : ` ${source.url}`} marks a market index source as a publish destination on this machine`,
          pair(`把${where.zh}设为可发布，允许吗？`, `Make ${where.en} a publish destination. Allow?`),
          pair(
            `会把${where.zh}设为可发布；只修改本机配置，不触碰仓库，允许吗？`,
            `It makes ${where.en} a publish destination on this machine, without touching the repository. Allow?`,
          ),
          headlineOf('模块来源可发布', 'Make source publishable'),
        );
      }
      if (source === undefined) {
        return askOf(
          `${MARKET_DISABLE_TOOL} stops using a market index source as a publish destination on this machine`,
          pair('把工作台当前选中的模块来源改回只读，允许吗？', 'Make the selected workbench index source read-only again. Allow?'),
          pair(
            '会把工作台当前选中的模块来源改回只读；只修改本机配置，不触碰仓库，允许吗？',
            'It makes the selected workbench index source read-only again on this machine, without touching the repository. Allow?',
          ),
          headlineOf('模块来源只读', 'Make source read-only'),
        );
      }
      if (!sourceCapabilitiesOf(source).publishable) return { kind: 'allow' };
      return askOf(
        `${MARKET_DISABLE_TOOL} ${source.url} stops using a market index source as a publish destination on this machine`,
        pair(`把工作台的模块来源「${source.label}」改回只读，允许吗？`, `Make the workbench index source "${source.label}" read-only again. Allow?`),
        pair(
          `会把工作台的模块来源「${source.label}」改回只读；只修改本机配置，不触碰仓库，允许吗？`,
          `It makes the workbench index source "${source.label}" read-only again on this machine, without touching the repository. Allow?`,
        ),
        headlineOf('改回只读', 'Make read-only'),
      );
    },
    async execute(raw: unknown, _exec: DshToolRunContext, runtime: MarketSourceToolRuntime) {
      const { gateway, source } = marketSourceFromTool(runtime.sources, raw, spec.missing);
      if (sourceCapabilitiesOf(source).writable === false) {
        throw new Error(`模块来源 ${source.id} 是 http 地址，只能读取${spec.kindSuffix}`);
      }
      if (source.policy === spec.settledPolicy) {
        return { source, changed: false, text: spec.alreadyText(source) };
      }
      return spec.run(gateway, source);
    },
  };
}

export const marketSourceToolDescriptors: readonly PanelsToolDescriptor<MarketSourceToolRuntime>[] = [
  marketSourceDescriptor({
    name: MARKET_ENABLE_TOOL,
    description: '把模块来源设为可发布（只改本机配置，不修改仓库）；需要用户批准。',
    missing: '本机没有模块来源服务，无法设为可发布',
    kindSuffix: '，不能作为发布目的地',
    settledPolicy: 'artifacts-in-repo',
    alreadyText: (source) => `已经是可发布：${source.label}（${source.url}）`,
    async run(gateway, source) {
      const result = await gateway.init({ id: source.id, stampOnly: true });
      return {
        source: result.source,
        branch: result.branch,
        commit: result.commit,
        changed: true,
        text: `已把「${source.label}」设为可发布（${source.url}，分支 ${result.branch}）；仓库本身未改动。此后发布可写入它的 ${source.path ?? 'market'}/。`,
      };
    },
  }),
  marketSourceDescriptor({
    name: MARKET_DISABLE_TOOL,
    description: '把模块来源改回只读（不再作为发布目的地；只改本机配置）。',
    missing: '本机没有模块来源服务，无法修改',
    kindSuffix: '',
    settledPolicy: 'catalog-only',
    alreadyText: (source) => `已经是只读：${source.label}（${source.url}）`,
    async run(gateway, source) {
      const next = await gateway.readOnly(source.id);
      return {
        source: next,
        changed: true,
        text: `已把「${source.label}」设为只读（${source.url}）；发布不会再写入它。`,
      };
    },
  }),
];

export function marketSourceToolsOf(
  sources: MarketSourceGateway | undefined,
  output: DshToolDefinition['output'],
): DshToolDefinition[] {
  return panelsToolDefinitionsOf(marketSourceToolDescriptors, { sources }).map((tool) => ({ ...tool, output }));
}
