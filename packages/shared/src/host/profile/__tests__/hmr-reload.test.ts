import { describe, expect, it, vi } from 'vitest';
import type { DshHostContext } from '../../../api/dsh.js';
import { reconcileProfileRows } from '../hmr-reload.js';

interface Reconciliation {
  readonly restartReason?: 'module-comparison' | 'package-moved' | undefined;
  readonly pending: readonly { readonly url: string; readonly reason: 'host-module' | 'unmanaged-plugin' | 'module-comparison' }[];
}

function ctxWith(hmr: unknown): DshHostContext {
  return {
    get: (name: string) => (name === 'hmr' ? hmr : undefined),
  } as unknown as DshHostContext;
}

function hmrWith(result: Reconciliation | (() => Promise<Reconciliation>)): {
  readonly runExclusive: <T>(operation: () => Promise<T>) => Promise<T>;
  readonly reconcileProfile: ReturnType<typeof vi.fn>;
} {
  return {
    runExclusive: async (operation) => await operation(),
    reconcileProfile: vi.fn(async () => (typeof result === 'function' ? await result() : result)),
  };
}

describe('reconcileProfileRows（让 dsh 热加载，并把「要重启」照实带回来）', () => {
  it('没有要动行 → 不叫 dsh，也不报成功', async () => {
    const hmr = hmrWith({ pending: [] });

    await expect(reconcileProfileRows(ctxWith(hmr), [])).resolves.toEqual({ applied: false });

    expect(hmr.reconcileProfile).not.toHaveBeenCalled();
  });

  it('这台 dsh 没有 HMR → 说清楚要重启', async () => {
    await expect(reconcileProfileRows(ctxWith(undefined), ['wb-a'])).resolves.toEqual({
      applied: false,
      reason: 'no-hmr',
    });
  });

  it('对账干净 → applied', async () => {
    await expect(reconcileProfileRows(ctxWith(hmrWith({ pending: [] })), ['wb-a'])).resolves.toEqual({
      applied: true,
    });
  });

  it('dsh 给了 restartReason → 照实带回来', async () => {
    await expect(
      reconcileProfileRows(ctxWith(hmrWith({ restartReason: 'module-comparison', pending: [] })), ['wb-a']),
    ).resolves.toEqual({ applied: false, reason: 'module-comparison' });
  });

  it('★ 只有 pending（文件换了、旧代码还在跑）→ 也算要重启，不许报 applied', async () => {
    const hmr = hmrWith({
      pending: [{ url: 'file:///profile/node_modules/@pagoda-dsh-workbench/module-argocd/dist/host.js', reason: 'host-module' }],
    });

    await expect(reconcileProfileRows(ctxWith(hmr), ['wb-a'])).resolves.toEqual({
      applied: false,
      reason: 'host-module',
    });
  });
});
