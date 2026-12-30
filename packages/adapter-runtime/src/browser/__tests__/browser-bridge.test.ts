import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BROWSER_TOOL_KINDS } from '@dsh-workbench/shared/host-internal/adapters';
import { WORKBENCH_SEAM, createSeam, productWrite } from '@dsh-workbench/shared/host-internal/seam';
import type {
  BrowserBridgeOp,
  BrowserBridgeRequest,
  BrowserToolKind,
} from '@dsh-workbench/shared/host-internal/adapters';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import { opencliBrowserBridge } from '../browser-bridge.js';

const CARD = '#wb-card-demo .wb-card';

interface Step {
  readonly stdout?: string;
  readonly stderr?: string;
  readonly exitCode?: number | null;
  readonly timedOut?: boolean;
}

function bridgeOf(plan: readonly Step[] = [{}]) {
  const calls: Array<{ command: string; env?: Readonly<Record<string, string>>; timeoutMs?: number }> = [];
  let index = 0;
  const shell = {
    resolve(request: { command: string; env?: Readonly<Record<string, string>>; timeoutMs?: number }) {
      calls.push(request);
      return request;
    },
    async execute() {
      const step = plan[Math.min(index, plan.length - 1)] ?? {};
      index += 1;
      return {
        result: async () => ({
          exitCode: step.exitCode ?? 0,
          timedOut: step.timedOut ?? false,
          aborted: false,
          stdout: { text: step.stdout ?? '', truncated: false },
          stderr: { text: step.stderr ?? '', truncated: false },
        }),
      };
    },
  };
  const seam = createSeam({ shell: shell as never, runtimeRoot: '/tmp/wb-seam-bridge-test' });
  const ctx = { get: (key: string) => (key === WORKBENCH_SEAM ? seam : undefined) } as unknown as DshHostContext;
  return { calls, bridge: opencliBrowserBridge(ctx) };
}

const callOf = (op: BrowserBridgeOp, extra: Partial<BrowserBridgeRequest> = {}): BrowserBridgeRequest => ({
  op,
  session: 'workbench',
  window: 'background',
  timeoutMs: 1234,
  intent: productWrite(),
  ...extra,
});

async function lineOf(op: BrowserBridgeOp, extra: Partial<BrowserBridgeRequest> = {}): Promise<string> {
  const { bridge, calls } = bridgeOf();
  await bridge.run(callOf(op, extra));
  return calls[0]?.command ?? '';
}

async function toolOf(
  tool: BrowserToolKind,
  args: readonly string[],
  extra: { readonly card?: string; readonly file?: string } = {},
) {
  const { bridge, calls } = bridgeOf();
  const result = await bridge.run(callOf({ kind: 'tool', tool, args, ...extra }));
  return { result, line: calls[0]?.command ?? '' };
}

function fakeRuntimeBin(version: string): { readonly bin: string; readonly home: string } {
  const home = mkdtempSync(join(tmpdir(), 'wb-opencli-bridge-'));
  const dir = join(home, 'node_modules', '@jackwener', 'opencli');
  mkdirSync(join(dir, 'bin'), { recursive: true });
  const bin = join(dir, 'bin', 'opencli');
  writeFileSync(bin, '', 'utf8');
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@jackwener/opencli', version }), 'utf8');
  return { bin, home };
}

