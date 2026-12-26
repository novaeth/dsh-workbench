import type { DshToolDefinition, DshToolRunContext } from '@dsh-workbench/shared/host';
import type { MarketSourcesPayload } from '@dsh-workbench/shared/contract/protocol/market-index';
import { MARKET_SOURCES_TOOL } from '../../unit';
import { textOutput } from '../tools/tool-output';
import type { PanelsToolDescriptor } from '../tools/tool-descriptor';
import { panelsToolDefinitionOf } from '../tools/tool-registry-guard';

const MARKET_SOURCES_OUTPUT = textOutput({
  sources: { type: 'array', items: { type: 'object', additionalProperties: true } },
});

export interface MarketSourcesToolRuntime {
  readonly readSources?: (() => MarketSourcesPayload) | undefined;
}

export const marketSourcesToolDescriptors: readonly PanelsToolDescriptor<MarketSourcesToolRuntime>[] = [
  {
    name: MARKET_SOURCES_TOOL,
    writes: false,
    description: '查看本机的模块来源：id、地址、是否可发布，以及当前选中的来源。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: MARKET_SOURCES_OUTPUT,
    async execute(_raw: unknown, _exec: DshToolRunContext, runtime: MarketSourcesToolRuntime) {
      if (runtime.readSources === undefined) throw new Error('本机没有模块来源服务，无法读取');
      const payload = runtime.readSources();
      const rows = payload.sources.map((source) => ({
        id: source.id,
        label: source.label,
        kind: source.kind,
        url: source.url,
        policy: source.policy ?? 'catalog-only',
        ref: source.ref ?? null,
        path: source.path ?? null,
        selected: source.id === payload.selected,
      }));
      if (rows.length === 0) {
        return {
          sources: rows,
          selected: payload.selected,
          text: '本机还没有模块来源；在「模块市场 → 发现 → 模块来源」中添加一个。',
        };
      }
      const current = rows.find((one) => one.selected);
      const head =
        current === undefined ? '当前没有选中模块来源' : `当前：${current.label}（${current.url}）`;
      const lines = rows.map((one) => {
        const state = one.policy === 'artifacts-in-repo' ? '可发布' : '仅读取模块列表';
        return `${one.selected ? '●' : '○'} ${one.id} · ${one.label} · ${one.kind} · ${state} · ${one.url}`;
      });
      return {
        sources: rows,
        selected: payload.selected,
        text: [head, ...lines].join('\n'),
      };
    },
  },
];

export const marketSourcesTool = (
  read: (() => MarketSourcesPayload) | undefined,
): DshToolDefinition => panelsToolDefinitionOf(marketSourcesToolDescriptors[0] as PanelsToolDescriptor<MarketSourcesToolRuntime>, { readSources: read });
