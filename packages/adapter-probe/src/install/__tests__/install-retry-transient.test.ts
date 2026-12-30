import { describe, expect, it } from 'vitest';
import { installWithRetry } from '../install-retry';

const wording = {
  what: '工作台包',
  dropLabel: 'node_modules',
};

function depsOf(replies: readonly { readonly ok: boolean; readonly detail?: string }[]) {
  const runs: string[] = [];
  const dropped: number[] = [];
  let at = 0;
  return {
    runs,
    dropped,
    deps: {
      run: async (command: string) => {
        runs.push(command);
        const reply = replies[Math.min(at, replies.length - 1)];
        at += 1;
        return { ok: reply?.ok === true, detail: reply?.detail ?? '' };
      },
      resolves: () => true,
      drop: () => dropped.push(1),
      waitMs: 1,
    },
  };
}

describe('刚发布完 tarball 还没铺开：重试，而不是让用户再点一次', () => {
  it('★ 第一次 404、第二次好了 → 成功，且不清 node_modules', async () => {
    const { deps, dropped } = depsOf([
      { ok: false, detail: 'ERR_PNPM_FETCH_404  GET .../adapter-runtime-1.4.0-beta.0.tgz: Not Found' },
      { ok: true },
    ]);

    const result = await installWithRetry(deps, 'pnpm add x', wording);

    expect(result.ok).toBe(true);
    expect(result.reinstalled).toBe(false);
    expect(dropped).toEqual([]);
  });

  it('★ 只剩 TLS 栈、没有 ERR 码时也认得出是网络：照样自动再试', async () => {
    const { deps, runs } = depsOf([
      { ok: false, detail: '    at TLSSocket.onHttpSocketClose (file:///Applications/pnpm.mjs:75346:15)' },
      { ok: true },
    ]);

    const result = await installWithRetry(deps, 'pnpm add x', wording);

    expect(result.ok).toBe(true);
    expect(runs).toHaveLength(2);
  });

  it('★ TLS 被掐断 / 元数据抓取失败也算临时：自动再试，而不是让用户再点一次', async () => {
    const { deps, runs } = depsOf([
      {
        ok: false,
        detail: '[ERR_PNPM_META_FETCH_FAIL] GET https://registry.npmjs.org/@jackwener%2Fopencli: request failed, reason: socket hang up',
      },
      { ok: true },
    ]);

    const result = await installWithRetry(deps, 'pnpm add x', wording);

    expect(result.ok).toBe(true);
    expect(runs).toHaveLength(2);
  });

  it('★ 认不出错误码的栈帧（以前首行被更新提示占掉）就不重试：没有依据就别空转', async () => {
    const { deps, runs } = depsOf([
      {
        ok: false,
        detail: '    at Request.onError (file:///Applications/pnpm.mjs:70375:31)',
      },
    ]);

    const result = await installWithRetry(deps, 'pnpm add x', wording);

    expect(result.ok).toBe(false);
    expect(runs).toHaveLength(1);
  });

  it('★ 三次都 404 → 如实失败，且没走「清掉重装」那条路', async () => {
    const { deps, dropped, runs } = depsOf([
      { ok: false, detail: 'ERR_PNPM_FETCH_404' },
      { ok: false, detail: 'ERR_PNPM_FETCH_404' },
      { ok: false, detail: 'ERR_PNPM_FETCH_404' },
    ]);

    const result = await installWithRetry(deps, 'pnpm add x', wording);

    expect(result.ok).toBe(false);
    expect(dropped).toEqual([]);
    expect(runs).toHaveLength(3);
  });

  it('★ 不是临时性的错（比如 401）→ 不重试，立刻如实报告', async () => {
    const { deps, runs } = depsOf([{ ok: false, detail: 'ERR_PNPM_FETCH_401  unauthorized' }]);

    const result = await installWithRetry(deps, 'pnpm add x', wording);

    expect(result.ok).toBe(false);
    expect(runs).toHaveLength(1);
  });
});

describe('重装文案由 install-retry 自己拥有', () => {
  it('★ 首次装完读不到、重装后读到了 → 默认文案与日志前缀都按 what / dropLabel 拼', async () => {
    const { deps, dropped } = depsOf([{ ok: true }, { ok: true }]);
    const logs: string[] = [];
    let calls = 0;
    const result = await installWithRetry(
      { ...deps, resolves: () => (calls += 1) > 1, log: (message) => logs.push(message) },
      'pnpm add x',
      wording,
    );

    expect(dropped).toEqual([1]);
    expect(result.ok).toBe(true);
    expect(result.reinstalled).toBe(true);
    expect(result.detail).toContain('工作台包 装了两遍：首次安装完成后仍无法读取，清掉 node_modules 重装后安装完成');
    expect(logs).toEqual(['[dsh-workbench] 工作台包 安装重来一遍：首次安装完成后仍无法读取']);
  });

  it('★ 首次清缓存失败、重装后仍失败 → 默认文案说重新安装仍然失败', async () => {
    const { deps } = depsOf([{ ok: true }, { ok: false, detail: 'boom' }]);
    const result = await installWithRetry(
      { ...deps, resolves: () => false },
      'pnpm add x',
      wording,
    );

    expect(result.ok).toBe(false);
    expect(result.reinstalled).toBe(true);
    expect(result.detail).toContain('清掉 node_modules 重装后重新安装仍然失败。原始输出：第一遍 （没有输出）；第二遍 boom');
  });
});
