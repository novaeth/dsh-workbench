import { seamOf, type DshHostContext } from '@dsh-workbench/shared/host';
import type {
  BrowserBridgePort,
  BrowserBridgeRequest,
  BrowserToolFace,
  BrowserToolKind,
} from '@dsh-workbench/shared/host';
import { backgroundLine, opencliCommandOf, opencliResultOf, opencliRuntimeOf, sessionDialectOf } from '../cli/index.js';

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
  state: 'opencli browser state：--source ax。',
  html: 'opencli browser get html：--selector / --as json / --depth / --children-max / --text-max。',
  find: 'opencli browser find：--css / --role / --name / --testid / --limit / --text-max。',
  click: 'opencli browser click：选择器 / --role / --name / --nth。',
  hover: 'opencli browser hover：选择器 / --role / --name。',
  type: 'opencli browser type：选择器在前，然后是文字。',
  fill: 'opencli browser fill：选择器在前，然后是值。',
  keys: 'opencli browser keys：如 Enter / Meta+K。',
  scroll: 'opencli browser scroll：up|down / --amount。',
  wait: 'opencli browser wait：selector|text|time|xhr|download + --timeout。',
  eval: 'opencli browser eval：一段 JS（in=card 时可用注入的 root）。',
  screenshot: 'opencli browser screenshot：文件路径在前，然后 --full-page / --width / --height / --annotate。',
  network: 'opencli browser network：--since / --until / --detail / --filter / --all / --raw / --follow。',
  dialog: 'opencli browser dialog：accept | dismiss。',
};

export const OPENCLI_BRAND_ICON = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="opencli-mark" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#00e5a0"/><stop offset="50%" stop-color="#00b4d8"/><stop offset="100%" stop-color="#7b61ff"/></linearGradient></defs><rect width="64" height="64" rx="14" fill="#0a0a0f"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-family="monospace" font-weight="700" font-size="28" fill="url(#opencli-mark)">&gt;_</text></svg>',
)}`;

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

function prefixPositional(
  argv: readonly string[],
  at: number,
  card: string,
  onlyWhenFirst?: string,
): string[] {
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

function toolArgsOf(
  kind: BrowserToolKind,
  args: readonly string[],
  card?: string,
  file?: string,
): readonly string[] {
  let out = card === undefined ? [...args] : withCard(kind, args, card);
  if (kind === 'screenshot' && file !== undefined) out = [file, ...out];
  return out;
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
  const args = toolArgsOf(op.tool, op.args, op.card, op.file);
  return {
    argv: ['browser', session, ...verb, ...args, ...tabs, ...tail],
    verb: verb.join(' '),
    args,
  };
}

export function opencliBrowserBridge(ctx: DshHostContext): BrowserBridgePort {
  const seam = seamOf(ctx);
  return {
    tools: (): readonly BrowserToolFace[] =>
      (Object.keys(VERBS) as BrowserToolKind[]).map((kind) => ({ kind, argsHelp: ARGS_HELP[kind] })),
    async run(request) {
      if (seam === undefined) throw new Error('本机没有 shell 服务，无法驱动浏览器');
      const built = argvOf(request);
      const command = opencliCommandOf(ctx).command;
      const dialect = sessionDialectOf(opencliRuntimeOf(ctx).report.cli);
      const result = await seam.run({
        command: backgroundLine(command, built.argv, { dialect }),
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
        value: opencliResultOf(result.stdout),
        ...(built.verb === undefined ? {} : { verb: built.verb }),
        ...(built.args === undefined ? {} : { args: built.args }),
      };
    },
  };
}
