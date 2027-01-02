import { describe, expect, it, vi } from 'vitest';
import type { MarketSourceConfig } from '@dsh-workbench/shared/contract/protocol/market-index';
import { MARKET_DISABLE_TOOL, MARKET_ENABLE_TOOL } from '../../unit';
import { marketSourceToolDescriptors, textArg, type MarketSourceGateway } from '../market-routes/market-source-tools';
import { panelsToolDefinitionsOf } from '../tools/tool-registry-guard';

function marketSourceToolsOf(sources: MarketSourceGateway | undefined, output: Record<string, unknown>) {
  return panelsToolDefinitionsOf(marketSourceToolDescriptors, { sources }).map((tool) => ({ ...tool, output }));
}

const output = { schema: {}, render: () => [] };

const source: MarketSourceConfig = {
  id: 'team',
  label: '团队',
  kind: 'git',
  url: 'git@example.com:team/market.git',
  ref: 'main',
  path: 'market',
  policy: 'catalog-only',
};

function toolOf(tools: ReturnType<typeof marketSourceToolsOf>, name: string) {
  const tool = tools.find((one) => one.name === name);
  if (tool === undefined) throw new Error(`missing tool: ${name}`);
  return tool;
}

describe('模块来源启用 / 停用工具', () => {
  it('★ 只注册启用与停用两把来源工具', () => {
    const tools = marketSourceToolsOf(undefined, output);

    expect(tools.map((one) => one.name)).toEqual([MARKET_ENABLE_TOOL, MARKET_DISABLE_TOOL]);
  });

  it('★ 启用：调来源初始化，并把结果原样交回', async () => {
    const init = vi.fn(async () => ({
      source: { ...source, policy: 'artifacts-in-repo' as const },
      branch: 'main',
      commit: 'abc',
      created: [],
      changed: true,
    }));
    const gateway = { read: () => ({ sources: [source], selected: 'team' }), init, readOnly: vi.fn() };
    const tool = toolOf(marketSourceToolsOf(gateway, output), MARKET_ENABLE_TOOL);

    const payload = (await tool.execute({}, {} as never)) as Record<string, unknown>;

    expect(init).toHaveBeenCalledWith({ id: 'team', stampOnly: true });
    expect(payload['changed']).toBe(true);
    expect(String(payload['text'])).toContain('仓库本身未改动');
  });

  it('★ 已可发布 / 已只读时重复调用是幂等的，不调写入口', async () => {
    const init = vi.fn();
    const readOnly = vi.fn();
    const enabled = { ...source, policy: 'artifacts-in-repo' as const };
    const enabledGateway = { read: () => ({ sources: [enabled], selected: 'team' }), init, readOnly };
    const readonlyGateway = { read: () => ({ sources: [source], selected: 'team' }), init, readOnly };

    const enabledPayload = (await toolOf(marketSourceToolsOf(enabledGateway, output), MARKET_ENABLE_TOOL).execute({}, {} as never)) as Record<string, unknown>;
    const readonlyPayload = (await toolOf(marketSourceToolsOf(readonlyGateway, output), MARKET_DISABLE_TOOL).execute({}, {} as never)) as Record<string, unknown>;

    expect(enabledPayload['changed']).toBe(false);
    expect(String(enabledPayload['text'])).toContain('已经是可发布');
    expect(readonlyPayload['changed']).toBe(false);
    expect(String(readonlyPayload['text'])).toContain('已经是只读');
    expect(init).not.toHaveBeenCalled();
    expect(readOnly).not.toHaveBeenCalled();
  });

  it('★ 停用：调来源改为只读', async () => {
    const readOnly = vi.fn(async () => ({ ...source, policy: 'catalog-only' as const }));
    const gateway = {
      read: () => ({ sources: [{ ...source, policy: 'artifacts-in-repo' as const }], selected: 'team' }),
      init: vi.fn(),
      readOnly,
    };
    const tool = toolOf(marketSourceToolsOf(gateway, output), MARKET_DISABLE_TOOL);

    const payload = (await tool.execute({}, {} as never)) as Record<string, unknown>;

    expect(readOnly).toHaveBeenCalledWith('team');
    expect(payload['changed']).toBe(true);
  });

  it('★ http 来源只能读，不能启用也不能停用', async () => {
    const httpSource = { ...source, kind: 'http' as const, url: 'https://example.com/market' };
    const gateway = {
      read: () => ({ sources: [httpSource], selected: 'team' }),
      init: vi.fn(),
      readOnly: vi.fn(),
    };
    const tools = marketSourceToolsOf(gateway, output);

    await expect(toolOf(tools, MARKET_ENABLE_TOOL).execute({}, {} as never)).rejects.toThrow(/只能读取，不能作为发布目的地/);
    await expect(toolOf(tools, MARKET_DISABLE_TOOL).execute({}, {} as never)).rejects.toThrow(/只能读取/);
    expect(gateway.init).not.toHaveBeenCalled();
    expect(gateway.readOnly).not.toHaveBeenCalled();
  });

  it('★ 找不到来源时列出还能选哪些', async () => {
    const gateway = {
      read: () => ({ sources: [source], selected: 'missing' }),
      init: vi.fn(),
      readOnly: vi.fn(),
    };

    await expect(toolOf(marketSourceToolsOf(gateway, output), MARKET_ENABLE_TOOL).execute({ id: 'ghost' }, {} as never)).rejects.toThrow(/现有的：team/);
  });

  it('textArg 只取字符串并去首尾空白', () => {
    expect(textArg({ id: '  team  ' }, 'id')).toBe('team');
    expect(textArg({ id: 1 }, 'id')).toBe('');
    expect(textArg(null, 'id')).toBe('');
  });
});
