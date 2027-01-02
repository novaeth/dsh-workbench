import { looseRecordOrUndefined, rawText } from '@dsh-workbench/shared/host-internal/guards';

function textOf(value: unknown): string | undefined {
  const raw = rawText(value);
  return raw === '' ? undefined : raw;
}

function numberOrNullOf(value: unknown): number | null | undefined {
  if (typeof value === 'number' || value === null) return value;
  return undefined;
}

export interface MarketWriteApplication {
  readonly application?: string | undefined;
  readonly errorCode?: string | undefined;
  readonly errorDetail?: string | undefined;
  readonly command?: string | undefined;
  readonly exitCode?: number | null | undefined;
  readonly output?: string | undefined;
}

export interface MarketWriteVersions {
  readonly version?: string | undefined;
  readonly beforeVersion?: string | undefined;
}

export interface MarketWriteSettlement {
  readonly application: MarketWriteApplication;
  readonly versions: MarketWriteVersions;
  readonly unit?: string | undefined;
  readonly pluginPkg?: string | undefined;
}

function settledBoxOf(result: unknown): Readonly<Record<string, unknown>> | undefined {
  const box = looseRecordOrUndefined(result);
  if (box === undefined) return undefined;
  if (box['kind'] === 'bundle') return looseRecordOrUndefined(box['outcome']) ?? box;
  if (box['kind'] === 'module') return looseRecordOrUndefined(box['entry']) ?? box;
  return box;
}

function applicationOf(settled: Readonly<Record<string, unknown>> | undefined): MarketWriteApplication {
  const change = looseRecordOrUndefined(settled?.['change']);
  if (change === undefined) return {};
  const packageResult = looseRecordOrUndefined(change['packageResult']);
  const out: { -readonly [Key in keyof MarketWriteApplication]: MarketWriteApplication[Key] } = {};
  const entries: readonly [TextKey, string | undefined][] = [
    ['application', textOf(change['application'])],
    ['errorCode', textOf(change['errorCode'])],
    ['errorDetail', textOf(change['errorDetail'])],
    ['command', textOf(packageResult?.['command'])],
    ['output', textOf(packageResult?.['output'])],
  ];
  for (const [key, value] of entries) {
    if (value !== undefined) out[key] = value;
  }
  const exitCode = numberOrNullOf(packageResult?.['exitCode']);
  if (exitCode !== undefined) out.exitCode = exitCode;
  return out;
}

type TextKey = 'application' | 'errorCode' | 'errorDetail' | 'command' | 'output';

function versionsOf(settled: Readonly<Record<string, unknown>> | undefined): MarketWriteVersions {
  if (settled === undefined) return {};
  const module = looseRecordOrUndefined(settled['module']);
  const entry = looseRecordOrUndefined(settled['entry']);
  const version = textOf(settled['version']) ?? textOf(module?.['version']) ?? textOf(entry?.['version']);
  const beforeVersion =
    textOf(settled['beforeVersion']) ??
    textOf(module?.['beforeVersion']) ??
    textOf(entry?.['beforeVersion']) ??
    textOf(settled['previousVersion']);
  return {
    ...(version === undefined ? {} : { version }),
    ...(beforeVersion === undefined ? {} : { beforeVersion }),
  };
}

function unitOf(settled: Readonly<Record<string, unknown>> | undefined): string | undefined {
  if (settled === undefined) return undefined;
  const module = looseRecordOrUndefined(settled['module']);
  const entry = looseRecordOrUndefined(settled['entry']);
  return textOf(settled['unit']) ?? textOf(module?.['unit']) ?? textOf(entry?.['unit']);
}

function pluginPkgOf(settled: Readonly<Record<string, unknown>> | undefined, fallbackPkg: string | undefined): string | undefined {
  if (settled === undefined) return fallbackPkg;
  const plugin = looseRecordOrUndefined(settled['plugin']);
  const pluginPkg = textOf(plugin?.['pkg']);
  if (pluginPkg !== undefined) return pluginPkg;
  const module = looseRecordOrUndefined(settled['module']);
  if (module?.['kind'] === 'plugin') return textOf(module['pkg']) ?? fallbackPkg;
  return fallbackPkg;
}

export function marketWriteSettlementOf(result: unknown, fallbackPkg?: string): MarketWriteSettlement {
  const settled = settledBoxOf(result);
  const unit = unitOf(settled);
  const pluginPkg = pluginPkgOf(settled, fallbackPkg);
  return {
    application: applicationOf(settled),
    versions: versionsOf(settled),
    ...(unit === undefined ? {} : { unit }),
    ...(pluginPkg === undefined ? {} : { pluginPkg }),
  };
}
