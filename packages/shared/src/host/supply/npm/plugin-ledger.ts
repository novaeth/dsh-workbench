import { text } from '../../../contract/guards.js';
import type { ModuleStore } from '../../runtime/fs/workspace-store.js';

export const PLUGIN_LEDGER_FILE = 'plugins.json';

export interface PluginLedgerEntry {
  readonly home: string;
  readonly package: string;
  readonly name?: string;
  readonly registry?: string;
  readonly local?: boolean;
  readonly installedAt: string;
  readonly releasedAt?: string;
}

export function ledgerKeyOf(entry: {
  readonly home: string;
  readonly package: string;
}): string {
  return `${entry.home}\u0000${entry.package}`;
}

function legacyHomeOf(box: Readonly<Record<string, unknown>>): unknown {
  for (const [key, value] of Object.entries(box)) {
    if (key !== 'home' && key.toLowerCase().endsWith('home')) return value;
  }
  return undefined;
}

function entryOf(value: unknown): PluginLedgerEntry | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const box = value as Readonly<Record<string, unknown>>;
  const home = (text(box['home']) || undefined) ?? (text(legacyHomeOf(box)) || undefined);
  const pkg = (text(box['package']) || undefined);
  const installedAt = (text(box['installedAt']) || undefined);
  if (home === undefined || pkg === undefined || installedAt === undefined) return undefined;
  const name = (text(box['name']) || undefined);
  const registry = (text(box['registry']) || undefined);
  const releasedAt = (text(box['releasedAt']) || undefined);
  return {
    home,
    package: pkg,
    installedAt,
    ...(name === undefined ? {} : { name }),
    ...(registry === undefined ? {} : { registry }),
    ...(releasedAt === undefined ? {} : { releasedAt }),
    ...(box['local'] === true ? { local: true } : {}),
  };
}

export function parsePluginLedger(raw: unknown): PluginLedgerEntry[] {
  if (typeof raw !== 'object' || raw === null) return [];
  const list = (raw as Readonly<Record<string, unknown>>)['entries'];
  if (!Array.isArray(list)) return [];
  const parsed = list.map(entryOf).filter((entry): entry is PluginLedgerEntry => entry !== undefined);
  const entries: PluginLedgerEntry[] = [];
  for (const entry of parsed) {
    if (!entries.some((known) => ledgerKeyOf(known) === ledgerKeyOf(entry))) entries.push(entry);
  }
  return entries;
}

export function readPluginLedger(store: ModuleStore): PluginLedgerEntry[] {
  return parsePluginLedger(store.read(PLUGIN_LEDGER_FILE));
}

export function writePluginLedger(store: ModuleStore, entries: readonly PluginLedgerEntry[]): void {
  if (entries.length === 0) {
    store.remove(PLUGIN_LEDGER_FILE);
    return;
  }
  store.write(PLUGIN_LEDGER_FILE, { entries });
}

export function pluginEntriesOfHome(
  entries: readonly PluginLedgerEntry[],
  home: string,
): PluginLedgerEntry[] {
  return entries.filter((entry) => entry.home === home);
}

export function isHeldEntry(entry: PluginLedgerEntry): boolean {
  return entry.releasedAt === undefined;
}

export function heldEntriesOfHome(
  entries: readonly PluginLedgerEntry[],
  home: string,
): PluginLedgerEntry[] {
  return pluginEntriesOfHome(entries, home).filter(isHeldEntry);
}

export function heldEntryOfPlugin(
  entries: readonly PluginLedgerEntry[],
  home: string,
  plugin: string,
): PluginLedgerEntry | undefined {
  const key = plugin.trim();
  if (key === '') return undefined;
  return heldEntriesOfHome(entries, home).find(
    (entry) => entry.name === key || entry.package === key,
  );
}

export function withReleasedEntry(
  entries: readonly PluginLedgerEntry[],
  home: string,
  pkg: string,
  releasedAt: string,
): PluginLedgerEntry[] {
  const entry = pluginEntryOf(entries, home, pkg);
  if (entry === undefined || entry.releasedAt !== undefined) return [...entries];
  return withPluginEntry(entries, { ...entry, releasedAt });
}

export type PluginRetention = 'remove' | 'keep-held' | 'keep-claimed' | 'keep-unsure';

export function pluginRetentionOf(options: {
  readonly held: boolean;
  readonly claimedBy: readonly string[];
  readonly trustworthy: boolean;
}): PluginRetention {
  if (options.held) return 'keep-held';
  if (!options.trustworthy) return 'keep-unsure';
  return options.claimedBy.length > 0 ? 'keep-claimed' : 'remove';
}

export function pluginEntryOf(
  entries: readonly PluginLedgerEntry[],
  home: string,
  pkg: string,
): PluginLedgerEntry | undefined {
  const key = ledgerKeyOf({ home, package: pkg });
  return entries.find((entry) => ledgerKeyOf(entry) === key);
}

export function withPluginEntry(
  entries: readonly PluginLedgerEntry[],
  entry: PluginLedgerEntry,
): PluginLedgerEntry[] {
  const key = ledgerKeyOf(entry);
  return [...entries.filter((item) => ledgerKeyOf(item) !== key), entry];
}

export function withoutPluginEntry(
  entries: readonly PluginLedgerEntry[],
  home: string,
  pkg: string,
): PluginLedgerEntry[] {
  const key = ledgerKeyOf({ home, package: pkg });
  return entries.filter((entry) => ledgerKeyOf(entry) !== key);
}
