import { describe, expect, it, vi } from 'vitest';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import { UNITS_SERVICE } from '@dsh-workbench/shared/host-internal/base';
import { createProfileReconcile } from '../model/market-transaction/market-reconcile';

type RestartCause = 'module-comparison' | 'package-moved' | 'host-module' | 'unmanaged-plugin';

interface HmrFake {
  runExclusive<T>(operation: () => Promise<T>): Promise<T>;
  reconcileProfile(): Promise<{
    restartReason?: RestartCause;
    pending: readonly { readonly reason: RestartCause }[];
  }>;
}

function ctxOf(options: {
  readonly hmr?: HmrFake | undefined;
  readonly refreshNeeds?: (() => void) | undefined;
}): DshHostContext {
  const refreshNeeds = options.refreshNeeds ?? (() => undefined);
  return {
    get: (name: string) => {
      if (name === 'hmr') return options.hmr;
      if (name === UNITS_SERVICE) return { refreshNeeds };
      return undefined;
    },
  } as unknown as DshHostContext;
}

function hmrOf(
  result:
    | { restartReason?: RestartCause; pending?: readonly { readonly reason: RestartCause }[] }
    | Error,
): HmrFake {
  return {
    async runExclusive<T>(operation: () => Promise<T>): Promise<T> {
      return await operation();
    },
    async reconcileProfile() {
      if (result instanceof Error) throw result;
      return { ...result, pending: result.pending ?? [] };
    },
  };
}

describe('createProfileReconcile（对账之后重读已装声明）', () => {
  it('★ 对账成功 → applied，并按盘上那份刷新 needs', async () => {
    const refreshNeeds = vi.fn();
    const reconcile = createProfileReconcile(ctxOf({ hmr: hmrOf({}), refreshNeeds }));

    await expect(reconcile(['wb-argocd'])).resolves.toEqual({ applied: true });

    expect(refreshNeeds).toHaveBeenCalledTimes(1);
  });

  it('★ dsh 说要重启 → 照实报 restart-required；needs 仍然先跟上盘上那份', async () => {
    const refreshNeeds = vi.fn();
    const reconcile = createProfileReconcile(
      ctxOf({ hmr: hmrOf({ restartReason: 'module-comparison' }), refreshNeeds }),
    );

    await expect(reconcile(['wb-argocd'])).resolves.toEqual({
      applied: false,
      reason: 'module-comparison',
    });

    expect(refreshNeeds).toHaveBeenCalledTimes(1);
  });

  it('★ dsh 只回了 pending（文件换了、旧代码还在跑）→ 也报重启，不许消失', async () => {
    const refreshNeeds = vi.fn();
    const reconcile = createProfileReconcile(
      ctxOf({ hmr: hmrOf({ pending: [{ reason: 'host-module' }] }), refreshNeeds }),
    );

    await expect(reconcile(['wb-argocd'])).resolves.toEqual({
      applied: false,
      reason: 'host-module',
    });

    expect(refreshNeeds).toHaveBeenCalledTimes(1);
  });

  it('★ 对账自己炸了也不跳过重读（装是装上了，声明以盘上为准）', async () => {
    const refreshNeeds = vi.fn();
    const reconcile = createProfileReconcile(
      ctxOf({ hmr: hmrOf(new Error('recompose failed')), refreshNeeds }),
    );

    await expect(reconcile(['wb-argocd'])).rejects.toThrow('recompose failed');

    expect(refreshNeeds).toHaveBeenCalledTimes(1);
  });

  it('这台 dsh 没有 HMR → 不装作已生效；但 needs 还是要跟上盘上那份', async () => {
    const refreshNeeds = vi.fn();
    const reconcile = createProfileReconcile(ctxOf({ refreshNeeds }));

    await expect(reconcile(['wb-argocd'])).resolves.toEqual({ applied: false, reason: 'no-hmr' });

    expect(refreshNeeds).toHaveBeenCalledTimes(1);
  });

  it('没有要热加载的行 → 不动 dsh，但声明仍按盘上那份重读', async () => {
    const refreshNeeds = vi.fn();
    const reconcile = createProfileReconcile(ctxOf({ hmr: hmrOf({}), refreshNeeds }));

    await expect(reconcile([])).resolves.toEqual({ applied: false });

    expect(refreshNeeds).toHaveBeenCalledTimes(1);
  });
});
