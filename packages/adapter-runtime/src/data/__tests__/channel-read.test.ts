import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestRecipe } from '@dsh-workbench/shared/host-internal/data';
import type { DshShell } from '@dsh-workbench/shared/host-internal/dsh';
import { createSeam } from '@dsh-workbench/shared/host-internal/seam';
import { createFakeShell } from '@dsh-workbench/shared/testing';
import { createChannelReader } from '../channel.js';

const homes: string[] = [];

beforeEach(() => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-channel-read-'));
  homes.push(home);
  vi.stubEnv('DSH_HOME', home);
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true, force: true });
});

function seamFor(shell: DshShell) {
  return createSeam({ shell, runtimeRoot: '/tmp/wb-seam-test' });
}

const COOKIE: RequestRecipe = {
  origin: 'https://x.example.com',
  request: { method: 'GET', path: '/api/balance' },
  response: { kind: 'json', path: 'data' },
};

const TEXT: RequestRecipe = {
  origin: 'https://x.example.com',
  request: { method: 'GET', path: '/feed' },
  response: { kind: 'text' },
};

const OK = (data: unknown) => ({
  stdout: JSON.stringify({ ok: true, data: { ok: true, data } }),
});

function readOf(
  plan: Parameters<typeof createFakeShell>[0],
  options: Parameters<typeof createChannelReader>[0] = {},
) {
  const fake = createFakeShell(plan);
  const reader = createChannelReader({ installed: () => true, ...options });
  const seam = seamFor(fake.shell);
  return {
    fake,
    read: (recipe: RequestRecipe = COOKIE) => reader.read({ seam, command: 'opencli', recipe }),
  };
}

describe('通道读模块：资格与回落信号', () => {
  it('开关关掉 → 不跑任何命令，直接回落', async () => {
    const { fake, read } = readOf([OK({ data: 1 })], { enabled: false });

    expect(await read()).toBeUndefined();
    expect(fake.commands()).toHaveLength(0);
  });

  it('配方不可走通道 → 回落，不发命令', async () => {
    const { fake, read } = readOf([OK({ data: 1 })]);

    const recipe: RequestRecipe = {
      ...COOKIE,
      auth: { kind: 'none' },
    };
    expect(await read(recipe)).toBeUndefined();
    expect(fake.commands()).toHaveLength(0);
  });
});

describe('通道读模块：状态机与安装', () => {
  it('就绪态直接发通道命令，不走安装', async () => {
    const { fake, read } = readOf([OK({ data: 7 })]);

    expect(await read()).toEqual({ ok: true, data: 7 });
    expect(fake.commands()).toHaveLength(1);
    expect(fake.commands()[0]).toContain("'workbench' 'fetch'");
  });

  it('未知态先装一次再读，第二次不再装', async () => {
    const { fake, read } = readOf([OK({ data: 1 }), OK({ data: 2 })], { installed: () => false });

    expect(await read()).toEqual({ ok: true, data: 1 });
    expect(await read()).toEqual({ ok: true, data: 2 });
    expect(fake.commands()).toHaveLength(2);
  });

  it('通道跑不起来 → 记成不可用，之后不再发通道命令', async () => {
    const { fake, read } = readOf(
      [{ exitCode: 1 }, OK({ data: 1 }), OK({ data: 2 })],
      { installed: () => false },
    );

    expect(await read()).toBeUndefined();
    expect(fake.commands()).toHaveLength(1);
    expect(await read()).toBeUndefined();
    expect(fake.commands()).toHaveLength(1);
  });
});

describe('通道读模块：响应解码', () => {
  it('按响应路径取 data', async () => {
    const { read } = readOf([OK({ data: { balance: 3 } })]);

    expect(await read()).toEqual({ ok: true, data: { balance: 3 } });
  });

  it('text 响应回字符串', async () => {
    const { read } = readOf([{ stdout: JSON.stringify({ ok: true, text: '<rss />' }) }]);

    expect(await read(TEXT)).toEqual({ ok: true, data: '<rss />' });
  });

  it('失败信封按页面码映射成错误结果', async () => {
    const { read } = readOf([{ stdout: JSON.stringify({ ok: false, code: 'not-logged-in' }) }]);

    const result = await read({ ...COOKIE, loginUrl: 'https://x.example.com/login' });
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'auth', pageCode: 'not-logged-in', helpUrl: 'https://x.example.com/login' },
    });
  });

  it('通道超时 → timeout 失败结果', async () => {
    const { read } = readOf([{ timedOut: true }]);

    const result = await read();
    expect(result).toMatchObject({ ok: false, error: { code: 'timeout' } });
  });
});

describe('通道读模块：超时下传', () => {
  it('配方写了 timeoutMs → 作为 --timeout 下传，不按插件默认值提前掐断', async () => {
    const { fake, read } = readOf([OK({ data: 1 })]);

    expect(await read({ ...COOKIE, timeoutMs: 60_000 })).toEqual({ ok: true, data: 1 });
    expect(fake.commands()[0]).toContain("'--timeout' '60000'");
  });

  it('配方没写 timeoutMs → 下传 shared 契约的默认值', async () => {
    const { fake, read } = readOf([OK({ data: 1 })]);

    expect(await read()).toEqual({ ok: true, data: 1 });
    expect(fake.commands()[0]).toContain("'--timeout' '25000'");
  });
});
