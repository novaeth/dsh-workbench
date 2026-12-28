import type { ReactElement } from 'react';
import type { ModuleSummary } from '@dsh-workbench/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hooks = vi.hoisted(() => ({
  cursor: 0,
  values: [] as unknown[],
  callbacks: [] as Array<{ fn: unknown; deps?: readonly unknown[] }>,
}));

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const at = hooks.cursor;
      hooks.cursor += 1;
      if (!(at in hooks.values)) {
        hooks.values[at] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
      }
      return [hooks.values[at], () => undefined];
    },
    useCallback: (fn: unknown, deps?: readonly unknown[]) => {
      const at = hooks.cursor;
      hooks.cursor += 1;
      const previous = hooks.callbacks[at];
      if (
        previous !== undefined &&
        deps !== undefined &&
        previous.deps !== undefined &&
        deps.length === previous.deps.length &&
        deps.every((dep, index) => Object.is(dep, previous.deps?.[index]))
      ) {
        return previous.fn;
      }
      hooks.callbacks[at] = { fn, deps };
      return fn;
    },
  };
});

import { ModuleHost } from '../board/BoardGrid';

type SummaryReporter = (id: string, summary: ModuleSummary) => void;

function inputOf(onSummary: SummaryReporter): Parameters<typeof ModuleHost>[0] {
  const View = (): null => null;
  return {
    module: { id: 'llm-wallet', titleKey: 'llm-wallet.cardTitle', order: 90, View },
    panelToken: 0,
    onPanelRefresh: () => undefined,
    onSummary,
    world: { current: { workspace: null } },
    t: (key: string) => key,
  } as unknown as Parameters<typeof ModuleHost>[0];
}

describe('ModuleHost', () => {
  beforeEach(() => {
    hooks.cursor = 0;
    hooks.values = [];
    hooks.callbacks = [];
  });

  it('★ 父组件重渲染不换 onSummary：卡片拿到同一个回调引用', () => {
    const onSummary = vi.fn<SummaryReporter>();
    const render = (): ReactElement<{ onSummary: (summary: ModuleSummary) => void }> => {
      hooks.cursor = 0;
      return ModuleHost(inputOf(onSummary)) as ReactElement<{ onSummary: (summary: ModuleSummary) => void }>;
    };
    const first = render();
    const second = render();

    expect(second.props.onSummary).toBe(first.props.onSummary);

    first.props.onSummary({ refreshing: true, at: null });
    expect(onSummary).toHaveBeenCalledWith('llm-wallet', { refreshing: true, at: null });
  });
});
