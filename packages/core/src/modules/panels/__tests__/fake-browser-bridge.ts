import type {
  BrowserBridgePort,
  BrowserBridgeRequest,
  BrowserBridgeResult,
  BrowserToolKind,
} from '@dsh-workbench/shared/host-internal/adapters';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import { quoteShellArg } from '@dsh-workbench/shared/host-internal/platform';
import { commandResultOf } from './command-result';

const VERBS: Readonly<Record<BrowserToolKind, readonly string[]>> = {
  state: ['state'],
  html: ['get', 'html'],
  find: ['find'],
  click: ['click'],
  hover: ['hover'],
  type: ['type'],
  fill: ['fill'],
  keys: ['keys'],
  scroll: ['scroll'],
  wait: ['wait'],
  eval: ['eval'],
  screenshot: ['screenshot'],
  network: ['network'],
  dialog: ['dialog'],
};

const ARGS_HELP: Readonly<Record<BrowserToolKind, string>> = {
  state: '--source ax。',
  html: '--selector / --as json / --depth / --children-max / --text-max。',
  find: '--css / --role / --name / --testid / --limit / --text-max。',
  click: '选择器 / --role / --name / --nth。',
  hover: '选择器 / --role / --name。',
  type: '选择器在前，然后是文字。',
  fill: '选择器在前，然后是值。',
  keys: '如 Enter / Meta+K。',
  scroll: 'up|down / --amount。',
  wait: 'selector|text|time|xhr|download + --timeout。',
  eval: '一段 JS（in=card 时可用注入的 root）。',
  screenshot: '文件路径在前，然后 --full-page / --width / --height / --annotate。',
  network: '--since / --until / --detail / --filter / --all / --raw / --follow。',
  dialog: 'accept | dismiss。',
};

function prefixValue(argv: readonly string[], flag: string, card: string): string[] {
  const at = argv.indexOf(flag);
  if (at !== -1) {
    const value = argv[at + 1];
    if (value === undefined || value.startsWith('-')) return [...argv.slice(0, at + 1), card, ...argv.slice(at + 1)];
    return [...argv.slice(0, at + 1), `${card} ${value}`, ...argv.slice(at + 2)];
  }
  const joined = `${flag}=`;
  const eq = argv.findIndex((one) => one.startsWith(joined));
  if (eq !== -1) {
    return argv.map((one, index) => (index === eq ? `${joined}${card} ${one.slice(joined.length)}` : one));
  }
  return [...argv, flag, card];
}

function prefixPositional(argv: readonly string[], at: number, card: string, onlyWhenFirst?: string): string[] {
  if (onlyWhenFirst !== undefined && argv[0] !== onlyWhenFirst) return [...argv];
  const value = argv[at];
  if (value === undefined || value.startsWith('-')) return [...argv];
  return [...argv.slice(0, at), `${card} ${value}`, ...argv.slice(at + 1)];
}

function withCard(kind: BrowserToolKind, args: readonly string[], card: string): readonly string[] {
  if (kind === 'html') return prefixValue(args, '--selector', card);
  if (kind === 'find') return prefixValue(args, '--css', card);
  if (kind === 'click' || kind === 'hover' || kind === 'type' || kind === 'fill') return prefixPositional(args, 0, card);
  if (kind === 'wait') return prefixPositional(args, 1, card, 'selector');
  return [...args];
}

function argvOf(request: BrowserBridgeRequest): { readonly argv: readonly string[]; readonly verb?: string; readonly args?: readonly string[] } {
  const { op, session, window, tab } = request;
  const tail = ['--window', window];
  const tabs = tab === undefined || tab === '' ? [] : ['--tab', tab];
  if (op.kind === 'bind') return { argv: ['browser', session, 'bind', ...tail] };
  if (op.kind === 'eval') return { argv: ['browser', session, 'eval', ...tabs, op.script, ...tail] };
  if (op.kind === 'open') {
    const verb = op.newTab === true ? ['tab', 'new'] : ['open'];
    return { argv: ['browser', session, ...verb, op.url, ...tail] };
  }
  if (op.kind === 'url') return { argv: ['browser', session, 'get', 'url', ...tail] };
  if (op.kind === 'tabs') return { argv: ['browser', session, 'tab', 'list', ...tail] };
  if (op.kind === 'close-tab') return { argv: ['browser', session, 'tab', 'close', op.tab, ...tail] };
  if (op.kind === 'close') return { argv: ['browser', session, 'close', ...tail] };
  if (op.kind === 'network-watch') return { argv: ['browser', session, 'network', '--follow', '--all', ...tail] };
  if (op.kind === 'network-read') return { argv: ['browser', session, 'network', '--all', '--raw', ...tail] };
  const verb = VERBS[op.tool];
  let args = op.card === undefined ? [...op.args] : withCard(op.tool, op.args, op.card);
  if (op.tool === 'screenshot' && op.file !== undefined) args = [op.file, ...args];
  return { argv: ['browser', session, ...verb, ...args, ...tabs, ...tail], verb: verb.join(' '), args };
}

export function fakeBrowserBridgeOf(seam: Seam | undefined, command = 'opencli'): BrowserBridgePort {
  return {
    tools: () => (Object.keys(VERBS) as BrowserToolKind[]).map((kind) => ({ kind, argsHelp: ARGS_HELP[kind] })),
    async run(request): Promise<BrowserBridgeResult> {
      if (seam === undefined) throw new Error('测试夹具没有执行缝，无法驱动浏览器');
      const built = argvOf(request);
      const text = [command, ...built.argv].map(quoteShellArg).join(' ');
      const result = await seam.run({
        command: text,
        intent: request.intent,
        timeoutMs: request.timeoutMs,
        env: { OPENCLI_WINDOW: request.window },
        ...(request.signal === undefined ? {} : { signal: request.signal }),
      });
      return {
        ok: result.exitCode === 0 && !result.timedOut,
        stdout: result.stdout.trim(),
        stderr: result.stderr.trim(),
        exitCode: result.exitCode,
        timedOut: result.timedOut,
        truncated: result.truncated,
        ...(result.aborted ? { aborted: true } : {}),
        value: commandResultOf(result.stdout),
        ...(built.verb === undefined ? {} : { verb: built.verb }),
        ...(built.args === undefined ? {} : { args: built.args }),
      };
    },
  };
}

export function fakeBrowserWire(seam: Seam, command = 'opencli'): { readonly bridge: BrowserBridgePort } {
  return { bridge: fakeBrowserBridgeOf(seam, command) };
}

export function fakeBrowserBridgeFor(ctx: DshHostContext): BrowserBridgePort {
  const seam = ctx.get('workbenchSeam') as Seam | undefined;
  return fakeBrowserBridgeOf(seam, 'opencli');
}
