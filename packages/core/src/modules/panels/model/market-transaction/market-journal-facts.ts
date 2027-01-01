interface Box {
  readonly [key: string]: unknown;
}

function boxOf(value: unknown): Box | undefined {
  return typeof value === 'object' && value !== null ? (value as Box) : undefined;
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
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

function settledBoxOf(result: unknown): Box | undefined {
  const box = boxOf(result);
  if (box === undefined) return undefined;
  if (box['kind'] === 'bundle') return boxOf(box['outcome']) ?? box;
  if (box['kind'] === 'module') return boxOf(box['entry']) ?? box;
  return box;
}

function applicationOf(settled: Box | undefined): MarketWriteApplication {
  const change = boxOf(settled?.['change']);
  if (change === undefined) return {};
  const packageResult = boxOf(change['packageResult']);
  const application = textOf(change['application']);
  const errorCode = textOf(change['errorCode']);
  const errorDetail = textOf(change['errorDetail']);
  const command = textOf(packageResult?.['command']);
  const output = textOf(packageResult?.['output']);
  const exitCode = numberOrNullOf(packageResult?.['exitCode']);
  return {
    ...(application === undefined ? {} : { application }),
    ...(errorCode === undefined ? {} : { errorCode }),
    ...(errorDetail === undefined ? {} : { errorDetail }),
    ...(command === undefined ? {} : { command }),
    ...(output === undefined ? {} : { output }),
    ...(exitCode === undefined ? {} : { exitCode }),
  };
}

function versionsOf(settled: Box | undefined): MarketWriteVersions {
  if (settled === undefined) return {};
  const module = boxOf(settled['module']);
  const entry = boxOf(settled['entry']);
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

function unitOf(settled: Box | undefined): string | undefined {
  if (settled === undefined) return undefined;
  const module = boxOf(settled['module']);
  const entry = boxOf(settled['entry']);
  return textOf(settled['unit']) ?? textOf(module?.['unit']) ?? textOf(entry?.['unit']);
}

function pluginPkgOf(settled: Box | undefined, fallbackPkg: string | undefined): string | undefined {
  if (settled === undefined) return fallbackPkg;
  const plugin = boxOf(settled['plugin']);
  const pluginPkg = textOf(plugin?.['pkg']);
  if (pluginPkg !== undefined) return pluginPkg;
  const module = boxOf(settled['module']);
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
