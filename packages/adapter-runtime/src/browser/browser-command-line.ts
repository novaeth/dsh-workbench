import { evalScriptArgOf } from '@dsh-workbench/shared/host-internal/platform';
import type {
  BrowserBridgeRequest,
  BrowserToolFace,
  BrowserToolKind,
} from '@dsh-workbench/shared/host-internal/adapters';
import {
  backgroundLine,
  OPENCLI_CONNECT_ENV,
  OPENCLI_WINDOW_ENV,
  type SessionDialect,
} from '../cli/index.js';

export interface BrowserCommandLine {
  readonly argv: readonly string[];
  readonly line: string;
  readonly env: Readonly<Record<string, string>>;
}

export interface BrowserSemanticLine extends BrowserCommandLine {
  readonly verb?: string | undefined;
  readonly args?: readonly string[] | undefined;
}

export type BrowserSessionCommand =
  | { readonly kind: 'eval'; readonly script: string }
  | { readonly kind: 'find'; readonly css: string; readonly limit: number; readonly textMax: number }
  | { readonly kind: 'open'; readonly url: string }
  | { readonly kind: 'url' };

export interface BrowserSemanticLineOptions {
  readonly command: string;
  readonly dialect?: SessionDialect | undefined;
}

export interface BrowserSessionLineOptions {
  readonly command: string;
  readonly session: string;
  readonly dialect?: SessionDialect | undefined;
  readonly platform?: NodeJS.Platform | undefined;
}

const TOOLS: Readonly<
  Record<BrowserToolKind, { readonly verb: readonly string[]; readonly argsHelp: string }>
> = {
  state: {
    verb: ['state'],
    argsHelp: 'opencli browser state：--source ax。',
  },
  html: {
    verb: ['get', 'html'],
    argsHelp: 'opencli browser get html：--selector / --as json / --depth / --children-max / --text-max。',
  },
  find: {
    verb: ['find'],
    argsHelp: 'opencli browser find：--css / --role / --name / --testid / --limit / --text-max。',
  },
  click: {
    verb: ['click'],
    argsHelp: 'opencli browser click：选择器 / --role / --name / --nth。',
  },
  hover: {
    verb: ['hover'],
    argsHelp: 'opencli browser hover：选择器 / --role / --name。',
  },
  type: {
    verb: ['type'],
    argsHelp: 'opencli browser type：选择器在前，然后是文字。',
  },
  fill: {
    verb: ['fill'],
    argsHelp: 'opencli browser fill：选择器在前，然后是值。',
  },
  keys: {
    verb: ['keys'],
    argsHelp: 'opencli browser keys：如 Enter / Meta+K。',
  },
  scroll: {
    verb: ['scroll'],
    argsHelp: 'opencli browser scroll：up|down / --amount。',
  },
  wait: {
    verb: ['wait'],
    argsHelp: 'opencli browser wait：selector|text|time|xhr|download + --timeout。',
  },
  eval: {
    verb: ['eval'],
    argsHelp: 'opencli browser eval：一段 JS（in=card 时可用注入的 root）。',
  },
  screenshot: {
    verb: ['screenshot'],
    argsHelp: 'opencli browser screenshot：文件路径在前，然后 --full-page / --width / --height / --annotate。',
  },
  network: {
    verb: ['network'],
    argsHelp: 'opencli browser network：--since / --until / --detail / --filter / --all / --raw / --follow。',
  },
  dialog: {
    verb: ['dialog'],
    argsHelp: 'opencli browser dialog：accept | dismiss。',
  },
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

function semanticArgvOf(request: BrowserBridgeRequest): {
  readonly argv: readonly string[];
  readonly verb?: string;
  readonly args?: readonly string[];
} {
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
  const verb = TOOLS[op.tool].verb;
  const args = toolArgsOf(op.tool, op.args, op.card, op.file);
  return {
    argv: ['browser', session, ...verb, ...args, ...tabs, ...tail],
    verb: verb.join(' '),
    args,
  };
}

function sessionArgvOf(
  command: BrowserSessionCommand,
  session: string,
  platform: NodeJS.Platform | undefined,
): readonly string[] {
  if (command.kind === 'eval') {
    return ['browser', session, 'eval', evalScriptArgOf(command.script, platform), '--window', 'background'];
  }
  if (command.kind === 'find') {
    return [
      'browser',
      session,
      'find',
      '--css',
      command.css,
      '--limit',
      String(command.limit),
      '--text-max',
      String(command.textMax),
      '--window',
      'background',
    ];
  }
  if (command.kind === 'open') {
    return ['browser', session, 'open', command.url, '--window', 'background'];
  }
  return ['browser', session, 'get', 'url', '--window', 'background'];
}

export function browserSemanticLineOf(
  request: BrowserBridgeRequest,
  options: BrowserSemanticLineOptions,
): BrowserSemanticLine {
  const built = semanticArgvOf(request);
  const out: {
    argv: readonly string[];
    line: string;
    env: Readonly<Record<string, string>>;
    verb?: string | undefined;
    args?: readonly string[] | undefined;
  } = {
    argv: built.argv,
    line: backgroundLine(options.command, built.argv, {
      ...(options.dialect === undefined ? {} : { dialect: options.dialect }),
    }),
    env: { OPENCLI_WINDOW: request.window },
  };
  if (built.verb !== undefined) out.verb = built.verb;
  if (built.args !== undefined) out.args = built.args;
  return out;
}

export function browserSessionLineOf(
  command: BrowserSessionCommand,
  options: BrowserSessionLineOptions,
): BrowserCommandLine {
  const argv = sessionArgvOf(command, options.session, options.platform);
  return {
    argv,
    line: backgroundLine(options.command, argv, {
      ...(options.dialect === undefined ? {} : { dialect: options.dialect }),
      ...(options.platform === undefined ? {} : { platform: options.platform }),
    }),
    env: { ...OPENCLI_WINDOW_ENV, ...OPENCLI_CONNECT_ENV },
  };
}

export function browserToolFacesOf(): readonly BrowserToolFace[] {
  return (Object.keys(TOOLS) as BrowserToolKind[]).map((kind) => ({
    kind,
    argsHelp: TOOLS[kind].argsHelp,
  }));
}
