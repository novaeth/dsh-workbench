import { messageOf } from '../../../contract/guards.js';
import { existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { linkDir, writeJsonFile, writeTextFile } from '../../runtime/fs/fs-write.js';
import { readJsonObject } from '../../runtime/fs/read-json.js';
import {
  generationPointerPackagePath,
  generationPointerSpec,
  writeGenerationPointer,
} from './generation-pointer.js';
import {
  carryEntryOf,
  forwardProblemOf,
  generationLinkTarget,
  linkEntryOf,
  pointerEntryOf,
  restoreEntry,
  type LinkFn,
} from './snapshot-restore.js';
import type { UpdateJournalRecord } from './update-journal-types.js';


export type ManifestRecord = Pick<
  UpdateJournalRecord,
  | 'from'
  | 'to'
  | 'profileDir'
  | 'versionDir'
  | 'manifestPath'
  | 'manifestText'
  | 'manifestDeps'
  | 'links'
  | 'pointer'
  | 'carry'
>;


export function restoreManifest(record: ManifestRecord): void {
  const deps = record.manifestDeps;
  if (deps === undefined) {
    writeTextFile(record.manifestPath, record.manifestText, { fsync: true });
    return;
  }
  const current = readManifestObject(record);
  const dependencies = { ...(dependenciesOf(current) ?? {}) };
  for (const [pkg, spec] of Object.entries(deps)) {
    if (spec === null) delete dependencies[pkg];
    else dependencies[pkg] = spec;
  }
  writeJsonFile(record.manifestPath, { ...current, dependencies }, { fsync: true });
}


export function rollForward(
  record: ManifestRecord,
  link: LinkFn = linkDir,
): { readonly ok: boolean; readonly detail: string } {
  const failures: string[] = [];
  if (record.pointer !== undefined) {
    const problem = forwardProblemOf(pointerEntryOf(record.pointer));
    if (problem !== undefined) return { ok: false, detail: problem };
  }
  const planned: { readonly link: UpdateJournalRecord['links'][number]; readonly target: string }[] = [];
  for (const link of record.links) {
    const problem = forwardProblemOf(linkEntryOf(record, link));
    if (problem !== undefined) {
      failures.push(problem);
      continue;
    }
    const target = join(record.versionDir, 'node_modules', link.pkg);
    if (!existsSync(target)) {
      failures.push(`${link.pkg}：新版本目录里找不到`);
      continue;
    }
    planned.push({ link, target });
  }
  if (failures.length > 0) return { ok: false, detail: `换新版的链接没补齐（${failures.join('；')}）` };
  if (record.pointer !== undefined) {
    try {
      writeGenerationPointer(record.profileDir, record.versionDir);
    } catch (error) {
      revertPointer(record);
      return { ok: false, detail: `换新版的指针没写成（${messageOf(error)}）` };
    }
  }

  const changed: typeof planned = [];
  const specs: Record<string, string> = {};
  for (const item of planned) {
    changed.push(item);
    try {
      const target = record.pointer === undefined ? item.target : generationPointerPackagePath(record.profileDir, item.link.pkg);
      link(generationLinkTarget(item.link.path, target), item.link.path);
      specs[item.link.pkg] =
        record.pointer === undefined ? linkSpecOf(record.profileDir, item.target) : generationPointerSpec(item.link.pkg);
    } catch (error) {
      failures.push(`${item.link.pkg}：${messageOf(error)}`);
      break;
    }
  }
  if (failures.length > 0) {
    revertPointer(record);
    for (const item of changed.reverse()) revertLink(record, item.link, link);
    return { ok: false, detail: `换新版的链接没补齐（${failures.join('；')}）` };
  }
  try {
    const current = readJsonObject(record.manifestPath);
    if (current === undefined) throw new Error('清单读不出来');
    const dependencies = { ...(dependenciesOf(current) ?? {}) };
    for (const [pkg, spec] of Object.entries(specs)) dependencies[pkg] = spec;
    writeJsonFile(record.manifestPath, { ...current, dependencies }, { fsync: true });
  } catch (error) {
    revertPointer(record);
    for (const item of changed.reverse()) revertLink(record, item.link, link);
    return { ok: false, detail: `换新版的清单没写成（${messageOf(error)}）` };
  }
  return { ok: true, detail: `已经按 ${record.to} 补好链接与清单` };
}

function revertPointer(record: ManifestRecord): void {
  const pointer = record.pointer;
  if (pointer === undefined) return;
  restoreEntry(pointerEntryOf(pointer), { onError: () => {} });
}

function revertLink(record: ManifestRecord, link: UpdateJournalRecord['links'][number], apply: LinkFn): void {
  restoreEntry(linkEntryOf(record, link), { link: apply, onError: () => {} });
  if (link.kind !== 'dir') return;
  const carried = record.carry.find((item) => item.from === link.path);
  if (carried !== undefined) restoreEntry(carryEntryOf(carried), { link: apply, onError: () => {} });
}

function linkSpecOf(profileDir: string, target: string): string {
  return `link:${relative(profileDir, target).split(sep).join('/')}`;
}

function readManifestObject(record: ManifestRecord): Readonly<Record<string, unknown>> {
  const current = readJsonObject(record.manifestPath);
  if (current !== undefined) return current;
  try {
    const parsed: unknown = JSON.parse(record.manifestText);
    if (typeof parsed === 'object' && parsed !== null) return parsed as Readonly<Record<string, unknown>>;
  } catch {
    // 落到下面统一报错
  }
  throw new Error('清单读不出来');
}

function dependenciesOf(manifest: Readonly<Record<string, unknown>>): Record<string, unknown> | undefined {
  const table = manifest['dependencies'];
  if (typeof table !== 'object' || table === null || Array.isArray(table)) return undefined;
  return { ...(table as Readonly<Record<string, unknown>>) };
}

