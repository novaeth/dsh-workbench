import { DESIGN_FILE } from '@dsh-workbench/shared/contract/readme';
import { asRecord, text as asText } from '@dsh-workbench/shared/host-internal/guards';
import { join } from 'node:path';
import { hostInside, readJsonValue } from '@dsh-workbench/shared/host-internal/runtime';
import { workspaceDeclarationIn } from '@dsh-workbench/shared/host-internal/supply';
import { manifestAt, packageRosterOf, type Toolchain } from '@dsh-workbench/shared/host-internal/workspace';

export type { Toolchain };

export interface DiyModule {
  readonly unit: string;
  readonly name: string;
  readonly description: string;
  readonly dir: string;
  readonly installed: boolean;
}

export function insideRoot(root: string, target: string): boolean {
  return hostInside(root, target, { real: 'leaf' });
}

export type WorkspaceShape = 'workspace' | 'package' | 'bare';

export function shapeOf(root: string): WorkspaceShape {
  if (workspaceDeclarationIn(root).patterns.length > 0) return 'workspace';
  return manifestAt(root) === undefined ? 'bare' : 'package';
}

export function modulesIn(root: string, installed: readonly string[] = []): readonly DiyModule[] {
  const already = new Set(installed);
  const rows: DiyModule[] = [];
  for (const pkg of packageRosterOf({
    start: root,
    locate: 'explicit',
    legacyFallback: false,
  }).modulePackages({ requireUnit: true })) {
    const record = pkg.manifest;
    const declared = asRecord(asRecord(record['dsh'])?.['workbench']);
    const unit = declared === undefined ? '' : asText(declared['unit']);
    if (unit === '') continue;
    rows.push({
      unit,
      name: asText(record['name']),
      description: asText(record['description']),
      dir: pkg.dir,
      installed: already.has(unit),
    });
  }
  return rows;
}

export function readDesignOfModule(dir: string): unknown {
  return readJsonValue(join(dir, DESIGN_FILE));
}

export interface SyncState {
  readonly state: 'ok' | 'syncing' | 'failed';
  readonly version: string;
  readonly at: string;
  readonly reason?: string;
}

export function syncStateOf(workspaceRoot: string): SyncState | undefined {
  const parsed = readJsonValue(join(workspaceRoot, '.sync.json'));
  if (typeof parsed !== 'object' || parsed === null) return undefined;
  const record = parsed as Record<string, unknown>;
  const state = asText(record['state']);
  if (state !== 'ok' && state !== 'syncing' && state !== 'failed') return undefined;
  const reason = asText(record['reason']);
  return {
    state,
    version: asText(record['version']),
    at: asText(record['at']),
    ...(reason === '' ? {} : { reason }),
  };
}

export function toolchainOf(workspaceRoot: string): Toolchain | undefined {
  const base = join(workspaceRoot, 'node_modules', '@dsh-workbench');
  const versionOf = (name: string): string => asText(manifestAt(join(base, name))?.['version']);
  const versions = {
    core: versionOf('core'),
    moduleTools: versionOf('module-tools'),
    shared: versionOf('shared'),
  };
  if (Object.values(versions).includes('')) return undefined;
  return versions;
}
