import { asRecord, text as textOf } from '../../../contract/guards.js';
import { isMap, isScalar, parse, parseDocument, visit } from 'yaml';


export interface LockEntry {
  readonly name: string;
  readonly version: string;
  readonly tarball?: string;
  readonly registry?: string;
}

const PACKAGE_NAME = /^(?:@[^/\s]+\/)?[^/\s@]+$/;

function splitLockKey(key: string): { readonly name: string; readonly version: string } | undefined {
  const base = key.split('(')[0] ?? key;
  if (base.startsWith('/')) {
    const match = /^\/((?:@[^/]+\/)?[^/]+)\/([^/]+)$/u.exec(base);
    const name = match?.[1] ?? '';
    const version = (match?.[2] ?? '').split('_')[0] ?? '';
    return PACKAGE_NAME.test(name) && version !== '' ? { name, version } : undefined;
  }
  const at = base.lastIndexOf('@');
  if (at <= 0) return undefined;
  const name = base.slice(0, at);
  const version = base.slice(at + 1);
  return PACKAGE_NAME.test(name) && version !== '' ? { name, version } : undefined;
}

function registryRootOf(name: string, tarball: string): string | undefined {
  const marker = `/${name}/-/`;
  const at = tarball.indexOf(marker);
  if (at > 0) return tarball.slice(0, at + 1);
  try {
    const url = new URL(tarball);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    return url.pathname.endsWith('.tgz') ? `${url.origin}/` : undefined;
  } catch {
    return undefined;
  }
}


export function lockEntriesOf(text: string): readonly LockEntry[] {
  let document: unknown;
  try {
    document = parse(text);
  } catch {
    return [];
  }
  const packages = asRecord(asRecord(document)?.['packages']);
  if (packages === undefined) return [];
  const entries = new Map<string, LockEntry>();
  for (const [key, value] of Object.entries(packages)) {
    const split = splitLockKey(key);
    if (split === undefined) continue;
    const resolution = asRecord(asRecord(value)?.['resolution']);
    const tarball = textOf(resolution?.['tarball']);
    const registry = tarball === '' ? undefined : registryRootOf(split.name, tarball);
    const id = `${split.name}@${split.version}`;
    if (entries.has(id)) continue;
    entries.set(id, {
      name: split.name,
      version: split.version,
      ...(tarball === '' ? {} : { tarball }),
      ...(registry === undefined ? {} : { registry }),
    });
  }
  return [...entries.values()];
}


export function lockEntryMapOf(text: string): ReadonlyMap<string, LockEntry> {
  const map = new Map<string, LockEntry>();
  for (const entry of lockEntriesOf(text)) {
    const seen = map.get(entry.name);
    if (seen === undefined || (seen.registry === undefined && entry.registry !== undefined)) {
      map.set(entry.name, entry);
    }
  }
  return map;
}


type SpecMap = ReadonlyMap<string, string>;

interface LockEntryNode {
  readonly map: import('yaml').YAMLMap;
  readonly group: string;
}

function docRootOf(text: string): import('yaml').YAMLMap | undefined {
  const doc = parseDocument(text);
  return isMap(doc.contents) ? doc.contents : undefined;
}

function mapValueOf(map: import('yaml').YAMLMap | undefined, key: string): unknown {
  if (map === undefined) return undefined;
  for (const pair of map.items) {
    if (isScalar(pair.key) && pair.key.value === key) return pair.value;
  }
  return undefined;
}

function stringOf(node: unknown): string | undefined {
  return isScalar(node) && typeof node.value === 'string' ? node.value : undefined;
}

function importerRootOf(text: string): import('yaml').YAMLMap | undefined {
  const root = docRootOf(text);
  const importers = mapValueOf(root, 'importers');
  const importer = mapValueOf(isMap(importers) ? importers : undefined, '.');
  return isMap(importer) ? importer : undefined;
}

