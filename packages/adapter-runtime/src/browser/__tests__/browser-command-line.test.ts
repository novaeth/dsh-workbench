import { describe, expect, it } from 'vitest';
import { productWrite } from '@dsh-workbench/shared/host-internal/seam';
import type {
  BrowserBridgeOp,
  BrowserBridgeRequest,
  BrowserToolKind,
} from '@dsh-workbench/shared/host-internal/adapters';
import { browserSemanticLineOf, browserSessionLineOf, browserToolFacesOf } from '../browser-command-line.js';

const CARD = '#wb-card-demo .wb-card';
const OPTIONS = { command: '/usr/bin/opencli', dialect: 'flag' } as const;

function requestOf(op: BrowserBridgeOp, extra: Partial<BrowserBridgeRequest> = {}): BrowserBridgeRequest {
  return { op, session: 'workbench', window: 'background', timeoutMs: 1234, intent: productWrite(), ...extra };
}

const TOOL_FACES: ReadonlyArray<readonly [BrowserToolKind, string]> = [
  ['state', 'opencli browser state：--source ax。'],
  ['html', 'opencli browser get html：--selector / --as json / --depth / --children-max / --text-max。'],
  ['find', 'opencli browser find：--css / --role / --name / --testid / --limit / --text-max。'],
  ['click', 'opencli browser click：选择器 / --role / --name / --nth。'],
  ['hover', 'opencli browser hover：选择器 / --role / --name。'],
  ['type', 'opencli browser type：选择器在前，然后是文字。'],
  ['fill', 'opencli browser fill：选择器在前，然后是值。'],
  ['keys', 'opencli browser keys：如 Enter / Meta+K。'],
  ['scroll', 'opencli browser scroll：up|down / --amount。'],
  ['wait', 'opencli browser wait：selector|text|time|xhr|download + --timeout。'],
  ['eval', 'opencli browser eval：一段 JS（in=card 时可用注入的 root）。'],
  ['screenshot', 'opencli browser screenshot：文件路径在前，然后 --full-page / --width / --height / --annotate。'],
  ['network', 'opencli browser network：--since / --until / --detail / --filter / --all / --raw / --follow。'],
  ['dialog', 'opencli browser dialog：accept | dismiss。'],
];

const TOOL_VERBS: ReadonlyArray<readonly [BrowserToolKind, string, readonly string[]]> = [
  ['state', 'state', ['state']],
  ['html', 'get html', ['get', 'html']],
  ['find', 'find', ['find']],
  ['click', 'click', ['click']],
  ['hover', 'hover', ['hover']],
  ['type', 'type', ['type']],
  ['fill', 'fill', ['fill']],
  ['keys', 'keys', ['keys']],
  ['scroll', 'scroll', ['scroll']],
  ['wait', 'wait', ['wait']],
  ['eval', 'eval', ['eval']],
  ['screenshot', 'screenshot', ['screenshot']],
  ['network', 'network', ['network']],
  ['dialog', 'dialog', ['dialog']],
];

function lineText(argv: readonly string[]): string {
  return [`'/usr/bin/opencli'`, ...argv.map((one) => `'${one}'`)].join(' ');
}

describe('browser-command-line · 工具面', () => {
  it('★★ 14 个工具的描述符按固定顺序给出，动词与 argsHelp 不变', () => {
    expect(browserToolFacesOf()).toEqual(TOOL_FACES.map(([kind, argsHelp]) => ({ kind, argsHelp })));
  });

  it('★★ 14 把工具的动词与完整命令串逐字节不变', () => {
    for (const [kind, verb, verbArgv] of TOOL_VERBS) {
      const built = browserSemanticLineOf(requestOf({ kind: 'tool', tool: kind, args: [] }), OPTIONS);
      const argv = ['browser', 'workbench', ...verbArgv, '--window', 'background'];
      expect(built.argv, kind).toEqual(argv);
      expect(built.line, kind).toBe(
        lineText(['browser', '--session', 'workbench', ...verbArgv, '--window', 'background']),
      );
      expect(built.verb, kind).toBe(verb);
      expect(built.args, kind).toEqual([]);
      expect(built.env, kind).toEqual({ OPENCLI_WINDOW: 'background' });
    }
  });
});

