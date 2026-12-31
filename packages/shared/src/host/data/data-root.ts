import { homedir } from 'node:os';
import { join } from 'node:path';

export interface RootEnv {
  readonly DSH_HOME?: string | undefined;
  readonly DSH_WORKBENCH_HOME?: string | undefined;
}

export function dshHomeOf(home?: string, env: RootEnv = process.env): string {
  const given = home?.trim();
  if (given !== undefined && given !== '') return given;
  const configured = env.DSH_HOME?.trim();
  if (configured !== undefined && configured !== '') return configured;
  return join(homedir(), '.dsh');
}

export function workbenchRootOf(home?: string, env: RootEnv = process.env): string {
  const configured = env.DSH_WORKBENCH_HOME?.trim();
  if (configured !== undefined && configured !== '') return configured;
  return join(dshHomeOf(home, env), 'workbench');
}

export function dshHome(): string {
  return dshHomeOf();
}

export function workbenchRoot(): string {
  return workbenchRootOf();
}

export function workbenchHostLock(): string {
  return join(workbenchRoot(), 'host.lock');
}

export function workbenchSelfUpdateMarker(): string {
  return join(workbenchRoot(), 'self-update.json');
}

export function workspacesRoot(): string {
  return join(workbenchRoot(), 'workspaces');
}

export function diagnosticsRuns(root = workbenchRoot()): string { return join(root, 'diagnostics', 'runs'); }
export function diagnosticsRecords(root = workbenchRoot()): string { return join(root, 'diagnostics', 'records'); }
export function artifactsRoot(root = workbenchRoot()): string { return join(root, 'artifacts'); }
export function artifactDir(name: string, root = workbenchRoot()): string { return join(artifactsRoot(root), name); }
export function releasesFile(unit: string, root = workbenchRoot()): string { return join(root, 'releases', `${unit}.json`); }
export function releaseLock(key: string, root = workbenchRoot()): string { return join(root, 'locks', `${key}.lock`); }
export function workshopDir(root = workbenchRoot()): string { return join(root, 'diy'); }
export function seedLog(root = workbenchRoot()): string { return join(root, 'seed.log'); }
export function binDir(root = workbenchRoot()): string { return join(root, 'bin'); }
export function versionsDir(root = workbenchRoot()): string { return join(root, 'versions'); }
export function marketIndexBase(root = workbenchRoot()): string { return join(root, 'market-index'); }
export function marketSourceDir(key: string, root = workbenchRoot()): string { return join(marketIndexBase(root), key); }
export function browserStateFile(root = workbenchRoot()): string { return join(root, 'browser.json'); }
export function runtimeRootOf(id: string, root = workbenchRoot()): string { return join(root, id); }