function dependencyGroupsOf(root: import('yaml').YAMLMap): readonly LockEntryNode[] {
  const groups: LockEntryNode[] = [];
  for (const pair of root.items) {
    const group = stringOf(pair.key);
    if (group === undefined || !isMap(pair.value)) continue;
    groups.push({ map: pair.value, group });
  }
  return groups;
}

function entryPairsOf(root: import('yaml').YAMLMap): readonly { readonly pkg: string; readonly group: string; readonly pair: import('yaml').Pair }[] {
  const found: { pkg: string; group: string; pair: import('yaml').Pair }[] = [];
  for (const { map, group } of dependencyGroupsOf(root)) {
    for (const pair of map.items) {
      const pkg = stringOf(pair.key);
      if (pkg !== undefined && isMap(pair.value)) found.push({ pkg, group, pair });
    }
  }
  return found;
}

function lineStartOf(text: string, pos: number): number {
  const at = text.lastIndexOf('\n', pos - 1);
  return at === -1 ? 0 : at + 1;
}

function lineEndOf(text: string, pos: number): number {
  const at = text.indexOf('\n', pos);
  return at === -1 ? text.length : at + 1;
}

function eolOf(text: string): string {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

function scalarRange(node: unknown): readonly [number, number] | undefined {
  if (!isScalar(node) || !Array.isArray(node.range)) return undefined;
  return [node.range[0], node.range[1]];
}

function applyReplaces(text: string, replaces: readonly { readonly start: number; readonly end: number; readonly value: string }[]): string {
  let next = text;
  for (const one of [...replaces].sort((a, b) => b.start - a.start)) {
    next = next.slice(0, one.start) + one.value + next.slice(one.end);
  }
  return next;
}

function entryLinesOf(pkg: string, spec: string, indent: number, eol: string): string {
  const pad = ' '.repeat(indent);
  const inner = ' '.repeat(indent + 2);
  return `${pad}'${pkg}':${eol}${inner}specifier: ${spec}${eol}${inner}version: ${spec}${eol}`;
}

function insertImporters(
  text: string,
  root: import('yaml').YAMLMap,
  missing: readonly (readonly [string, string])[],
): string {
  if (missing.length === 0) return text;
  const eol = eolOf(text);
  const dependencies = mapValueOf(root, 'dependencies');
  if (isMap(dependencies) && dependencies.items.length > 0) {
    const first = dependencies.items[0];
    const firstRange = scalarRange(first?.key);
    const indent = firstRange === undefined ? 4 : firstRange[0] - lineStartOf(text, firstRange[0]);
    let end = 0;
    for (const pair of dependencies.items) {
      const valueRange = Array.isArray((pair.value as { range?: number[] }).range)
        ? (pair.value as { range: number[] }).range
        : undefined;
      const range = valueRange ?? scalarRange(pair.key);
      if (range !== undefined && range[1] > end) end = range[1];
    }
    const at = lineEndOf(text, end);
    const prefix = at > 0 && text[at - 1] !== '\n' ? eol : '';
    const block = missing.map(([pkg, spec]) => entryLinesOf(pkg, spec, indent, eol)).join('');
    return text.slice(0, at) + prefix + block + text.slice(at);
  }
  const rootRange = Array.isArray(root.range) ? root.range : undefined;
  const rootPairRange = scalarRange(root.items[0]?.key);
  const keyIndent = rootPairRange === undefined ? 2 : rootPairRange[0] - lineStartOf(text, rootPairRange[0]);
  const at = rootRange === undefined ? text.length : lineEndOf(text, rootRange[1]);
  const prefix = at > 0 && text[at - 1] !== '\n' ? eol : '';
  const lines = [`${' '.repeat(keyIndent)}dependencies:${eol}`]
    .concat(missing.map(([pkg, spec]) => entryLinesOf(pkg, spec, keyIndent + 2, eol)));
  return text.slice(0, at) + prefix + lines.join('') + text.slice(at);
}

export function rewriteLockImporters(
  text: string,
  specs: SpecMap,
  remove: readonly string[],
): { readonly text: string; readonly changed: readonly string[] } {
  const changed = new Set<string>();
  const root = importerRootOf(text);
  if (root === undefined) return { text, changed: [] };
  const entries = entryPairsOf(root);
  for (const pkg of remove) {
    const hit = entries.find((one) => one.pkg === pkg);
    if (hit === undefined) continue;
    const keyRange = scalarRange(hit.pair.key);
    const valueRange = Array.isArray((hit.pair.value as { range?: number[] }).range)
      ? (hit.pair.value as { range: number[] }).range
      : undefined;
    if (keyRange === undefined) continue;
    const start = lineStartOf(text, keyRange[0]);
    const endPos = Math.max(keyRange[1], valueRange?.[1] ?? keyRange[1]);
    const end = lineEndOf(text, endPos);
    text = text.slice(0, start) + text.slice(end);
    changed.add(pkg);
  }
  const nextRoot = importerRootOf(text) ?? root;
  const nextEntries = entryPairsOf(nextRoot);
  const replaces: { start: number; end: number; value: string }[] = [];
  const missing: [string, string][] = [];
  for (const [pkg, spec] of specs) {
    const hit = nextEntries.find((one) => one.pkg === pkg);
    if (hit === undefined) {
      missing.push([pkg, spec]);
      continue;
    }
    const value = hit.pair.value;
    if (!isMap(value)) continue;
    for (const key of ['specifier', 'version'] as const) {
      const node = mapValueOf(value, key);
      const current = stringOf(node);
      const range = scalarRange(node);
      if (current === undefined || range === undefined || current === spec) continue;
      replaces.push({ start: range[0], end: range[1], value: spec });
      changed.add(pkg);
    }
  }
  text = applyReplaces(text, replaces);
  if (missing.length > 0) {
    const afterInsertRoot = importerRootOf(text) ?? nextRoot;
    text = insertImporters(text, afterInsertRoot, missing);
    for (const [pkg] of missing) changed.add(pkg);
  }
  return changed.size === 0 ? { text, changed: [] } : { text, changed: [...changed].sort() };
}

export function rewriteLegacyLockSpecs(text: string, specs: SpecMap): { readonly text: string; readonly changed: readonly string[] } {
  const changed = new Set<string>();
  const replaces: { start: number; end: number; value: string }[] = [];
  const doc: import('yaml').Document = parseDocument(text);
  visit(doc, (_key, node) => {
    if (!isScalar(node) || typeof node.value !== 'string' || !Array.isArray(node.range)) return undefined;
    const match = /\/@dsh-workbench\/([^/\s]+)\/?$/u.exec(node.value.trim());
    if (match === null) return undefined;
    const pkg = `@dsh-workbench/${match[1] as string}`;
    const desired = specs.get(pkg);
    if (desired === undefined || desired === node.value) return undefined;
    replaces.push({ start: node.range[0], end: node.range[1], value: desired });
    changed.add(pkg);
    return undefined;
  });
  return { text: applyReplaces(text, replaces), changed: [...changed].sort() };
}

export function lockImporterEntriesOf(
  text: string,
  packages: readonly string[],
): ReadonlyMap<string, { readonly specifier?: string; readonly version?: string }> {
  const entries = new Map<string, { specifier?: string; version?: string }>();
  const root = importerRootOf(text);
  if (root === undefined) return entries;
  const pairs = entryPairsOf(root);
  for (const pkg of packages) {
    const hit = pairs.find((one) => one.pkg === pkg);
    if (hit === undefined || !isMap(hit.pair.value)) continue;
    const found: { specifier?: string; version?: string } = {};
    const specifier = stringOf(mapValueOf(hit.pair.value, 'specifier'));
    const version = stringOf(mapValueOf(hit.pair.value, 'version'));
    if (specifier !== undefined) found.specifier = specifier;
    if (version !== undefined) found.version = version;
    entries.set(pkg, found);
  }
  return entries;
}
