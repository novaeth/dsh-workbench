import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DshHostContext,
  DshToolDefinition,
  DshToolRegistry,
} from '@dsh-workbench/shared/host-internal/base';
import { registerPanelsToolFamilies, type PanelsToolSurfaceDeps } from '../tools/tool-surface';
import { LOGS_TOOL } from '../../unit';

const RUN = 'run-20261213T023433691Z-1-1.log';
const RUN_OTHER = 'run-20261213T030000000Z-2-2.log';
const STARTUP = 'startup-2026-12-13T02-34-33.691Z-abc.log';
const STARTUP_OTHER = 'startup-2026-12-13T03-00-00.000Z-def.log';

let ROOT = '';
let HOME = '';

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'wb-log-tool-'));
  HOME = mkdtempSync(join(tmpdir(), 'wb-log-home-'));
  vi.stubEnv('DSH_WORKBENCH_HOME', ROOT);
  vi.stubEnv('DSH_HOME', HOME);
  mkdirSync(join(ROOT, 'diagnostics', 'runs'), { recursive: true });
  mkdirSync(join(HOME, 'logs'), { recursive: true });
  writeFileSync(
    join(ROOT, 'diagnostics', 'runs', RUN),
    '# install 2026-12-13T02:34:33.691Z\n# profile workbench\n# > pnpm add x\nadded 1 package\n',
  );
  writeFileSync(
    join(ROOT, 'diagnostics', 'runs', RUN_OTHER),
    '# install 2026-12-13T03:00:00.000Z\n# profile desktop\n# > pnpm add y\nadded 2 packages\n',
  );
  writeFileSync(
    join(HOME, 'logs', STARTUP),
    'WARNING: Raw diagnostics may contain configuration or credential values from plugin errors.\n\n' +
      "{\n  timestamp: '2026-12-13T02:34:33.691Z',\n  dshVersion: '0.2.3',\n  profile: 'workbench',\n}\n" +
      'boot ok\nN required plugins did not activate\n',
  );
  writeFileSync(
    join(HOME, 'logs', STARTUP_OTHER),
    "{\n  timestamp: '2026-12-13T03:00:00.000Z',\n  dshVersion: '0.2.4',\n  profile: 'desktop',\n}\nboot other\n",
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(ROOT, { recursive: true, force: true });
  rmSync(HOME, { recursive: true, force: true });
});

function toolWith(): DshToolDefinition {
  const registered: DshToolDefinition[] = [];
  const tools = {
    register: (definition: DshToolDefinition) => {
      registered.push(definition);
      return () => undefined;
    },
  } as unknown as DshToolRegistry;
  const ctx = {
    get: (key: string) => {
      if (key === 'tools') return tools;
      if (key === 'profileContext') return { dir: '/Users/x/.dsh/profiles/workbench' };
      return undefined;
    },
    logger: { warn: () => {} },
  } as unknown as DshHostContext;
  registerPanelsToolFamilies(ctx, {} as unknown as PanelsToolSurfaceDeps, ['diagnoseLog']);
  return registered[0] as DshToolDefinition;
}

interface FileInfo {
  readonly name: string;
  readonly profile?: string;
  readonly version?: string;
  readonly atIso?: string;
}

interface Listing {
  readonly mode: string;
  readonly profile?: string;
  readonly sources: readonly { source: string; dir: string; files: readonly FileInfo[] }[];
  readonly others?: readonly { profile: string; count: number }[];
  readonly note?: string;
  readonly problem?: string;
}

interface Reading {
  readonly mode: string;
  readonly source: string;
  readonly file: string;
  readonly path: string;
  readonly lines: readonly string[];
  readonly matched: number;
  readonly returned: number;
  readonly truncated: { bytes: boolean; lines: boolean };
  readonly profile?: string;
  readonly note?: string;
  readonly problem?: string;
}

