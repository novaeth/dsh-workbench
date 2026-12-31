import { asRecord } from '../../contract/guards.js';

type ManifestRecord = Readonly<Record<string, unknown>>;

const ESM_CONDITIONS = ['import', 'node', 'module', 'default'] as const;
const REQUIRE_CONDITIONS = ['require', 'node', 'module', 'default'] as const;

function nonEmptyStringOf(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function rootTargetOf(manifest: unknown): unknown {
  const record = asRecord(manifest);
  if (record === undefined) return undefined;
  const exported = record['exports'];
  if (exported === undefined) return undefined;
  if (typeof exported === 'string' || Array.isArray(exported)) return exported;
  const map = asRecord(exported);
  if (map === undefined) return undefined;
  if ('.' in map) return map['.'];
  const keys = Object.keys(map);
  if (keys.some((key) => key.startsWith('.'))) return undefined;
  return map;
}

function candidatesOf(value: unknown, conditions: readonly string[]): readonly string[] {
  if (typeof value === 'string') return value === '' ? [] : [value];
  if (Array.isArray(value)) return value.flatMap((item) => [...candidatesOf(item, conditions)]);
  const record = asRecord(value);
  if (record === undefined) return [];
  for (const condition of conditions) {
    if (!(condition in record)) continue;
    const found = candidatesOf(record[condition], conditions);
    if (found.length > 0) return found;
  }
  return [];
}

function manifestStringsOf(value: unknown): readonly string[] {
  if (typeof value === 'string') return value === '' ? [] : [value];
  if (Array.isArray(value)) return value.flatMap((item) => [...manifestStringsOf(item)]);
  const record = asRecord(value);
  if (record === undefined) return [];
  return Object.values(record).flatMap((item) => [...manifestStringsOf(item)]);
}

function typesOfTarget(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = typesOfTarget(item);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  const record = asRecord(value);
  if (record === undefined) return undefined;
  const direct = nonEmptyStringOf(record['types']);
  if (direct !== undefined) return direct;
  for (const key of Object.keys(record)) {
    if (!key.startsWith('types@')) continue;
    const found = nonEmptyStringOf(record[key]);
    if (found !== undefined) return found;
  }
  for (const key of [...ESM_CONDITIONS, ...REQUIRE_CONDITIONS, '.']) {
    if (!(key in record)) continue;
    const found = typesOfTarget(record[key]);
    if (found !== undefined) return found;
  }
  return undefined;
}

export function exportPathsOf(manifest: unknown): readonly string[] {
  const record = asRecord(manifest);
  if (record === undefined) return [];
  return manifestStringsOf(record['exports']);
}

function exportedCandidatesOf(record: ManifestRecord, conditions: readonly string[]): readonly string[] {
  const target = rootTargetOf(record);
  return target === undefined ? [] : candidatesOf(target, conditions);
}

export function esmEntryCandidatesOf(manifest: unknown): readonly string[] {
  const record = asRecord(manifest);
  if (record === undefined) return [];
  if (record['exports'] !== undefined) return exportedCandidatesOf(record, ESM_CONDITIONS);
  const entries: string[] = [];
  const moduleField = nonEmptyStringOf(record['module']);
  const mainField = nonEmptyStringOf(record['main']);
  if (moduleField !== undefined) entries.push(moduleField);
  if (mainField !== undefined) entries.push(mainField);
  return entries;
}

export function requireEntryOf(manifest: unknown): string | undefined {
  const record = asRecord(manifest);
  if (record === undefined) return undefined;
  if (record['exports'] !== undefined) return exportedCandidatesOf(record, REQUIRE_CONDITIONS)[0];
  return nonEmptyStringOf(record['main']) ?? nonEmptyStringOf(record['module']);
}

export function typesEntryOf(manifest: unknown): string | undefined {
  const record = asRecord(manifest);
  if (record === undefined) return undefined;
  if (record['exports'] !== undefined) {
    const target = rootTargetOf(record);
    const fromExports = target === undefined ? undefined : typesOfTarget(target);
    if (fromExports !== undefined) return fromExports;
  }
  return nonEmptyStringOf(record['types']);
}
