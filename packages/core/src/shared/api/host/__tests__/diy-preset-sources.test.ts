import { stringify } from 'yaml';
import { describe, expect, it, vi } from 'vitest';
import type {
  DshAgentPresetDocument,
  DshAgentPresetRegistry,
  DshAgentPresetRow,
  DshHostContext,
} from '@dsh-workbench/shared/host-internal/base';
import { diyPresetSourcesSnapshotOf } from '../diy-preset/diy-preset-sources';

const PLUGINS = [
  { id: 'skill-filesystem', name: '@deepseek-ai/dsh-skill-filesystem' },
  { id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill' },
];

function documentOf(agentPreset: string, plugins: unknown[], name?: string): DshAgentPresetDocument {
  return { agentPreset, content: stringify(plugins), ...(name === undefined ? {} : { name }) };
}

function registryOf(
  rows: readonly DshAgentPresetRow[],
  documents: Record<string, DshAgentPresetDocument>,
  offered?: readonly string[],
): DshAgentPresetRegistry {
  return {
    list: async () => [...rows],
    readDocument: async (id: string) => {
      const document = documents[id];
      if (document === undefined) throw new Error(`Unknown agent preset: ${id}`);
      return document;
    },
    register: async () => async () => undefined,
    ...(offered === undefined
      ? {}
      : {
          remoteExportList: async () => ({
            presets: rows.filter((row) => offered.includes(row.id)).map((row) => ({
              ...row,
              isDefault: row.id === 'ptc',
            })),
          }),
        }),
  };
}

function ctxOf(registry: unknown): { ctx: DshHostContext; warn: ReturnType<typeof vi.fn> } {
  const warn = vi.fn();
  const ctx = {
    get: (name: string) => (name === 'agentPresets' ? registry : undefined),
    logger: { warn },
  } as unknown as DshHostContext;
  return { ctx, warn };
}

describe('diyPresetSourcesSnapshotOf（DIY 设置页的来源列表）', () => {
  it('★ 列出名册上真注册过的模式，显示名与 order 跟着名册走', async () => {
    const { ctx } = ctxOf(
      registryOf(
        [
          { id: 'standard', order: 1 },
          { id: 'mine', name: '我的模式', description: '说明', order: 3 },
        ],
        {
          standard: documentOf('standard', PLUGINS),
          mine: documentOf('mine', PLUGINS),
        },
      ),
    );
    const snapshot = await diyPresetSourcesSnapshotOf(ctx);
    expect(snapshot.ready).toBe(true);
    expect(snapshot.sources).toEqual([
      { id: 'standard', name: null, description: null, usable: true },
      { id: 'mine', name: '我的模式', description: '说明', usable: true },
    ]);
  });

  it('★ 官方当前没启用的来源不可选（例如传统模式开关关掉后仍列出来但标不可用）', async () => {
    const { ctx } = ctxOf(
      registryOf(
        [
          { id: 'ptc', order: 1 },
          { id: 'standard', order: 2 },
          { id: 'mine', name: '我的模式', order: 3 },
        ],
        {
          ptc: documentOf('ptc', PLUGINS),
          standard: documentOf('standard', PLUGINS),
          mine: documentOf('mine', PLUGINS),
        },
        ['ptc', 'mine'],
      ),
    );
    const snapshot = await diyPresetSourcesSnapshotOf(ctx);
    expect(snapshot.sources.map((source) => [source.id, source.usable])).toEqual([
      ['ptc', true],
      ['standard', false],
      ['mine', true],
    ]);
  });

  it('读不到可派名册时退回按声明与坏标记判定，不整页标红', async () => {
    const { ctx, warn } = ctxOf({
      ...registryOf([{ id: 'standard', order: 1 }], { standard: documentOf('standard', PLUGINS) }),
      remoteExportList: async () => {
        throw new Error('roster down');
      },
    });
    const snapshot = await diyPresetSourcesSnapshotOf(ctx);
    expect(snapshot.sources).toEqual([{ id: 'standard', name: null, description: null, usable: true }]);
    expect(String(warn.mock.calls[0]?.[0] ?? '')).toContain('roster down');
  });

  it('★ 名册上标了加载失败的来源不可选（拷过来也是坏的）', async () => {
    const { ctx } = ctxOf(
      registryOf(
        [{ id: 'standard', order: 1 }, { id: 'mine', order: 3, broken: '缺依赖' }],
        {
          standard: documentOf('standard', PLUGINS),
          mine: documentOf('mine', PLUGINS),
        },
      ),
    );
    const snapshot = await diyPresetSourcesSnapshotOf(ctx);
    expect(snapshot.sources.map((source) => [source.id, source.usable])).toEqual([
      ['standard', true],
      ['mine', false],
    ]);
  });

  it('缺锚点的声明也列出来但不可选；声明读不出来的只 warn，不挡住别人', async () => {
    const { ctx, warn } = ctxOf(
      registryOf([{ id: 'bare', order: 1 }, { id: 'gone', order: 2 }], {
        bare: documentOf('bare', [{ id: 'persona', name: 'x' }]),
      }),
    );
    const snapshot = await diyPresetSourcesSnapshotOf(ctx);
    expect(snapshot.sources).toEqual([
      { id: 'bare', name: null, description: null, usable: false },
      { id: 'gone', name: null, description: null, usable: false },
    ]);
    expect(String(warn.mock.calls[0]?.[0] ?? '')).toContain('gone');
  });

  it('名册还没起来 / 老版本没有 readDocument → ready:false（界面继续显示读取中）', async () => {
    expect(await diyPresetSourcesSnapshotOf(ctxOf(undefined).ctx)).toEqual({ ready: false, sources: [] });
    expect(
      await diyPresetSourcesSnapshotOf(ctxOf({ list: async () => [], register: async () => async () => undefined }).ctx),
    ).toEqual({ ready: false, sources: [] });
  });

  it('名册读不出来 → ready:false，不冒泡', async () => {
    const { ctx, warn } = ctxOf({
      list: async () => {
        throw new Error('registry down');
      },
      readDocument: async () => {
        throw new Error('unused');
      },
      register: async () => async () => undefined,
    });
    expect(await diyPresetSourcesSnapshotOf(ctx)).toEqual({ ready: false, sources: [] });
    expect(String(warn.mock.calls[0]?.[0] ?? '')).toContain('registry down');
  });
});
