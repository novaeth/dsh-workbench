import { quoteShellArg, splitShellLineTokens, type ShellToken } from '../../platform/ops/shell-text.js';

const PACKAGE_MANAGER = /^(?:pnpm|npm)(?:\.c?m?js|\.cmd|\.exe)?$/;

const INSTALL_VERB = /^(?:add|install|i)$/;

const LAUNCHER_TOKENS = 2;

const TARGET_FLAGS = ['--prefix', '--cache', '--dir', '--store-dir'];

const SEPARATORS: ReadonlySet<string> = new Set(['&&', '||', ';', '|']);

export interface InstallCommand {
  readonly launcher: readonly string[];
  readonly launcherRaw: string;
  readonly verbAt: number;
  readonly verb: 'add' | 'install' | 'i';
  readonly dir: string | undefined;
  readonly dirRaw: string | undefined;
  readonly registry: string | undefined;
  readonly specs: readonly string[];
  readonly specsRaw: readonly string[];
  readonly allowBuilds: readonly string[];
  readonly allowBuildsRaw: readonly string[];
  readonly optionsRaw: readonly string[];
  readonly targets: readonly string[];
  readonly trailing: string;
}

interface FlagRead {
  readonly target: string | undefined;
  readonly valueRaw: string | undefined;
  readonly atomRaw: string;
  readonly next: number;
}

function binNameOf(token: string): string {
  const at = Math.max(token.lastIndexOf('/'), token.lastIndexOf('\\'));
  return (at >= 0 ? token.slice(at + 1) : token).toLowerCase();
}

function verbIndexIn(tokens: readonly ShellToken[]): number | undefined {
  const limit = Math.min(tokens.length - 1, LAUNCHER_TOKENS + 1);
  for (let index = 0; index < limit; index += 1) {
    if (!PACKAGE_MANAGER.test(binNameOf(tokens[index]?.value ?? ''))) continue;
    return INSTALL_VERB.test((tokens[index + 1]?.value ?? '').toLowerCase()) ? index + 1 : undefined;
  }
  return undefined;
}

function readFlag(
  tokens: readonly ShellToken[],
  index: number,
  endIndex: number,
  token: ShellToken,
  equals: number,
): FlagRead {
  if (equals > 0) {
    const target = token.value.slice(equals + 1);
    return {
      target: target === '' ? undefined : target,
      valueRaw: target === '' ? undefined : quoteShellArg(target),
      atomRaw: token.raw,
      next: index,
    };
  }
  const next = index + 1 < endIndex ? tokens[index + 1] : undefined;
  const target = next === undefined || next.value === '' ? undefined : next.value;
  return {
    target,
    valueRaw: target === undefined ? undefined : next?.raw,
    atomRaw: next === undefined ? token.raw : `${token.raw} ${next.raw}`,
    next: index + 1,
  };
}

export function installVerbAt(command: string): number | undefined {
  return verbIndexIn(splitShellLineTokens(command));
}

export function installCommandOf(line: string): InstallCommand | undefined {
  const tokens = splitShellLineTokens(line);
  const verbAt = verbIndexIn(tokens);
  if (verbAt === undefined) return undefined;
  const rawVerb = (tokens[verbAt]?.value ?? '').toLowerCase();
  if (rawVerb !== 'add' && rawVerb !== 'install' && rawVerb !== 'i') return undefined;
  const verb: InstallCommand['verb'] = rawVerb;
  const separatorIndex = tokens.findIndex((token, index) => index > verbAt && SEPARATORS.has(token.value));
  const endIndex = separatorIndex < 0 ? tokens.length : separatorIndex;
  const trailing = separatorIndex > 0 ? line.slice(tokens[separatorIndex - 1]?.end ?? 0) : '';
  const launcherTokens = tokens.slice(0, verbAt + 1);
  const targets: string[] = [];
  const optionsRaw: string[] = [];
  const specs: [string, string][] = [];
  const allowBuilds: [string, string][] = [];
  let dir: string | undefined;
  let dirRaw: string | undefined;
  let registry: string | undefined;
  for (let index = verbAt + 1; index < endIndex; index += 1) {
    const token = tokens[index];
    if (token === undefined) continue;
    const value = token.value;
    const equals = value.indexOf('=');
    const flag = equals > 0 ? value.slice(0, equals) : value;
    if (flag === '--allow-build' || flag === '--registry' || TARGET_FLAGS.includes(flag)) {
      const read = readFlag(tokens, index, endIndex, token, equals);
      index = read.next;
      if (read.target === undefined) continue;
      if (flag === '--allow-build') {
        allowBuilds.push([read.target, read.atomRaw]);
        continue;
      }
      if (flag === '--registry') {
        registry = read.target;
        optionsRaw.push(read.atomRaw);
        continue;
      }
      targets.push(read.target);
      if (flag === '--dir') {
        dir = read.target;
        dirRaw = read.valueRaw;
      } else {
        optionsRaw.push(read.atomRaw);
      }
      continue;
    }
    if (value.startsWith('-')) {
      optionsRaw.push(token.raw);
      continue;
    }
    specs.push([value, token.raw]);
  }
  return {
    launcher: launcherTokens.map((token) => token.value),
    launcherRaw: launcherTokens.map((token) => token.raw).join(' '),
    verbAt,
    verb,
    dir,
    dirRaw,
    registry,
    specs: specs.map(([value]) => value),
    specsRaw: specs.map(([, raw]) => raw),
    allowBuilds: allowBuilds.map(([value]) => value),
    allowBuildsRaw: allowBuilds.map(([, raw]) => raw),
    optionsRaw,
    targets,
    trailing,
  };
}
