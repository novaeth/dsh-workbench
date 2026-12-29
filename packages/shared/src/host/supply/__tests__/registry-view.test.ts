import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeShell } from '../../../testing/host-fakes.js';
import { createSeam, type Seam } from '../../seam/run.js';
import { createRegistryView } from '../npm/registry-view.js';

const ROOT = join(tmpdir(), 'dsh-wb-registry-view');
const REGISTRY = 'https://r.example';

function harness(replies: Parameters<typeof createFakeShell>[0]) {
  const fake = createFakeShell(replies);
  return {
    fake,
    seam: createSeam({ shell: fake.shell, runtimeRoot: ROOT }),
    view: createRegistryView(),
  };
}

beforeEach(() => {
  vi.stubEnv('DSH_WB_PNPM', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('registry view：命令、回退与失败分类', () => {
  it('★ 命令字节：字段、--json、--registry、--cache 与本地 npm 回退', async () => {
    const { fake, seam, view } = harness([
      { exitCode: 1, stderr: 'npm: command not found' },
      { stdout: '1.2.3\n' },
    ]);

    const result = await view.read({
      seam,
      target: '@a/mod',
      fields: ['version'],
      json: false,
      registry: REGISTRY,
      cacheDir: '/tmp/cache',
      timeoutMs: 1234,
      fallback: 'pnpm',
    });

    expect(result).toEqual({ ok: true, stdout: '1.2.3' });
    expect(fake.calls.map((call) => call.command)).toEqual([
      `npm view '@a/mod' version --registry '${REGISTRY}' --cache '/tmp/cache'`,
      `pnpm view '@a/mod' version --registry '${REGISTRY}' --cache '/tmp/cache'`,
    ]);
    expect(fake.calls[0]?.timeoutMs).toBe(1234);
  });

  it('★ 读取请求带 intent、retry=safe、bestEffort 与超时', async () => {
    const requests: unknown[] = [];
    const seam = {
      async run(request: unknown) {
        requests.push(request);
        return {
          exitCode: 0,
          timedOut: false,
          aborted: false,
          stdout: '1.2.3',
          stderr: '',
        };
      },
    } as unknown as Seam;
    const view = createRegistryView();

    await view.read({
      seam,
      target: '@a/mod',
      fields: ['version'],
      json: false,
      registry: REGISTRY,
      timeoutMs: 1234,
      fallback: 'pnpm',
    });

    expect(requests[0]).toMatchObject({ retry: 'safe', bestEffort: true, timeoutMs: 1234 });
    expect(requests[0]).toHaveProperty('intent');
  });

  it('★ DSH_WB_PNPM 指定的执行器进回退命令', async () => {
    vi.stubEnv('DSH_WB_PNPM', '/host/pnpm');
    const { fake, seam, view } = harness([
      { exitCode: 127, stderr: 'npm: command not found' },
      { stdout: '1.2.3' },
    ]);

    await view.read({
      seam,
      target: '@a/mod',
      fields: ['version'],
      json: false,
      registry: REGISTRY,
      timeoutMs: 1000,
      fallback: 'pnpm',
    });

    expect(fake.calls[1]?.command).toBe(`/host/pnpm view '@a/mod' version --registry '${REGISTRY}'`);
  });

  it('★ --json 紧跟在字段后面', async () => {
    const { fake, seam, view } = harness([{ stdout: '["1.0.0"]' }]);

    await view.read({
      seam,
      target: '@a/mod',
      fields: ['versions'],
      json: true,
      registry: REGISTRY,
      timeoutMs: 1000,
      fallback: 'never',
    });

    expect(fake.calls[0]?.command).toBe(`npm view '@a/mod' versions --json --registry '${REGISTRY}'`);
  });

  it('★ fallback=never 只走 npm 一次', async () => {
    const { fake, seam, view } = harness([{ exitCode: 1, stderr: 'npm error code E404' }]);

    await expect(
      view.read({
        seam,
        target: '@a/mod',
        fields: ['version'],
        json: false,
        registry: REGISTRY,
        timeoutMs: 1000,
        fallback: 'never',
      }),
    ).resolves.toEqual({ ok: false, reason: 'absent' });
    expect(fake.calls).toHaveLength(1);
  });

  it('★★ readEach 逐条给结果：消费到哪条才执行哪条', async () => {
    const { fake, seam, view } = harness([{ stdout: '1.2.3' }, { stdout: '1.3.0' }]);
    const results = view.readEach({
      seam,
      target: '@a/mod',
      fields: ['version'],
      json: false,
      registry: REGISTRY,
      timeoutMs: 1000,
      fallback: 'pnpm',
    });
    const iterator = results[Symbol.asyncIterator]();

    expect(fake.calls).toHaveLength(0);
    await expect(iterator.next()).resolves.toEqual({ done: false, value: { ok: true, stdout: '1.2.3' } });
    expect(fake.calls).toHaveLength(1);
    await expect(iterator.next()).resolves.toEqual({ done: false, value: { ok: true, stdout: '1.3.0' } });
    expect(fake.calls).toHaveLength(2);
    await expect(iterator.next()).resolves.toEqual({ done: true, value: undefined });
  });

  it('★ readEach 每条命令各自分类，不把 absent 与 unknown 合成一个', async () => {
    const { seam, view } = harness([
      { exitCode: 1, stderr: 'npm error code E404' },
      { exitCode: 1, stderr: 'ETIMEDOUT' },
    ]);
    const results: unknown[] = [];
    for await (const result of view.readEach({
      seam,
      target: '@a/mod',
      fields: ['version'],
      json: false,
      registry: REGISTRY,
      timeoutMs: 1000,
      fallback: 'pnpm',
    })) {
      results.push(result);
    }

    expect(results).toEqual([
      { ok: false, reason: 'absent' },
      { ok: false, reason: 'unknown' },
    ]);
  });

  it('★ 超时不算缺：带 E404 文本的超时也只回 unknown', async () => {
    const { seam, view } = harness([{ exitCode: 1, timedOut: true, stderr: 'E404' }]);

    await expect(
      view.read({
        seam,
        target: '@a/mod',
        fields: ['version'],
        json: false,
        registry: REGISTRY,
        timeoutMs: 1000,
        fallback: 'never',
      }),
    ).resolves.toEqual({ ok: false, reason: 'unknown' });
  });

  it('★ acceptEmpty 只让明确允许的空输出算成功', async () => {
    const { seam, view } = harness([{ stdout: '' }]);

    await expect(
      view.read({
        seam,
        target: '@a/mod',
        fields: ['dependencies'],
        json: true,
        registry: REGISTRY,
        timeoutMs: 1000,
        fallback: 'never',
        acceptEmpty: true,
      }),
    ).resolves.toEqual({ ok: true, stdout: '' });
  });

  it('★ 空输出没有 acceptEmpty 时不算成功', async () => {
    const { seam, view } = harness([{ stdout: '' }]);

    await expect(
      view.read({
        seam,
        target: '@a/mod',
        fields: ['version'],
        json: false,
        registry: REGISTRY,
        timeoutMs: 1000,
        fallback: 'never',
      }),
    ).resolves.toEqual({ ok: false, reason: 'unknown' });
  });
});

describe('registry view：TTL 缓存', () => {
  it('★ 命中、过期与 reset 都按注入时钟算', () => {
    let clock = 100;
    const view = createRegistryView({ now: () => clock });
    const cache = view.cache<string>();

    cache.set('a', 'one', 50);
    expect(cache.get('a')).toBe('one');
    clock = 149;
    expect(cache.get('a')).toBe('one');
    clock = 150;
    expect(cache.get('a')).toBeUndefined();
    cache.set('a', 'two', 50);
    view.reset();
    expect(cache.get('a')).toBeUndefined();
  });
});
