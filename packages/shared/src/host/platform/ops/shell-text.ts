import type { HostOs } from '../../../contract/protocol/platform.js';
import { hostOsOf } from '../facts.js';


export type ShellKind = 'posix' | 'pwsh';


export function shellKindOf(platform?: NodeJS.Platform | HostOs): ShellKind {
  return hostOsOf(platform) === 'win32' ? 'pwsh' : 'posix';
}


export function cmdNameOf(name: string, platform?: NodeJS.Platform | HostOs): string {
  return hostOsOf(platform) === 'win32' ? `${name}.cmd` : name;
}


export function quoteShellArgFor(value: unknown, platform?: NodeJS.Platform | HostOs): string {
  const text = String(value);
  if (shellKindOf(platform) === 'pwsh') return `'${text.replace(/'/g, "''")}'`;
  return `'${text.replace(/'/g, `'\\''`)}'`;
}


const ESCAPED_IN_DOUBLE_QUOTES: ReadonlySet<string> = new Set(['"', '\\']);

const ESCAPED_IN_WORD: ReadonlySet<string> = new Set(["'", '"', '\\', ' ', '\t', '\n', '\r']);

export function splitShellLine(line: string): readonly string[] {
  const words: string[] = [];
  let current = '';
  let inWord = false;
  let quote: string | undefined;
  const flush = (): void => {
    if (!inWord) return;
    words.push(current);
    current = '';
    inWord = false;
  };
  for (let index = 0; index < line.length; index += 1) {
    const char = line.charAt(index);
    const next = index + 1 < line.length ? line.charAt(index + 1) : undefined;
    if (quote !== undefined) {
      if (char === quote) {
        quote = undefined;
      } else if (char === '\\' && quote === '"' && next !== undefined && ESCAPED_IN_DOUBLE_QUOTES.has(next)) {
        index += 1;
        current += next;
      } else {
        current += char;
      }
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      inWord = true;
      continue;
    }
    if (char === '\\' && next !== undefined && ESCAPED_IN_WORD.has(next)) {
      index += 1;
      current += next;
      inWord = true;
      continue;
    }
    if (char === ' ' || char === '\t' || char === '\n' || char === '\r') {
      flush();
      continue;
    }
    current += char;
    inWord = true;
  }
  flush();
  return words;
}


export function quoteShellArg(value: unknown): string {
  return quoteShellArgFor(value);
}


export interface OutputTailOptions {
  readonly lines: number;
  readonly joiner: string;
  readonly trim?: 'none' | 'text' | 'lines' | 'both' | undefined;
  readonly dropEmpty?: boolean | undefined;
}

export function outputTailOf(
  text: string | null | undefined,
  options: OutputTailOptions,
): string {
  const raw = String(text ?? '');
  const body = options.trim === 'text' || options.trim === 'both' ? raw.trim() : raw;
  const trimmed =
    options.trim === 'lines' || options.trim === 'both'
      ? body.split('\n').map((line) => line.trim())
      : body.split('\n');
  const kept = options.dropEmpty === true ? trimmed.filter((line) => line.trim() !== '') : trimmed;
  return kept.slice(-options.lines).join(options.joiner);
}

export function tailLines(text: string | null | undefined, lines = 6): string {
  return outputTailOf(text, { lines, joiner: '\n', trim: 'text' });
}

const FAILURE_HINT =
  /(?:\bERR_(?:PNPM|NPM)_[A-Z0-9_]+|npm (?:ERR!|error)\b|\b(?:Error|TypeError|RangeError|FetchError|RequestError|SyntaxError):|\b(?:EACCES|EPERM|ENOENT|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EPROTO|ENETUNREACH|EHOSTUNREACH|ENETDOWN|ENOSPC|EROFS|EMFILE|EADDRINUSE)\b|socket hang up|certificate|self[- ]signed|unable to verify|tls handshake)/;

const FAILURE_NOISE = /^(?:update available\b|progress:|packages:)/i;

const ANSI_SEQUENCE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, 'g');

const MAX_LINE = 400;

function clippedLine(line: string): string {
  return line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}…` : line;
}


export function failureSummaryOf(text: string | null | undefined, lines = 4): string {
  const all = String(text ?? '')
    .replace(ANSI_SEQUENCE, '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const head = all[0];
  if (head === undefined) return '';
  const picked: string[] = [];
  const add = (line: string): void => {
    if (!picked.includes(line)) picked.push(line);
  };
  if (!FAILURE_NOISE.test(head)) add(head);
  for (const line of all.filter((line) => FAILURE_HINT.test(line)).slice(0, 2)) add(line);
  for (const line of all.slice(-lines)) add(line);
  return (picked.length === 0 ? [head] : picked).map(clippedLine).join('\n');
}
