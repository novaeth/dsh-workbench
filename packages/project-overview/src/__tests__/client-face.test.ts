import { describe, expect, it, vi } from 'vitest';

const overviewCard = vi.hoisted(() => vi.fn((props: unknown) => props));

vi.mock('../components/OverviewCard', () => ({
  OverviewCard: overviewCard,
}));

import { apply } from '../client';

interface RegisteredFace {
  readonly card: (props: {
    readonly world: { readonly current: { readonly workspace?: { readonly path: string } | null } };
    readonly refreshToken: number;
    readonly onRefresh: () => void;
    readonly t: (key: string) => string;
  }) => unknown;
  readonly approval: {
    readonly plan: (
      input: { readonly args: Readonly<Record<string, unknown>> },
      t: (key: string) => string,
    ) => Record<string, unknown>;
  };
}

function registerFace(): RegisteredFace {
  const faces: RegisteredFace[] = [];
  apply({
    get: () => ({
      registerUnit: (face: RegisteredFace) => {
        faces.push(face);
        return () => {};
      },
    }),
    effect: (effect: () => void | (() => void)) => {
      effect();
      return () => {};
    },
  } as never);
  return faces[0] as RegisteredFace;
}

const t = (key: string): string => key;

describe('project-overview 浏览器面', () => {
  it('卡片把工作区、刷新令牌与回调转给卡片组件', () => {
    const face = registerFace();
    const onRefresh = (): void => {};
    face.card({ world: { current: { workspace: { path: '/w' } } }, refreshToken: 3, onRefresh, t });
    expect(overviewCard).toHaveBeenCalledWith({ path: '/w', refreshToken: 3, onRefresh, t });
    face.card({ world: { current: {} }, refreshToken: 0, onRefresh, t });
    expect(overviewCard).toHaveBeenLastCalledWith({ path: '', refreshToken: 0, onRefresh, t });
  });

  it('审批预览把笔记文本折成一行，空白与缺省都不附加明细', () => {
    const face = registerFace();
    const withText = face.approval.plan({ args: { text: '  第一行\n第二行  ' } }, t);
    expect(withText['extra']).toEqual([{ label: 'project-overview.approval.extraLabel', value: '第一行 第二行' }]);
    expect(face.approval.plan({ args: { text: '   ' } }, t)['extra']).toBeUndefined();
    expect(face.approval.plan({ args: { text: 42 } }, t)['extra']).toBeUndefined();
  });

  it('工作台没有提供 workbenchUnits 时只告警不抛', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => {
      apply({ get: () => undefined } as never);
    }).not.toThrow();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
