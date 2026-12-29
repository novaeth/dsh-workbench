import { afterEach, describe, expect, it, vi } from 'vitest';
import { OPENCLI_PIN } from '@dsh-workbench/adapter-runtime';
import { probeOpencliVersion, type OpencliVersionRun } from '../version-probe.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

function probe(stdout: string) {
  return probeOpencliVersion({
    run: () => Promise.resolve<OpencliVersionRun>({ kind: 'ok', stdout }),
    attempts: 1,
    log: () => undefined,
  });
}

describe('opencli 版本探针：跟着 pin 走', () => {
  it('★ 和 pin 一致才算过', async () => {
    const verdict = await probe(`opencli ${OPENCLI_PIN}\n`);

    expect(verdict.ok).toBe(true);
    expect(verdict.behind).toBeUndefined();
    expect(verdict.installedVersion).toBe(OPENCLI_PIN);
    expect(verdict.detail).toBe(`opencli ${OPENCLI_PIN}`);
  });

  it('★ 区间内但不是 pin → behind：要重装成 pin', async () => {
    const verdict = await probe('opencli 2.3.0\n');

    expect(verdict.ok).toBe(false);
    expect(verdict.missing).toBe(false);
    expect(verdict.behind).toBe(true);
    expect(verdict.installedVersion).toBe('2.3.0');
    expect(verdict.detail).toContain('2.3.0');
    expect(verdict.detail).toContain(OPENCLI_PIN);
  });

  it('区间外 → missing，但记着已装版本（界面按更新而不是首次安装）', async () => {
    const verdict = await probe('opencli 0.9.0\n');

    expect(verdict.ok).toBe(false);
    expect(verdict.missing).toBe(true);
    expect(verdict.behind).toBeUndefined();
    expect(verdict.installedVersion).toBe('0.9.0');
  });

  it('读不出版本号 → 放行（不拿一行无关输出当版本）', async () => {
    const verdict = await probe('ok\n');

    expect(verdict.ok).toBe(true);
    expect(verdict.behind).toBeUndefined();
  });

  it('★ 越界 pin 不支持：版本等于 pin 也不通过', async () => {
    vi.stubEnv('DSH_WB_OPENCLI_PIN', '3.0.0');

    const verdict = await probe('opencli 3.0.0\n');

    expect(verdict.ok).toBe(false);
    expect(verdict.missing).toBe(true);
    expect(verdict.installedVersion).toBe('3.0.0');
  });
});
