import * as fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import dayjs from 'dayjs';
import { now, workbenchRoot, writeTextFileExclusive } from '@dsh-workbench/shared/host-internal';

const STAGING_ROOT = 'dsh-wb-release';

function safeOf(text: string): string {
  return text.replace(/[^A-Za-z0-9._-]+/g, '-');
}

function keyOf(text: string): string {
  const hash = createHash('sha256').update(text).digest('hex').slice(0, 12);
  const safe = safeOf(text).slice(0, 32);
  return `${safe}-${hash}`;
}

function inside(base: string, target: string): boolean {
  const rel = relative(fs.realpathSync(base), fs.realpathSync(target));
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function stagingRoot(): string {
  return join(tmpdir(), STAGING_ROOT);
}

export function stagingDirOf(unit: string, target: string, workspace: string): string {
  const canonical = fs.existsSync(workspace) ? fs.realpathSync(workspace) : workspace;
  return join(stagingRoot(), keyOf(canonical), keyOf(unit), keyOf(target));
}

export function journalFileOf(staging: string, unit: string): string {
  return join(staging, 'releases', `${safeOf(unit)}.json`);
}

export function prepareStaging(unit: string, target: string, workspace: string, resume: boolean): string {
  const staging = stagingDirOf(unit, target, workspace);
  if (!resume) fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(staging, { recursive: true });
  if (resume) seedJournal(staging, unit);
  return staging;
}

function seedJournal(staging: string, unit: string): void {
  const to = journalFileOf(staging, unit);
  if (fs.existsSync(to)) return;
  const from = join(workbenchRoot(), 'releases', `${unit}.json`);
  if (!fs.existsSync(from)) return;
  fs.mkdirSync(dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

export function cleanupStaging(unit: string, target: string, workspace: string): void {
  fs.rmSync(stagingDirOf(unit, target, workspace), { recursive: true, force: true });
}

function regularFileAt(file: string): boolean {
  const stat = fs.lstatSync(file);
  return stat.isFile() && !stat.isSymbolicLink();
}

function adoptable(file: string): boolean {
  if (!fs.existsSync(file) || !regularFileAt(file)) return false;
  const root = join(workbenchRoot(), 'artifacts');
  fs.mkdirSync(root, { recursive: true });
  return inside(root, file) || inside(stagingRoot(), file);
}

export function adoptTarballFile(file: string, unit: string): string | undefined {
  if (file === '') return undefined;
  if (!adoptable(file)) return undefined;
  const root = join(workbenchRoot(), 'artifacts');
  const dir = join(root, safeOf(unit));
  fs.mkdirSync(dir, { recursive: true });
  const dest = join(dir, basename(file));
  if (!inside(root, dir) || !inside(root, dirname(dest))) return undefined;
  if (dest === file) return dest;
  fs.copyFileSync(file, dest);
  return dest;
}

export function mirrorJournal(staging: string, unit: string): void {
  const from = journalFileOf(staging, unit);
  if (!fs.existsSync(from)) return;
  const to = join(workbenchRoot(), 'releases', `${unit}.json`);
  fs.mkdirSync(dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

export function releaseJournalOf(unit: string): { readonly at: number; readonly name: string } | undefined {
  const file = join(workbenchRoot(), 'releases', safeOf(unit) + '.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as { at?: unknown; name?: unknown };
    const at = typeof parsed.at === 'string' ? dayjs(parsed.at).valueOf() : Number.NaN;
    return Number.isFinite(at) && typeof parsed.name === 'string' ? { at, name: parsed.name } : undefined;
  } catch {
    return undefined;
  }
}

export interface ReleaseLock {
  readonly path: string;
  readonly nonce: string;
}

const STALE_MS = 30 * 60 * 1000;

function canonicalOf(workspace: string): string {
  return fs.existsSync(workspace) ? fs.realpathSync(workspace) : workspace;
}

export function releaseLockPathOf(unit: string, target: string, workspace: string): string {
  const key = `${keyOf(canonicalOf(workspace))}-${keyOf(unit)}-${keyOf(target)}`;
  return join(workbenchRoot(), 'locks', `${key}.lock`);
}

function issuedAtOf(path: string): number | undefined {
  const match = /"at"\s*:\s*(\d+)/.exec(fs.readFileSync(path, 'utf8'));
  return match === null ? undefined : Number(match[1]);
}

function staleOf(path: string): boolean {
  if (!fs.existsSync(path)) return false;
  const at = issuedAtOf(path);
  return at !== undefined && now() - at > STALE_MS;
}

export function acquireReleaseLock(unit: string, target: string, workspace: string): ReleaseLock | undefined {
  const path = releaseLockPathOf(unit, target, workspace);
  if (staleOf(path)) fs.rmSync(path, { force: true });
  const nonce = randomUUID();
  const body = JSON.stringify({ pid: process.pid, nonce, unit, target, at: now() });
  if (!writeTextFileExclusive(path, body)) return undefined;
  return { path, nonce };
}

export function releaseReleaseLock(lock: ReleaseLock | undefined): void {
  if (lock === undefined || !fs.existsSync(lock.path)) return;
  if (!fs.readFileSync(lock.path, 'utf8').includes(lock.nonce)) return;
  fs.rmSync(lock.path, { force: true });
}
