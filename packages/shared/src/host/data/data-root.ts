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