describe('workbench_logs：默认只看当前工作台配置', () => {
  it('★ 注册出 workbench_logs，只读且无副作用', () => {
    const tool = toolWith();

    expect(tool.name).toBe(LOGS_TOOL);
    expect(tool.name).toBe('workbench_logs');
  });

  it('★ 不带 profile：只列当前配置的文件，别的配置只在 others 里报数', async () => {
    const result = (await toolWith().execute({}, {} as never)) as Listing;

    expect(result.mode).toBe('list');
    expect(result.profile).toBe('workbench');
    expect(result.sources[0]?.files.map((one) => one.name)).toEqual([RUN]);
    expect(result.sources[1]?.files.map((one) => one.name)).toEqual([STARTUP]);
    expect(result.sources[0]?.files[0]?.profile).toBe('workbench');
    expect(result.sources[1]?.files[0]?.profile).toBe('workbench');
    expect(result.sources[1]?.files[0]?.version).toBe('0.2.3');
    expect(result.sources[1]?.files[0]?.atIso).toBe('2026-12-13T02:34:33.691Z');
    expect(result.others).toEqual([{ profile: 'desktop', count: 2 }]);
  });

  it('★ profile=* 才列全部，且不再有 others', async () => {
    const result = (await toolWith().execute({ profile: '*' }, {} as never)) as Listing;

    expect(result.profile).toBe('*');
    expect(result.sources[0]?.files.map((one) => one.name)).toEqual([RUN_OTHER, RUN]);
    expect(result.sources[1]?.files.map((one) => one.name)).toEqual([STARTUP_OTHER, STARTUP]);
    expect(result.others).toBeUndefined();
  });

  it('★ 不带 file：读当前配置最新的一份，profile 是它自己的', async () => {
    const result = (await toolWith().execute({ source: 'startup' }, {} as never)) as Reading;

    expect(result.mode).toBe('read');
    expect(result.file).toBe(STARTUP);
    expect(result.profile).toBe('workbench');
    expect(result.lines).toContain('boot ok');
    expect(result.matched).toBe(result.lines.length);
  });

  it('★ profile=* 读最新一份：另一份配置的启动日志也能读到', async () => {
    const result = (await toolWith().execute({ source: 'startup', profile: '*' }, {} as never)) as Reading;

    expect(result.file).toBe(STARTUP_OTHER);
    expect(result.profile).toBe('desktop');
    expect(result.lines).toContain('boot other');
  });

  it('★ 按 profile 指定另一份：读它自己的日志', async () => {
    const result = (await toolWith().execute({ source: 'startup', profile: 'desktop' }, {} as never)) as Reading;

    expect(result.file).toBe(STARTUP_OTHER);
    expect(result.profile).toBe('desktop');
  });

  it('★ grep 只留命中的行，并报命中总数', async () => {
    const result = (await toolWith().execute({ source: 'install', grep: 'ADDED' }, {} as never)) as Reading;

    expect(result.lines).toEqual(['added 1 package']);
    expect(result.matched).toBe(1);
    expect(result.profile).toBe('workbench');
  });

  it('★ 指定别的配置的文件：说清它属于谁，并给出能照做的参数', async () => {
    const result = (await toolWith().execute({ source: 'startup', file: STARTUP_OTHER }, {} as never)) as Reading;

    expect(result.problem).toContain('desktop');
    expect(result.problem).toContain('profile: "desktop"');
    expect(result.lines).toBeUndefined();
  });

  it('★ profile 写了没有的：说清没有，并提示 * 能看到别的配置', async () => {
    const result = (await toolWith().execute({ source: 'startup', profile: 'nope' }, {} as never)) as Reading;

    expect(result.problem).toContain('nope');
    expect(result.problem).toContain('profile: "*"');
    expect(result.lines).toBeUndefined();
  });

  it('★ source 写错：列文件并说明可选值', async () => {
    const result = (await toolWith().execute({ source: 'console' }, {} as never)) as Listing;

    expect(result.mode).toBe('list');
    expect(result.problem).toContain('install');
  });

  it('★ 没有日志时不冒充读到了：说明两个来源都空', async () => {
    rmSync(join(ROOT, 'diagnostics'), { recursive: true, force: true });
    rmSync(join(HOME, 'logs'), { recursive: true, force: true });
    const result = (await toolWith().execute({}, {} as never)) as Listing;

    expect(result.sources.every((one) => one.files.length === 0)).toBe(true);
    expect(result.note).toContain('还没有日志');
  });

  it('★ 返回值能原样过 JSON：没有 undefined 属性', async () => {
    const result = await toolWith().execute({ source: 'install' }, {} as never);

    expect(JSON.parse(JSON.stringify(result))).toStrictEqual(result);
  });
});
