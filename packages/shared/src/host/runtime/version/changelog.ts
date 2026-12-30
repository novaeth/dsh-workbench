import { now as clockNow } from '../time.js';
import dayjs from 'dayjs';
import {
  changelogBodyOf,
  changelogHasEntry as parseHasEntry,
  changelogLines,
  changelogSectionBody,
  changelogSectionRange,
  changelogSections,
  changelogVersion as parseVersion,
  isChangelogHeading,
  normalizeChangelogText as normalizeText,
} from './changelog-parse.mjs';

export const CHANGELOG_FILE = 'CHANGELOG.md';

export const CHANGELOG_KINDS = ['added', 'changed', 'fixed', 'removed', 'security', 'deprecated'] as const;

export type ChangelogKind = (typeof CHANGELOG_KINDS)[number];

export interface ChangelogSection {
  readonly version: string;
  readonly body: string;
}

export interface ChangelogEntryOptions {
  readonly version: string;
  readonly kind?: ChangelogKind | undefined;
  readonly note: string;
  readonly date?: string | undefined;
}

const KIND_LABELS: Readonly<Record<ChangelogKind, string>> = {
  added: '✨ 新增',
  changed: '⚡ 改进',
  fixed: '🐛 修复',
  removed: '🗑️ 移除',
  security: '🔒 安全',
  deprecated: '⚠️ 弃用',
};

const SUBSECTION = /^###[ \t]/;

export function changelogVersion(value: string): string {
  return parseVersion(value);
}

export function changelogDate(now: Date = new Date(clockNow())): string {
  return dayjs(now).format('YYYY-MM-DD');
}

export function normalizeChangelogText(text: string): string {
  return normalizeText(text);
}

export function changelogSkeleton(): string {
  return '# 更新日志\n';
}

export function parseChangelog(text: string): readonly ChangelogSection[] {
  return changelogSections(text).map((one: { readonly version: string; readonly rows: readonly string[] }) => ({
    version: one.version,
    body: changelogBodyOf(one.rows),
  }));
}

export function changelogSectionOf(text: string, version: string): string | undefined {
  return changelogSectionBody(text, version);
}

export function changelogHasEntry(text: string, version: string): boolean {
  return parseHasEntry(text, version);
}

function bulletsOf(note: string): string[] {
  return note
    .split('\n')
    .map((one) => one.trim())
    .filter((one) => one !== '')
    .map((one) => `- ${one}`);
}

function blockOf(options: ChangelogEntryOptions, label: string, bullets: readonly string[]): string[] {
  const date = (options.date ?? '').trim();
  return [
    `## v${changelogVersion(options.version)}`,
    ...(date === '' ? [] : ['', `\`${date}\``]),
    '',
    `### ${label}`,
    '',
    ...bullets,
  ];
}

function insertBlock(rows: readonly string[], at: number, block: readonly string[]): string[] {
  const before = rows.slice(0, at);
  while (before.length > 0 && (before[before.length - 1] ?? '').trim() === '') before.pop();
  const after = rows.slice(at);
  while (after.length > 0 && (after[0] ?? '').trim() === '') after.shift();
  const out = [...before];
  if (out.length > 0) out.push('');
  out.push(...block);
  if (after.length > 0) {
    out.push('');
    out.push(...after);
  }
  return out;
}

function newSectionAt(rows: readonly string[]): number {
  for (let index = 0; index < rows.length; index += 1) {
    if (/^##[ \t]+\[?unreleased\]?[ \t]*$/i.test(rows[index] ?? '')) {
      for (let next = index + 1; next < rows.length; next += 1) {
        if (isChangelogHeading(rows[next] ?? '')) return next;
      }
      return rows.length;
    }
  }
  for (let index = 0; index < rows.length; index += 1) {
    if (isChangelogHeading(rows[index] ?? '')) return index;
  }
  return rows.length;
}

export function appendChangelogEntry(text: string, options: ChangelogEntryOptions): string {
  const kind: ChangelogKind = options.kind ?? 'changed';
  const label = KIND_LABELS[kind];
  const bullets = bulletsOf(options.note);
  if (bullets.length === 0) return normalizeChangelogText(text);
  const blocks = blockOf(options, label, bullets);
  const source = normalizeChangelogText(text).trim() === '' ? changelogSkeleton() : normalizeChangelogText(text);
  const rows: string[] = changelogLines(source);
  const range = changelogSectionRange(rows, options.version);
  if (range === undefined) return `${insertBlock(rows, newSectionAt(rows), blocks).join('\n').replace(/\n+$/, '')}\n`;
  let subsection = -1;
  for (let index = range.start + 1; index < range.end; index += 1) {
    const heading = (rows[index] ?? '').trim();
    if (SUBSECTION.test(heading) && heading.includes(label)) {
      subsection = index;
      break;
    }
  }
  if (subsection === -1) {
    const out = [...rows];
    out.splice(range.end, 0, '', `### ${label}`, '', ...bullets);
    return `${normalizeWhitespace(out)}\n`;
  }
  let end = range.end;
  for (let index = subsection + 1; index < range.end; index += 1) {
    if (SUBSECTION.test(rows[index] ?? '')) {
      end = index;
      break;
    }
  }
  const out = [...rows];
  let at = end;
  while (at > subsection + 1 && (out[at - 1] ?? '').trim() === '') at -= 1;
  out.splice(at, 0, ...bullets);
  return `${normalizeWhitespace(out)}\n`;
}

export interface ChangelogPlan {
  readonly action: 'kept' | 'written';
  readonly version: string;
  readonly text: string;
  readonly section: string;
}

export function planChangelog(text: string, options: ChangelogEntryOptions): ChangelogPlan | undefined {
  const source = normalizeChangelogText(text);
  const version = changelogVersion(options.version);
  const section = changelogSectionOf(source, version);
  if (section !== undefined && changelogHasEntry(source, version)) {
    return { action: 'kept', version, text: source, section };
  }
  if (bulletsOf(options.note).length === 0) return undefined;
  const next = appendChangelogEntry(source, options);
  return { action: 'written', version, text: next, section: changelogSectionOf(next, version) ?? '' };
}

function normalizeWhitespace(rows: readonly string[]): string {
  const out: string[] = [];
  for (const row of rows) {
    if (row.trim() === '' && out.length > 0 && (out[out.length - 1] ?? '').trim() === '') continue;
    out.push(row);
  }
  return out.join('\n').replace(/\n+$/, '');
}
