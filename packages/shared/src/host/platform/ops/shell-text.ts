import type { HostOs } from '../../../contract/protocol/platform.js';
import { quotedShellWordOf, type ShellWordKind } from '../../../lib/shell-word.js';
import { hostOsOf } from '../facts.js';


export type ShellKind = ShellWordKind;


export function shellKindOf(platform?: NodeJS.Platform | HostOs): ShellKind {
  return hostOsOf(platform) === 'win32' ? 'pwsh' : 'posix';
}


export function cmdNameOf(name: string, platform?: NodeJS.Platform | HostOs): string {
  return hostOsOf(platform) === 'win32' ? `${name}.cmd` : name;
}


export function quoteShellArgFor(value: unknown, platform?: NodeJS.Platform | HostOs): string {
  return quotedShellWordOf(value, shellKindOf(platform));
}


const ESCAPED_IN_DOUBLE_QUOTES: ReadonlySet<string> = new Set(['"', '\\']);

const ESCAPED_IN_WORD: ReadonlySet<string> = new Set(["'", '"', '\\', ' ', '\t', '\n', '\r']);

export interface ShellToken {
  readonly value: string;
  readonly raw: string;
  readonly start: number;
  readonly end: number;
}

export function splitShellLineTokens(line: string): readonly ShellToken[] {
  const tokens: ShellToken[] = [];
  let current = '';
  let inWord = false;
  let quote: string | undefined;
  let start = 0;
  let end = 0;
  const flush = (): void => {
    if (!inWord) return;
    tokens.push({ value: current, raw: line.slice(start, end), start, end });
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
      end = index + 1;
      continue;
    }
    if (char === "'" || char === '"') {
      if (!inWord) {
        inWord = true;
        start = index;
      }
      quote = char;
      end = index + 1;
      continue;
    }
    if (char === '\\' && next !== undefined && ESCAPED_IN_WORD.has(next)) {
      if (!inWord) {
        inWord = true;
        start = index;
      }
      index += 1;
      current += next;
      end = index + 1;
      continue;
    }
    if (char === ' ' || char === '\t' || char === '\n' || char === '\r') {
      flush();
      continue;
    }
    if (!inWord) {
      inWord = true;
      start = index;
    }
    current += char;
    end = index + 1;
  }
  flush();
  return tokens;
}

export function splitShellLine(line: string): readonly string[] {
  return splitShellLineTokens(line).map((token) => token.value);
}


export function quoteShellArg(value: unknown): string {
  return quoteShellArgFor(value);
}


export { outputTailOf, tailLines, type OutputTailOptions } from '../../../lib/output-tail.js';

export { shellWordOf } from '../../../lib/shell-word.js';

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
