import type { DshToolDefinition } from '@dsh-workbench/shared/host';
import type {
  MarketSourceConfig,
  MarketSourcesPayload,
} from '@dsh-workbench/shared/contract/protocol/market-index';
import { marketSourceOf } from '@dsh-workbench/shared/host';
import type { MarketSourceInitializer } from '@/shared/api/host/market/market-source-init';
import { MARKET_DISABLE_TOOL, MARKET_ENABLE_TOOL } from '../../unit';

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

function marketSourceTool(input: {
  readonly sources: MarketSourceGateway | undefined;
  readonly output: DshToolDefinition['output'];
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
}): DshToolDefinition {
  return {
    name: input.name,
    description: input.description,
    parameters: marketSourceParams,
    output: input.output,
    async execute(raw: unknown) {
      const { gateway, source } = marketSourceFromTool(input.sources, raw, input.missing);
      if (source.kind !== 'git') {
        throw new Error(`模块来源 ${source.id} 是 http 地址，只能读取${input.kindSuffix}`);
      }
      if (source.policy === input.settledPolicy) {
        return { source, changed: false, text: input.alreadyText(source) };
      }
      return input.run(gateway, source);
    },
  };
}

export function marketSourceToolsOf(
  sources: MarketSourceGateway | undefined,
  output: DshToolDefinition['output'],
): DshToolDefinition[] {
  const enableTool = marketSourceTool({
    sources,
    output,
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
  });
  const readOnlyTool = marketSourceTool({
    sources,
    output,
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
  });
  return [enableTool, readOnlyTool];
}
