import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  STARTUP_LOG_NAME,
  installLogDir,
  logDirOf,
  logFilesOf,
  readLogOf,
  startupLogDir,
} from '../diag/log-sources';

const RUN = 'run-20261213T023433691Z-1-1.log';
const STARTUP = 'startup-2026-12-13T02-34-33.691Z-abc.log';

let ROOT = '';
let HOME = '';

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'wb-log-src-'));
  HOME = mkdtempSync(join(tmpdir(), 'wb-log-src-home-'));
  vi.stubEnv('DSH_WORKBENCH_HOME', ROOT);
  vi.stubEnv('DSH_HOME', HOME);
  mkdirSync(join(ROOT, 'diagnostics', 'runs'), { recursive: true });
  mkdirSync(join(HOME, 'logs'), { recursive: true });
  writeFileSync(
    join(ROOT, 'diagnostics', 'runs', RUN),
    '# install 2026-12-13T02:34:33.691Z\n# profile workbench\n# > pnpm add x\nok\n',
  );
  writeFileSync(
    join(HOME, 'logs', STARTUP),
    "{\n  timestamp: '2026-12-13T02:34:33.691Z',\n  dshVersion: '0.2.3',\n  profile: 'workbench',\n}\nboot ok\n",
  );
  writeFileSync(join(HOME, 'logs', 'other.log'), 'x');
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(ROOT, { recursive: true, force: true });
  rmSync(HOME, { recursive: true, force: true });
});

describe('日志来源：目录、文件名、头部字段', () => {
  it('★ 两个来源各在自己的目录', () => {
    expect(installLogDir()).toBe(join(ROOT, 'diagnostics', 'runs'));
    expect(startupLogDir()).toBe(join(HOME, 'logs'));
    expect(logDirOf('install')).toBe(installLogDir());
    expect(logDirOf('startup')).toBe(startupLogDir());
  });

  it('★ 启动日志只认 startup-*.log，并从头部认出 profile / 版本 / 时间', () => {
    const files = logFilesOf('startup');

    expect(files.map((one) => one.name)).toEqual([STARTUP]);
    expect(files[0]).toMatchObject({
      profile: 'workbench',
      version: '0.2.3',
      atIso: '2026-12-13T02:34:33.691Z',
    });
    expect(STARTUP_LOG_NAME.test('startup-x.log')).toBe(true);
    expect(STARTUP_LOG_NAME.test('other.log')).toBe(false);
  });

  it('★ 安装日志从头部认出 profile', () => {
    const files = logFilesOf('install');

    expect(files.map((one) => one.name)).toEqual([RUN]);
    expect(files[0]?.profile).toBe('workbench');
  });

  it('★ 读回来的是同一个文件：内容与尾部选项都生效', () => {
    const read = readLogOf('install', RUN, { grep: 'ok' });

    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.lines).toEqual(['ok']);
    expect(read.matched).toBe(1);
  });

  it('★ 目录不在就是空表，不抛', () => {
    rmSync(join(ROOT, 'diagnostics'), { recursive: true, force: true });
    rmSync(join(HOME, 'logs'), { recursive: true, force: true });

    expect(logFilesOf('install')).toEqual([]);
    expect(logFilesOf('startup')).toEqual([]);
  });
});