beforeEach(() => {
  vi.stubEnv('DSH_WORKBENCH_OPENCLI', 'opencli');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('浏览器桥：工具面', () => {
  it('★★ tools() 覆盖全部 14 种语义工具，每种都有参数说明', () => {
    const { bridge } = bridgeOf();
    const faces = bridge.tools();

    expect([...faces.map((one) => one.kind)].sort()).toEqual([...BROWSER_TOOL_KINDS].sort());
    for (const face of faces) {
      expect(face.argsHelp, face.kind).toContain('opencli browser');
      expect(face.argsHelp.trim(), face.kind).not.toBe('');
    }
  });

  it('★★ 14 把工具各有自己的动词，state 与 get html 等写法不漏', async () => {
    const verbs: ReadonlyArray<readonly [BrowserToolKind, string]> = [
      ['state', 'state'],
      ['html', 'get html'],
      ['find', 'find'],
      ['click', 'click'],
      ['hover', 'hover'],
      ['type', 'type'],
      ['fill', 'fill'],
      ['keys', 'keys'],
      ['scroll', 'scroll'],
      ['wait', 'wait'],
      ['eval', 'eval'],
      ['screenshot', 'screenshot'],
      ['network', 'network'],
      ['dialog', 'dialog'],
    ];

    for (const [kind, verb] of verbs) {
      const { result, line } = await toolOf(kind, []);
      expect(line, kind).toContain(`'${verb.replaceAll(' ', `' '`)}'`);
      expect(line, kind).toContain("'--window' 'background'");
      expect(result.verb, kind).toBe(verb);
      expect(result.args, kind).toEqual([]);
    }
  });
});

describe('浏览器桥：语义操作', () => {
  it('★★ 会话方言按运行时版本：2.x 走 --session，1.x 退回位置参数', async () => {
    const modern = fakeRuntimeBin('2.2.0');
    const older = fakeRuntimeBin('1.8.8');
    try {
      vi.stubEnv('DSH_WORKBENCH_OPENCLI', modern.bin);
      expect(await lineOf({ kind: 'bind' })).toContain("'browser' '--session' 'workbench' 'bind'");

      vi.stubEnv('DSH_WORKBENCH_OPENCLI', older.bin);
      const oldLine = await lineOf({ kind: 'bind' });
      expect(oldLine).toContain("'browser' 'workbench' 'bind'");
      expect(oldLine).not.toContain("'--session'");
    } finally {
      rmSync(modern.home, { recursive: true, force: true });
      rmSync(older.home, { recursive: true, force: true });
    }
  });

  it('★★ 绑定、开页、当前地址、标签列表、关标签、关会话、网络观察的动词与尾巴', async () => {
    expect(await lineOf({ kind: 'bind' })).toContain("'bind' '--window' 'background'");
    expect(await lineOf({ kind: 'open', url: 'https://x.test/a' })).toContain(
      "'open' 'https://x.test/a' '--window' 'background'",
    );
    expect(await lineOf({ kind: 'open', url: 'https://x.test/a', newTab: true })).toContain(
      "'tab' 'new' 'https://x.test/a' '--window' 'background'",
    );
    expect(await lineOf({ kind: 'url' })).toContain("'get' 'url' '--window' 'background'");
    expect(await lineOf({ kind: 'tabs' })).toContain("'tab' 'list' '--window' 'background'");
    expect(await lineOf({ kind: 'close-tab', tab: 'p7' })).toContain(
      "'tab' 'close' 'p7' '--window' 'background'",
    );
    expect(await lineOf({ kind: 'close' })).toContain("'close' '--window' 'background'");
    expect(await lineOf({ kind: 'network-watch' })).toContain("'network' '--follow' '--all'");
    expect(await lineOf({ kind: 'network-read' })).toContain("'network' '--all' '--raw'");
  });

  it('★★ eval：tab 在脚本之前；tool：tab 在参数之后；窗口走 --window 并带 env', async () => {
    const evalLine = await lineOf({ kind: 'eval', script: '1+1' }, { tab: 'p3', window: 'foreground' });
    expect(evalLine).toContain("'eval' '--tab' 'p3' '1+1' '--window' 'foreground'");
    expect(evalLine).toContain("'--session' 'workbench'");

    const { bridge, calls } = bridgeOf();
    await bridge.run(
      callOf({ kind: 'tool', tool: 'click', args: ['.go'] }, { tab: 'p3', window: 'foreground' }),
    );
    const clickLine = calls[0]?.command ?? '';
    expect(clickLine).toContain("'click' '.go' '--tab' 'p3' '--window' 'foreground'");
    expect(calls[0]?.env).toMatchObject({ OPENCLI_WINDOW: 'foreground' });
  });
});

describe('浏览器桥：卡片作用域与截图文件', () => {
  it('★★ flag 目标：给了就改值，没给就补一对；等号式加在等号右边', async () => {
    expect((await toolOf('html', ['--selector', '.open'], { card: CARD })).result.args).toEqual([
      '--selector',
      `${CARD} .open`,
    ]);
    expect((await toolOf('html', [], { card: CARD })).result.args).toEqual(['--selector', CARD]);
    expect((await toolOf('find', ['--css', '.open'], { card: CARD })).result.args).toEqual([
      '--css',
      `${CARD} .open`,
    ]);
    expect((await toolOf('find', ['--limit', '5'], { card: CARD })).result.args).toEqual([
      '--limit',
      '5',
      '--css',
      CARD,
    ]);
    expect((await toolOf('find', ['--css=.open'], { card: CARD })).result.args).toEqual([
      `--css=${CARD} .open`,
    ]);
    expect((await toolOf('find', ['--limit=5'], { card: CARD })).result.args).toEqual([
      '--limit=5',
      '--css',
      CARD,
    ]);
    expect((await toolOf('html', ['--selector=.open', '--as', 'json'], { card: CARD })).result.args).toEqual([
      `--selector=${CARD} .open`,
      '--as',
      'json',
    ]);
  });

  it('★★ 位置目标：click / hover / type / fill 是第 0 位；wait 只在第一个词是 selector 时', async () => {
    for (const tool of ['click', 'hover', 'type', 'fill'] as const) {
      const { result, line } = await toolOf(tool, ['.open', 'text'], { card: CARD });
      expect(result.args, tool).toEqual([`${CARD} .open`, 'text']);
      expect(line, tool).toContain(`'${tool}' '${CARD} .open' 'text'`);
    }
    expect((await toolOf('wait', ['selector', '.open'], { card: CARD })).result.args).toEqual([
      'selector',
      `${CARD} .open`,
    ]);
    expect((await toolOf('wait', ['text', '.open'], { card: CARD })).result.args).toEqual(['text', '.open']);
  });

  it('★ 不吃卡片的工具原样转发；截图文件放在参数最前', async () => {
    expect((await toolOf('keys', ['Enter'], { card: CARD })).result.args).toEqual(['Enter']);
    expect((await toolOf('eval', ['return 1'], { card: CARD })).result.args).toEqual(['return 1']);
    expect((await toolOf('scroll', ['down'], { card: CARD })).result.args).toEqual(['down']);
    expect((await toolOf('screenshot', ['--full-page'], { file: '/tmp/shot.png' })).result.args).toEqual([
      '/tmp/shot.png',
      '--full-page',
    ]);
  });
});

describe('浏览器桥：结果与失败', () => {
  it('★★ 信封拆掉 data 一层；stdout / stderr 去空白，ok / exitCode / timeout 如实跟着回', async () => {
    const { bridge, calls } = bridgeOf([
      { stdout: ' {"ok":true,"data":"{\\"n\\":2}"} ' },
      { stdout: '{"ok":false,"error":{"code":"X","message":"boom"}}', stderr: ' boom ', exitCode: 1 },
      { timedOut: true },
    ]);

    const ok = await bridge.run(callOf({ kind: 'bind' }, { timeoutMs: 77 }));
    expect(ok.ok).toBe(true);
    expect(ok.value).toEqual({ n: 2 });
    expect(ok.stdout).toBe('{"ok":true,"data":"{\\"n\\":2}"}');
    expect(calls[0]?.timeoutMs).toBe(77);
    expect(calls[0]?.env).toMatchObject({ OPENCLI_WINDOW: 'background' });

    const failed = await bridge.run(callOf({ kind: 'url' }));
    expect(failed.ok).toBe(false);
    expect(failed.exitCode).toBe(1);
    expect(failed.stderr).toBe('boom');
    expect(failed.value).toEqual({ code: 'X', message: 'boom' });

    const timed = await bridge.run(callOf({ kind: 'tabs' }));
    expect(timed.ok).toBe(false);
    expect(timed.timedOut).toBe(true);
  });

  it('★ 没有 shell 服务时拒绝跑，不假装能开窗', async () => {
    const bridge = opencliBrowserBridge({ get: () => undefined } as unknown as DshHostContext);
    await expect(bridge.run(callOf({ kind: 'bind' }))).rejects.toThrow('本机没有 shell 服务');
  });
});
