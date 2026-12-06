import { describe, expect, it } from 'vitest';
import type { Pending } from '../market-view-text';
import { pendingSettledAt, pendingSettledSucceeded } from '../market-settle-hold';
import type { TerminalState } from '../market-display';

const pending = (patch: Partial<Pending>): Pending => ({
  id: 'argocd',
  action: 'update',
  since: 100,
  ...patch,
});

const terminal = (entries: ReadonlyArray<[string, TerminalState]>): ReadonlyMap<string, TerminalState> =>
  new Map(entries);
const at = (entries: ReadonlyArray<[string, number]>): ReadonlyMap<string, number> => new Map(entries);

describe('pending 何时算结算', () => {
  it('目标 terminalAt 晚于 since 才算结算', () => {
    expect(pendingSettledAt(pending({}), at([['unit:argocd', 99]]))).toBeUndefined();
    expect(pendingSettledAt(pending({}), at([['unit:argocd', 100]]))).toBe(100);
  });

  it('succeeded/removed/restart-required 算成功，failed 不算', () => {
    const p = pending({});
    expect(pendingSettledSucceeded(p, terminal([['unit:argocd', 'succeeded']]), at([['unit:argocd', 100]]), 100)).toBe(true);
    expect(pendingSettledSucceeded(p, terminal([['unit:argocd', 'removed']]), at([['unit:argocd', 100]]), 100)).toBe(true);
    expect(pendingSettledSucceeded(p, terminal([['unit:argocd', 'failed']]), at([['unit:argocd', 100]]), 100)).toBe(false);
  });

  it('批量要所有目标都到 terminal 才结算，并且都成功才算成功', () => {
    const p = pending({ id: 'unit:a', action: 'update-plugin', targets: ['unit:b'], batch: 2 });
    expect(pendingSettledAt(p, at([['unit:a', 100]]))).toBeUndefined();
    expect(pendingSettledAt(p, at([['unit:a', 100], ['unit:b', 101]]))).toBe(101);
    expect(
      pendingSettledSucceeded(
        p,
        terminal([['unit:a', 'succeeded'], ['unit:b', 'failed']]),
        at([['unit:a', 100], ['unit:b', 101]]),
        101,
      ),
    ).toBe(false);
    expect(
      pendingSettledSucceeded(
        p,
        terminal([['unit:a', 'succeeded'], ['unit:b', 'succeeded']]),
        at([['unit:a', 100], ['unit:b', 101]]),
        101,
      ),
    ).toBe(true);
  });

  it('spec 安装看任意目标在 since 后成功', () => {
    const p = pending({ id: 'spec:@a/b', action: 'install' });
    expect(
      pendingSettledSucceeded(
        p,
        terminal([['unit:argocd', 'succeeded']]),
        at([['unit:argocd', 100]]),
        100,
      ),
    ).toBe(true);
    expect(
      pendingSettledSucceeded(
        p,
        terminal([['unit:argocd', 'failed']]),
        at([['unit:argocd', 100]]),
        100,
      ),
    ).toBe(false);
  });
});
