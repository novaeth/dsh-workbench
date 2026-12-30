import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { DshAgentPresetRow, DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import { OPENCLI_PIN } from '@dsh-workbench/adapter-runtime';
import { createFakeProcesses, createFakeShell } from '@dsh-workbench/shared/testing';
import { createSeam } from '@dsh-workbench/shared/host-internal/seam';
import { WAKE_BROWSER_ROUTE } from '@dsh-workbench/shared/contract/protocol/preflight-wake';
import { registerPreflight } from '../../index.js';
import type { DesktopBrowser } from '../../index.js';
import { ALL_OK, GOOD_BRIDGE_REPORT } from './preflight-fixtures';

const HOME = mkdtempSync(join(tmpdir(), 'wb-route-home-'));
vi.stubEnv('DSH_WORKBENCH_HOME', HOME);
afterAll(() => {
  rmSync(HOME, { recursive: true, force: true });
});

function seamFor(shell: Parameters<typeof createSeam>[0]['shell']) {
  return createSeam({ shell, runtimeRoot: '/tmp/wb-seam-test' });
}


const BROKEN: readonly DshAgentPresetRow[] = [
  { id: 'standard' },
  { id: 'workbench-diy', name: '工作台 DIY 模式', broken: 'tool-schedule (@deepseek-ai/dsh-tool-schedule): never started' },
];

type Answer = {
  ok: boolean;
  phase?: string;
  diyGap?: { kind: string; rows: readonly string[]; command?: string };
  hostGap?: { tier: string; runtime: string; verified: string };
  hostFacts?: { version?: string; from?: string; profileDir?: string };
  canWakeBrowser?: boolean;
  status?: string;
};

function wire(
  presets: readonly DshAgentPresetRow[],
  profileDir?: string,
  desktopBrowser?: DesktopBrowser,
  installAnchor?: string,
) {
  const fake = createFakeShell([
    { stdout: 'v24.21.0\n' },
    { stdout: '10.9.4\n' },
    { stdout: '10.32.1\n' },
    ...ALL_OK.map((step) => ({ ...step })),
  ]);
  const routes: Record<string, (search: URLSearchParams) => Answer> = {};
  const ctx = {
    get: (name: string) => {
      if (name === 'agentPresets') return { list: async () => presets };
      if (name === 'profileContext' && profileDir !== undefined) {
        return { dir: profileDir, ...(installAnchor === undefined ? {} : { installAnchor }) };
      }
      return undefined;
    },
  };
  registerPreflight({
    routes: routes as never,
    ctx: ctx as unknown as DshHostContext,
    seam: seamFor(fake.shell),
    runtimeCommands: { opencli: 'opencli' },
    warmReads: () => [],
    ...(desktopBrowser === undefined ? {} : { desktopBrowser }),
  });
  const handler = routes.preflight;
  if (handler === undefined) throw new Error('preflight 路由没接上');
  return { fake, handler, routes };
}

async function settled(handler: (search: URLSearchParams) => Answer): Promise<Answer> {
  const until = Date.now() + 15_000;
  for (;;) {
    const answer = handler(new URLSearchParams(''));
    if (answer.phase === 'ready' || answer.phase === 'failed') return answer;
    if (Date.now() > until) return answer;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe('registerPreflight（把启动体检接上 preflight 路由）', () => {
  it('路由回 { ok: true, ...快照 }；体检那一拍带 ?hard=1 时重来一轮', async () => {
    const { fake, handler } = wire(BROKEN);

    await settled(handler);
    await handler(new URLSearchParams('hard=1'));

    expect(fake.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('★ DIY 模式挂不起来 → 路由那一拍带着 diyGap（客户端据此停在预检页）', async () => {
    const { handler } = wire(BROKEN);
    const answer = await settled(handler);

    expect(answer.ok).toBe(true);
    expect(answer.diyGap?.kind).toBe('broken-row');
    expect(answer.diyGap?.rows).toEqual(['tool-schedule']);
    expect(answer.diyGap?.command).toBeUndefined();
  });

  it('★ 快照带运行时事实：版本与来源都取自宿主给的 dsh 安装锚点', async () => {
    const profileDir = join(HOME, 'profiles', 'workbench');
    const staleDir = join(HOME, 'profiles', 'node_modules', '@deepseek-ai', 'dsh');
    mkdirSync(staleDir, { recursive: true });
    writeFileSync(
      join(staleDir, 'package.json'),
      JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.2.3-alpha.4' }),
      'utf8',
    );
    const runningDir = join(HOME, 'runtime', 'dsh');
    mkdirSync(runningDir, { recursive: true });
    const running = join(runningDir, 'package.json');
    writeFileSync(running, JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.4.1-alpha.1' }), 'utf8');

    const { handler } = wire(BROKEN, profileDir, undefined, running);
    const answer = await settled(handler);

    expect(answer.hostGap).toBeUndefined();
    expect(answer.hostFacts).toMatchObject({ version: '0.4.1-alpha.1', from: running, profileDir });
  });

  it('挂得起来 → 不带 gap（门照常放行）', async () => {
    const { handler } = wire([{ id: 'workbench-diy', name: '工作台 DIY 模式' }]);
    const answer = await settled(handler);

    expect(answer.diyGap).toBeUndefined();
  });

  it('★ profile 是 desktop → 预检带上「可以打开浏览器」与唤醒路由', async () => {
    const observe = vi.fn(async () => undefined);
    const wake = vi.fn(async () => ({ status: 'browser-open' as const, browser: 'chrome' as const }));
    const { handler, routes } = wire(
      [{ id: 'workbench-diy', name: '工作台 DIY 模式' }],
      '/Users/who/.dsh/profiles/desktop',
      { observe, wake },
    );
    const answer = await settled(handler);

    expect(answer.canWakeBrowser).toBe(true);
    expect(observe).toHaveBeenCalledTimes(1);
    const wakeHandler = routes[WAKE_BROWSER_ROUTE];
    expect(wakeHandler).toBeDefined();
    expect(await wakeHandler!(new URLSearchParams(''))).toMatchObject({
      ok: true,
      status: 'browser-open',
      browser: 'chrome',
    });
    expect(wake).toHaveBeenCalledTimes(1);
  });

  it('★ 隔离副本 pin 在但缺 dist/src/main.js → 重新安装，不把 pin 命中误当已完成', async () => {
    const toolchain = join(HOME, 'opencli', 'toolchain');
    const pkg = join(toolchain, 'node_modules', '@jackwener', 'opencli');
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: '@jackwener/opencli', version: OPENCLI_PIN }), 'utf8');
    let installed = false;
    const installInto = (): { stdout: string } => {
      mkdirSync(join(pkg, 'dist', 'src'), { recursive: true });
      writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: '@jackwener/opencli', version: OPENCLI_PIN }), 'utf8');
      writeFileSync(join(pkg, 'dist', 'src', 'main.js'), '', 'utf8');
      installed = true;
      return { stdout: 'added 1 package\n' };
    };
    const fake = createFakeShell((call) => {
      const command = call.command;
      if (command.startsWith("'opencli'") && command.endsWith(' --version')) {
        return installed
          ? { stdout: `${OPENCLI_PIN}\n` }
          : { exitCode: 127, stderr: 'command not found: opencli' };
      }
      if (command.includes('@jackwener/opencli@')) {
        return installInto();
      }
      if (command.includes('doctor')) return { stdout: GOOD_BRIDGE_REPORT };
      if (command.includes('node') && command.endsWith(' --version')) return { stdout: 'v24.21.0\n' };
      if (command.includes('npm') && command.endsWith(' --version')) return { stdout: '10.9.4\n' };
      if (command.includes('pnpm') && command.endsWith(' --version')) return { stdout: '10.32.1\n' };
      return {};
    });
    const processes = createFakeProcesses((options) => {
      const line = [options.file, ...options.args].join(' ');
      if (line.includes('@jackwener/opencli@')) {
        return installInto();
      }
      if (line.includes('--version')) return { stdout: `${OPENCLI_PIN}\n` };
      return {};
    });
    const routes: Record<string, (search: URLSearchParams) => Answer> = {};
    const ctx = {
      get: (name: string) =>
        name === 'agentPresets'
          ? { list: async () => [{ id: 'workbench-diy', name: '工作台 DIY 模式' }] }
          : undefined,
    };
    try {
      registerPreflight({
        routes: routes as never,
        ctx: ctx as unknown as DshHostContext,
        seam: createSeam({
          shell: fake.shell,
          processes: processes.host,
          runtimeRoot: '/tmp/wb-seam-test',
          allowHost: true,
        }),
        runtimeCommands: { opencli: 'opencli' },
        warmReads: () => [],
      });
      const handler = routes.preflight;
      if (handler === undefined) throw new Error('preflight 路由没接上');

      const answer = await settled(handler);

      expect(answer.phase).toBe('ready');
      expect(existsSync(join(pkg, 'dist', 'src', 'main.js'))).toBe(true);
      expect(processes.calls.some((call) => call.args.join(' ').includes('@jackwener/opencli@'))).toBe(true);
    } finally {
      rmSync(join(HOME, 'opencli'), { recursive: true, force: true });
    }
  });

  it('★ 其它 profile（workbench / web）不碰浏览器：没有唤醒路由、也不发 pgrep', async () => {
    const { fake, handler, routes } = wire(
      [{ id: 'workbench-diy', name: '工作台 DIY 模式' }],
      '/Users/who/.dsh/profiles/workbench',
    );
    const answer = await settled(handler);

    expect(answer.canWakeBrowser).toBeUndefined();
    expect(fake.commands().some((line) => /^(pgrep|tasklist)/.test(line))).toBe(false);
    expect(routes[WAKE_BROWSER_ROUTE]).toBeUndefined();
  });
});
