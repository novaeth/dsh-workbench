import { describe, expect, it } from 'vitest';
import type { BoardModule } from '@dsh-workbench/shared';
import { boardCountsOf, boardStateOf, type BoardInput, type BoardUnitView } from '../board/board-state';

function module(id: string): BoardModule {
  return { id, titleKey: `${id}.title`, order: 10, View: () => null };
}

function unit(id: string, extra: Partial<BoardUnitView> = {}): BoardUnitView {
  return { id, shown: true, ...extra };
}

function input(extra: Partial<BoardInput> = {}): BoardInput {
  return {
    configRead: true,
    configFailed: false,
    manifestsFailed: false,
    manifestsSettled: true,
    modules: [],
    counts: { units: 0, carded: 0 },
    ...extra,
  };
}

const A = module('issues');

describe('boardStateOf', () => {
  it('配置还没读到：读配置中，不摆空态', () => {
    expect(boardStateOf(input({ configRead: false })).kind).toBe('reading-config');
  });

  it('配置读失败：交给失败卡', () => {
    expect(boardStateOf(input({ configRead: false, configFailed: true })).kind).toBe('read-failed');
  });

  it('清单读失败：也交给失败卡（换那句标题）', () => {
    expect(boardStateOf(input({ manifestsFailed: true })).kind).toBe('read-failed');
  });

  it('★ 配置读到了、清单还没 settled：读清单中，不落空态', () => {
    expect(boardStateOf(input({ manifestsSettled: false })).kind).toBe('reading-manifests');
  });

  it('★ 读失败但上一轮的卡还在：照画（过期由那条提示说），别整页换成失败卡', () => {
    expect(boardStateOf(input({ configFailed: true, modules: [A], counts: { units: 1, carded: 1 } })).kind).toBe('cards');
  });

  it('有卡就画卡（不带任何缺卡说明）', () => {
    expect(boardStateOf(input({ modules: [A], counts: { units: 3, carded: 3 } }))).toEqual({
      kind: 'cards',
      modules: [{ key: 'issues', module: A }],
    });
  });

  it('★ 当前会话没有工作区目录：先落 no-project，不读模块也不落别的空态', () => {
    expect(
      boardStateOf(
        input({
          noProject: true,
          modules: [A],
          counts: { units: 1, carded: 1 },
          configRead: false,
          manifestsSettled: false,
        }),
      ),
    ).toEqual({ kind: 'empty', variant: 'no-project' });
  });

  it('★ 会话或工作区快照还没到时先读，不拿选中工作区顶上一屏', () => {
    expect(
      boardStateOf(
        input({
          pending: true,
          modules: [A],
          counts: { units: 1, carded: 1 },
          configRead: false,
        }),
      ),
    ).toEqual({ kind: 'reading-config' });
  });

  it('★ 一个模块都没装：空态 none-installed', () => {
    expect(boardStateOf(input())).toEqual({ kind: 'empty', variant: 'none-installed' });
  });

  it('★ 有带卡模块、但一张都没画出来：空态 off-board（不提坏没坏，原因归市场）', () => {
    expect(boardStateOf(input({ counts: { units: 7, carded: 5 } }))).toEqual({
      kind: 'empty',
      variant: 'off-board',
    });
  });

  it('★ 只有后台模块（单元在、一张带卡的都没有）：空态 background-only', () => {
    expect(boardStateOf(input({ counts: { units: 3, carded: 0 } }))).toEqual({
      kind: 'empty',
      variant: 'background-only',
    });
  });

  it('★ 同一份输入只落一档（五档互斥）', () => {
    const views = [
      boardStateOf(input({ configRead: false })),
      boardStateOf(input({ manifestsSettled: false })),
      boardStateOf(input({ configFailed: true })),
      boardStateOf(input({ modules: [A] })),
      boardStateOf(input()),
    ].map((view) => JSON.stringify(view));

    expect(new Set(views).size).toBe(5);
  });
});

describe('boardCountsOf', () => {
  it('数单元与带卡单元（后台模块与插件行不算带卡）', () => {
    expect(
      boardCountsOf([unit('issues'), unit('gitops', { hasCard: false }), unit('plugin:x', { hasCard: false })]),
    ).toEqual({ units: 3, carded: 1 });
  });

  it('收起的单元也算进单元数（它仍在配置里）', () => {
    expect(boardCountsOf([unit('issues', { shown: false })])).toEqual({ units: 1, carded: 1 });
  });

  it('还没读到配置：两个数都是 0', () => {
    expect(boardCountsOf(null)).toEqual({ units: 0, carded: 0 });
  });
});