describe('browser-command-line · 语义操作', () => {
  const ops: ReadonlyArray<readonly [string, BrowserBridgeOp, readonly string[]]> = [
    ['bind', { kind: 'bind' }, ['browser', 'workbench', 'bind', '--window', 'background']],
    ['eval', { kind: 'eval', script: '1+1' }, ['browser', 'workbench', 'eval', '1+1', '--window', 'background']],
    ['open', { kind: 'open', url: 'https://x.test/a' }, ['browser', 'workbench', 'open', 'https://x.test/a', '--window', 'background']],
    ['open new tab', { kind: 'open', url: 'https://x.test/a', newTab: true }, ['browser', 'workbench', 'tab', 'new', 'https://x.test/a', '--window', 'background']],
    ['url', { kind: 'url' }, ['browser', 'workbench', 'get', 'url', '--window', 'background']],
    ['tabs', { kind: 'tabs' }, ['browser', 'workbench', 'tab', 'list', '--window', 'background']],
    ['close-tab', { kind: 'close-tab', tab: 'p7' }, ['browser', 'workbench', 'tab', 'close', 'p7', '--window', 'background']],
    ['close', { kind: 'close' }, ['browser', 'workbench', 'close', '--window', 'background']],
    ['network-watch', { kind: 'network-watch' }, ['browser', 'workbench', 'network', '--follow', '--all', '--window', 'background']],
    ['network-read', { kind: 'network-read' }, ['browser', 'workbench', 'network', '--all', '--raw', '--window', 'background']],
  ];

  it('★★ 每个语义操作的 argv 与完整命令串逐字节不变', () => {
    for (const [label, op, argv] of ops) {
      const built = browserSemanticLineOf(requestOf(op), OPTIONS);
      expect(built.argv, label).toEqual(argv);
      expect(built.line, label).toBe(lineText(['browser', '--session', 'workbench', ...argv.slice(2)]));
      expect(built.verb, label).toBeUndefined();
      expect(built.args, label).toBeUndefined();
    }
  });

  it('★★ eval 的 tab 在脚本之前；tool 的 tab 在参数之后；窗口走 --window 与 env', () => {
    const evalLine = browserSemanticLineOf(
      requestOf({ kind: 'eval', script: '1+1' }, { tab: 'p3', window: 'foreground' }),
      OPTIONS,
    );
    const evalArgv = ['browser', 'workbench', 'eval', '--tab', 'p3', '1+1', '--window', 'foreground'];
    expect(evalLine.argv).toEqual(evalArgv);
    expect(evalLine.line).toBe(
      lineText(['browser', '--session', 'workbench', 'eval', '--tab', 'p3', '1+1', '--window', 'foreground']),
    );
    expect(evalLine.env).toEqual({ OPENCLI_WINDOW: 'foreground' });

    const clickLine = browserSemanticLineOf(
      requestOf({ kind: 'tool', tool: 'click', args: ['.go'] }, { tab: 'p3', window: 'foreground' }),
      OPTIONS,
    );
    const clickArgv = ['browser', 'workbench', 'click', '.go', '--tab', 'p3', '--window', 'foreground'];
    expect(clickLine.argv).toEqual(clickArgv);
    expect(clickLine.line).toBe(
      lineText(['browser', '--session', 'workbench', 'click', '.go', '--tab', 'p3', '--window', 'foreground']),
    );
    expect(clickLine.verb).toBe('click');
    expect(clickLine.args).toEqual(['.go']);
  });

  it('★★ 位置方言：会话走位置参数，--tab 连同值一起拿掉', () => {
    const built = browserSemanticLineOf(
      requestOf({ kind: 'eval', script: '1+1' }, { tab: 'p3', window: 'foreground' }),
      { command: '/usr/bin/opencli', dialect: 'positional' },
    );
    expect(built.argv).toEqual(['browser', 'workbench', 'eval', '--tab', 'p3', '1+1', '--window', 'foreground']);
    expect(built.line).toBe(lineText(['browser', 'workbench', 'eval', '1+1', '--window', 'foreground']));
  });

  it('★ 卡片作用域与截图文件仍进入 args 与 argv', () => {
    const html = browserSemanticLineOf(
      requestOf({ kind: 'tool', tool: 'html', args: ['--selector', '.open'], card: CARD }),
      OPTIONS,
    );
    expect(html.args).toEqual(['--selector', `${CARD} .open`]);
    const shot = browserSemanticLineOf(
      requestOf({ kind: 'tool', tool: 'screenshot', args: ['--full-page'], file: '/tmp/shot.png' }),
      OPTIONS,
    );
    expect(shot.args).toEqual(['/tmp/shot.png', '--full-page']);
  });
});

