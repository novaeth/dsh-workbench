import { describe, expect, it, vi } from 'vitest';
import { installOrFallback } from '../registration.js';

describe('左栏接管失败就退回官方档', () => {
  it('装成功就不回滚', () => {
    const rollback = vi.fn();
    const install = vi.fn();
    expect(installOrFallback({ install, rollback, onFailure: vi.fn() })).toBe(true);
    expect(install).toHaveBeenCalledTimes(1);
    expect(rollback).not.toHaveBeenCalled();
  });

  it('装失败先回滚再报因，返回 false', () => {
    const order: string[] = [];
    const failed = installOrFallback({
      install: () => {
        throw new Error('slot already declared');
      },
      rollback: () => {
        order.push('rollback');
      },
      onFailure: (error) => {
        order.push(error instanceof Error ? error.message : 'unknown');
      },
    });
    expect(failed).toBe(false);
    expect(order).toEqual(['rollback', 'slot already declared']);
  });

  it('回滚自己崩了也还是 false，原因不丢', () => {
    const onFailure = vi.fn();
    expect(
      installOrFallback({
        install: () => {
          throw new Error('boom');
        },
        rollback: () => {
          throw new Error('rollback broke');
        },
        onFailure,
      }),
    ).toBe(false);
    expect(onFailure).toHaveBeenCalledTimes(1);
  });
});
