import { mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRunLogStore, RUN_LOG_KEEP, RUN_LOG_NAME, runLogFiles } from '../diag/run-log';

let DIR = '';

beforeEach(() => {
  DIR = mkdtempSync(join(tmpdir(), 'wb-run-log-'));
});

afterEach(() => {
  rmSync(DIR, { recursive: true, force: true });
});

describe('安装运行日志：落盘、截断、轮转', () => {
  it('★ 一份日志写清命令、输出与收尾；读回来是同一份', () => {
    const store = createRunLogStore({ dir: DIR, clock: () => 1_000 });
    const handle = store.begin({ title: 'install-bundle', commands: ['pnpm add --dir /p x'] });
    handle.append('added 1 package\n');
    handle.finish({ ok: true });

    const text = readFileSync(join(DIR, handle.name), 'utf8');
    expect(text).toContain('# install-bundle');
    expect(text).toContain('# > pnpm add --dir /p x');
    expect(text).toContain('added 1 package');
    expect(text).toContain('# 完成');

    const read = store.read(handle.name);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.lines).toContain('added 1 package');
    expect(store.list().map((one) => one.name)).toEqual([handle.name]);
  });

  it('★ 头部带 profile：读日志时能认出是哪份工作台配置写的', () => {
    const store = createRunLogStore({ dir: DIR, clock: () => 1_000, profile: 'workbench' });
    const handle = store.begin({ title: 'install' });

    expect(readFileSync(join(DIR, handle.name), 'utf8')).toContain('# profile workbench');
  });

  it('★ 失败收尾带退出码；原文还能读到', () => {
    const store = createRunLogStore({ dir: DIR, clock: () => 1_000 });
    const handle = store.begin({ title: 'uninstall', commands: ['pnpm remove x'] });
    handle.append('ERR_PNPM_FETCH_401\n');
    handle.finish({ ok: false, exitCode: 3 });

    const text = readFileSync(join(DIR, handle.name), 'utf8');
    expect(text).toContain('# 退出码 3');
    expect(text).toContain('ERR_PNPM_FETCH_401');
  });

  it('★ 到上限就停：只留一句截断说明，之后不再写', () => {
    const store = createRunLogStore({ dir: DIR, clock: () => 1_000, capBytes: 120 });
    const handle = store.begin({ title: 'install', commands: ['pnpm add x'] });
    const big = 'x'.repeat(200);
    handle.append(big);
    handle.append('after-cap\n');
    handle.finish({ ok: true });

    const text = readFileSync(join(DIR, handle.name), 'utf8');
    expect(text).toContain('后续截断');
    expect(text).not.toContain(big);
    expect(text).not.toContain('after-cap');
  });

  it('★ 只留最近 N 份：第 N+1 次开始时删掉最旧的', () => {
    let at = 1_000;
    const store = createRunLogStore({ dir: DIR, clock: () => (at += 1_000), keep: 2 });
    const names: string[] = [];
    for (let index = 0; index < 4; index += 1) {
      names.push(store.begin({ title: 'install' }).name);
    }

    const left = store.list().map((one) => one.name);
    expect(left).toHaveLength(2);
    expect(left).not.toContain(names[0]);
    expect(left).not.toContain(names[1]);
  });

  it('★ 超过保留天数的旧文件被清掉，新的留下', () => {
    const old = join(DIR, 'run-20200101T000000000Z-1-1.log');
    writeFileSync(old, '# old\n');
    const oldAt = Date.now() - 30 * 24 * 60 * 60 * 1000;
    utimesSync(old, oldAt / 1000, oldAt / 1000);
    const store = createRunLogStore({ dir: DIR });
    const handle = store.begin({ title: 'install' });

    expect(readdirSync(DIR)).toEqual([handle.name]);
  });

  it('★ 只认自己的命名：别的文件不进列表，也不会被轮转删掉', () => {
    writeFileSync(join(DIR, 'startup-x.log'), 'keep\n');
    const store = createRunLogStore({ dir: DIR });
    store.begin({ title: 'install' });

    expect(runLogFiles(DIR).every((one) => RUN_LOG_NAME.test(one.name))).toBe(true);
    expect(readdirSync(DIR)).toContain('startup-x.log');
    expect(runLogFiles(DIR).length).toBeLessThanOrEqual(RUN_LOG_KEEP);
  });

  it('★ 非法文件名不读，给一句能照做的说明', () => {
    const store = createRunLogStore({ dir: DIR });
    const read = store.read('../secret.log');

    expect(read.ok).toBe(false);
    if (read.ok) return;
    expect(read.problem).toContain('文件名');
  });
});
