import { messageOf } from '../../../contract/guards.js';
import { existsSync, lstatSync, readlinkSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { ensureDir, linkDir, moveDir, removePath } from '../../runtime/fs/fs-write.js';
import type {
  UpdateJournalCarry,
  UpdateJournalLink,
  UpdateJournalLinkKind,
  UpdateJournalPointer,
  UpdateJournalRecord,
} from './update-journal-types.js';

export type LinkFn = (target: string, path: string) => void;

export type SnapshotEntryKind = UpdateJournalLinkKind | 'carry';
export type SnapshotEntryRole = 'pointer' | 'link' | 'carry';

export interface SnapshotEntry {
  readonly role: SnapshotEntryRole;
  readonly kind: SnapshotEntryKind;
  readonly pkg?: string | undefined;
  readonly path: string;
  readonly target?: string | undefined;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly carry?: UpdateJournalCarry | undefined;
  readonly versionTarget?: string | undefined;
}

export interface RestoreEntryOptions {
  readonly link?: LinkFn | undefined;
  readonly onError?: ((message: string) => void) | undefined;
}

interface EntryRule {
  readonly intact: (entry: SnapshotEntry) => boolean;
  readonly forwardProblem: (entry: SnapshotEntry) => string | undefined;
  readonly restore: (entry: SnapshotEntry, link: LinkFn) => void;
}

export function generationLinkTarget(path: string, target: string): string {
  return process.platform === 'win32' ? target : relative(dirname(path), target);
}

export function relinkTo(path: string, target: string): void {
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (info !== undefined && info.isSymbolicLink() && resolve(dirname(path), readlinkSync(path)) === resolve(target)) {
    return;
  }
  linkDir(generationLinkTarget(path, target), path);
}

export interface EntrySnapshot {
  readonly kind: UpdateJournalLinkKind;
  readonly target?: string | undefined;
}

export function realDirAt(path: string): boolean {
  const info = lstatSync(path, { throwIfNoEntry: false });
  return info !== undefined && !info.isSymbolicLink() && info.isDirectory();
}

export function linkDirAt(path: string): boolean {
  const info = lstatSync(path, { throwIfNoEntry: false });
  return info !== undefined && info.isSymbolicLink();
}

export function entrySnapshotOf(path: string): EntrySnapshot {
  let info;
  try {
    info = lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { kind: 'missing' };
    throw error;
  }
  if (info.isSymbolicLink()) return { kind: 'symlink', target: readlinkSync(path) };
  if (info.isDirectory()) return { kind: 'dir' };
  return { kind: 'other' };
}

const defaultLink: LinkFn = (target, path) => {
  relinkTo(path, resolve(dirname(path), target));
};

function restoreCarryEntry(entry: SnapshotEntry): void {
  const from = entry.from ?? entry.path;
  if (existsSync(from) && realDirAt(from)) return;
  if (entry.to === undefined || !existsSync(entry.to)) throw new Error('搬走的目录找不到了');
  removePath(from);
  ensureDir(dirname(from));
  moveDir(entry.to, from);
}

const ENTRY_RULES: Readonly<Record<SnapshotEntryKind, EntryRule>> = {
  symlink: {
    intact: (entry) =>
      entry.target !== undefined && existsSync(resolve(dirname(entry.path), entry.target)),
    forwardProblem: () => undefined,
    restore: (entry, link) => {
      if (entry.target === undefined) throw new Error('快照里没有原来指向哪');
      const target = resolve(dirname(entry.path), entry.target);
      link(generationLinkTarget(entry.path, target), entry.path);
    },
  },
  missing: {
    intact: () => true,
    forwardProblem: () => undefined,
    restore: (entry) => {
      removePath(entry.path);
    },
  },
  dir: {
    intact: (entry) => {
      if (entry.role === 'pointer') return true;
      if (realDirAt(entry.path)) return true;
      if (entry.carry !== undefined) return existsSync(entry.carry.from) || existsSync(entry.carry.to);
      return entry.versionTarget !== undefined && existsSync(entry.versionTarget);
    },
    forwardProblem: (entry) =>
      entry.role === 'pointer' ? '换新版的指针现场不是链接，不敢覆盖' : undefined,
    restore: (entry, link) => {
      if (entry.role === 'pointer') return;
      if (realDirAt(entry.path)) return;
      removePath(entry.path);
      if (entry.versionTarget !== undefined && existsSync(entry.versionTarget)) {
        link(generationLinkTarget(entry.path, entry.versionTarget), entry.path);
      }
    },
  },
  other: {
    intact: () => false,
    forwardProblem: (entry) =>
      entry.role === 'pointer'
        ? '换新版的指针现场不是链接，不敢覆盖'
        : `${entry.pkg ?? ''}：现场那条既不是链接也不是目录`,
    restore: () => {
      throw new Error('现场那条既不是链接也不是目录');
    },
  },
  carry: {
    intact: (entry) => {
      const from = entry.from ?? entry.path;
      return existsSync(from) || (entry.to !== undefined && existsSync(entry.to));
    },
    forwardProblem: () => undefined,
    restore: (entry) => {
      restoreCarryEntry(entry);
    },
  },
};

export function pointerEntryOf(pointer: UpdateJournalPointer): SnapshotEntry {
  return {
    role: 'pointer',
    kind: pointer.kind,
    path: pointer.path,
    ...(pointer.target === undefined ? {} : { target: pointer.target }),
  };
}

export function linkEntryOf(
  record: Pick<UpdateJournalRecord, 'from' | 'to' | 'versionDir' | 'carry'>,
  link: UpdateJournalLink,
): SnapshotEntry {
  const carry = record.carry.find((item) => item.from === link.path);
  const versionTarget = record.to === record.from ? join(record.versionDir, 'node_modules', link.pkg) : undefined;
  return {
    role: 'link',
    kind: link.kind,
    pkg: link.pkg,
    path: link.path,
    ...(link.target === undefined ? {} : { target: link.target }),
    ...(carry === undefined ? {} : { carry }),
    ...(versionTarget === undefined ? {} : { versionTarget }),
  };
}

export function carryEntryOf(carry: UpdateJournalCarry): SnapshotEntry {
  return {
    role: 'carry',
    kind: 'carry',
    pkg: carry.pkg,
    path: carry.from,
    from: carry.from,
    to: carry.to,
  };
}

export function entryIntact(entry: SnapshotEntry): boolean {
  return ENTRY_RULES[entry.kind].intact(entry);
}

export function forwardProblemOf(entry: SnapshotEntry): string | undefined {
  return ENTRY_RULES[entry.kind].forwardProblem(entry);
}

export function restoreEntry(entry: SnapshotEntry, options: RestoreEntryOptions = {}): void {
  const link = options.link ?? defaultLink;
  try {
    ENTRY_RULES[entry.kind].restore(entry, link);
  } catch (error) {
    if (options.onError !== undefined) {
      options.onError(messageOf(error));
      return;
    }
    throw error;
  }
}
