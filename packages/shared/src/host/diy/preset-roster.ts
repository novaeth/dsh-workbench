import type { DshAgentPresetRegistry, DshAgentPresetRow } from '../../api/dsh.js';
import { DIY_PRESET_ID } from '../../contract/protocol/diy.js';
import { type DiyPresetDeclaration, type DiyPresetSourceRow, diyPresetSourcesOf, presetPluginsOf } from './diy-preset.js';

export interface PresetRosterProblem {
  readonly stage: 'list' | 'offered' | 'read';
  readonly kind: 'missing' | 'failed';
  readonly id?: string | undefined;
  readonly detail: string;
}

export interface PresetRosterOptions {
  readonly source?: 'list' | 'offered';
  readonly skip?: ReadonlySet<string>;
  readonly useOffered?: boolean;
  readonly includeIneligible?: boolean;
}

export interface PresetRoster {
  readonly ok: boolean;
  readonly sources: readonly DiyPresetSourceRow[];
  readonly usableIds: readonly string[];
  readonly brokenIds: readonly string[];
  readonly problems: readonly PresetRosterProblem[];
}

function brokenTextOf(row: DshAgentPresetRow): string {
  return typeof row.broken === 'string' ? row.broken.trim() : '';
}

function refusedOf(
  problems: PresetRosterProblem[],
  stage: PresetRosterProblem['stage'],
  kind: PresetRosterProblem['kind'],
  detail: string,
): PresetRoster {
  problems.push({ stage, kind, detail });
  return { ok: false, sources: [], usableIds: [], brokenIds: [], problems };
}

export async function presetRosterOf(
  registry: DshAgentPresetRegistry,
  options: PresetRosterOptions = {},
): Promise<PresetRoster> {
  const source = options.source ?? 'list';
  const skip = options.skip ?? new Set<string>();
  const includeIneligible = options.includeIneligible === true;
  const problems: PresetRosterProblem[] = [];
  let rows: readonly DshAgentPresetRow[];
  if (source === 'offered') {
    if (typeof registry.remoteExportList !== 'function') {
      return refusedOf(problems, 'offered', 'missing', 'remoteExportList 不可用');
    }
    try {
      rows = (await registry.remoteExportList()).presets;
    } catch (error) {
      return refusedOf(problems, 'offered', 'failed', String(error));
    }
  } else {
    if (typeof registry.list !== 'function') {
      return refusedOf(problems, 'list', 'missing', 'list 不可用');
    }
    try {
      rows = await registry.list();
    } catch (error) {
      return refusedOf(problems, 'list', 'failed', String(error));
    }
  }
  let offered: ReadonlySet<string> | undefined;
  if (options.useOffered === true && typeof registry.remoteExportList === 'function') {
    try {
      const roster = await registry.remoteExportList();
      offered = new Set(roster.presets.map((row) => row.id));
    } catch (error) {
      problems.push({ stage: 'offered', kind: 'failed', detail: String(error) });
    }
  }
  const brokenIds: string[] = [];
  const broken = new Set<string>();
  for (const row of rows) {
    if (typeof row?.id !== 'string' || row.id === '') continue;
    if (brokenTextOf(row) === '') continue;
    if (!broken.has(row.id)) brokenIds.push(row.id);
    broken.add(row.id);
  }
  const declarations: DiyPresetDeclaration[] = [];
  for (const row of rows) {
    const id = row?.id;
    if (typeof id !== 'string' || id === '' || id === DIY_PRESET_ID || skip.has(id)) continue;
    const isBroken = broken.has(id);
    const isOffered = offered === undefined || offered.has(id);
    if (!includeIneligible && (isBroken || !isOffered)) continue;
    const base = { id, name: row.name, description: row.description, order: row.order };
    try {
      declarations.push({ ...base, plugins: presetPluginsOf(await registry.readDocument(id)) });
    } catch (error) {
      problems.push({ stage: 'read', kind: 'failed', id, detail: String(error) });
      declarations.push(base);
    }
  }
  const sources = diyPresetSourcesOf(declarations).map((item) => ({
    ...item,
    usable:
      item.usable &&
      (includeIneligible ? !broken.has(item.id) && (offered === undefined || offered.has(item.id)) : true),
  }));
  return {
    ok: true,
    sources,
    usableIds: sources.filter((item) => item.usable).map((item) => item.id),
    brokenIds,
    problems,
  };
}