describe('browser-command-line · 会话命令', () => {
  const sessionOptions = {
    command: '/usr/bin/opencli',
    session: 'workbench-read',
    dialect: 'flag',
    platform: 'linux',
  } as const;
  const sessionEnv = { OPENCLI_WINDOW: 'background', OPENCLI_BROWSER_CONNECT_TIMEOUT: '10' };

  const commands: ReadonlyArray<readonly [string, Parameters<typeof browserSessionLineOf>[0], readonly string[]]> = [
    ['eval', { kind: 'eval', script: 'return 1' }, ['browser', 'workbench-read', 'eval', 'return 1', '--window', 'background']],
    ['find', { kind: 'find', css: 'table tr', limit: 50, textMax: 200 }, ['browser', 'workbench-read', 'find', '--css', 'table tr', '--limit', '50', '--text-max', '200', '--window', 'background']],
    ['open', { kind: 'open', url: 'https://example.test/wallet' }, ['browser', 'workbench-read', 'open', 'https://example.test/wallet', '--window', 'background']],
    ['url', { kind: 'url' }, ['browser', 'workbench-read', 'get', 'url', '--window', 'background']],
  ];

  it('★★ 四条会话命令的 argv、完整命令串与 env 逐字节不变', () => {
    for (const [label, command, argv] of commands) {
      const built = browserSessionLineOf(command, sessionOptions);
      const flagArgv = ['browser', '--session', 'workbench-read', ...argv.slice(2)];
      expect(built.argv, label).toEqual(argv);
      expect(built.line, label).toBe(lineText(flagArgv));
      expect(built.env, label).toEqual(sessionEnv);
    }
  });

  it('★★ eval 脚本走平台编码：win32 包成 base64 表达式', () => {
    const built = browserSessionLineOf(
      { kind: 'eval', script: '1+1' },
      { command: '/usr/bin/opencli', session: 'workbench-read', dialect: 'flag', platform: 'win32' },
    );
    const packed =
      "(async () => { const value = eval(new TextDecoder().decode(Uint8Array.from(atob('MSsx'), (one) => one.charCodeAt(0)))); return typeof value === 'function' ? value() : value; })()";
    expect(built.argv).toEqual(['browser', 'workbench-read', 'eval', packed, '--window', 'background']);
    expect(built.line).toContain("atob(''MSsx'')");
    expect(built.line).not.toContain('"');
  });

  it('★★ 位置方言：会话走位置参数', () => {
    const built = browserSessionLineOf(
      { kind: 'eval', script: 'return 1' },
      { command: '/usr/bin/opencli', session: 'workbench-read', dialect: 'positional', platform: 'linux' },
    );
    expect(built.argv).toEqual(['browser', 'workbench-read', 'eval', 'return 1', '--window', 'background']);
    expect(built.line).toBe(lineText(['browser', 'workbench-read', 'eval', 'return 1', '--window', 'background']));
  });
});
