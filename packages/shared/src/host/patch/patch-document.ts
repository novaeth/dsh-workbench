import { asRecord, isRecord } from '../../contract/guards.js';
import { escapeRegExp } from '../../lib/text.js';
import { isAlias, isMap, isScalar, isSeq, LineCounter, parseDocument, type Node, type ParsedNode } from 'yaml';

export interface PatchBlock {
  readonly key: string;
  readonly id: string;
  readonly insert: boolean;
  readonly body: string;
  readonly names: readonly string[];
}

export interface SpannedBlock extends PatchBlock {
  readonly from: number;
  readonly to: number;
  readonly nestedIds: readonly string[];
}

export interface ModuleRow {
  readonly id: string;
  readonly name: string;
}

export type MergeResult =
  | { readonly ok: true; readonly text: string; readonly written: string[]; readonly skipped: string[] }
  | { readonly ok: false; readonly reason: string };

export interface PatchDocument {
  blocks(): readonly SpannedBlock[];
  blockById(id: string): PatchBlock | undefined;
  blockDisabled(id: string): boolean;
  withBlockDisabled(id: string, disabled: boolean): string;
  moduleRows(): readonly ModuleRow[];
  replaceBlocks(blocks: readonly PatchBlock[]): string;
  appendBlocks(blocks: readonly PatchBlock[]): string;
  withoutBlocks(keys: ReadonlySet<string>): string;
  withModuleRows(rows: readonly ModuleRow[]): string;
  setModuleRowsDisabled(disabled: boolean): string;
  mergeBlocks(incoming: readonly PatchBlock[], overwrite: ReadonlySet<string>): MergeResult;
  text(): string;
}

export type PatchDocumentRead = { readonly ok: true; readonly document: PatchDocument } | { readonly ok: false; readonly reason: string };

export const MODULE_ROW_PREFIX = 'wb-';

const PARSE_PREFIX = 'cordis.patch.yml 无法解析：';
const GUARD = `      disabled: !!js "!ctx.get('workbenchSeam')"`;
const GUARD_LINE = /^\s+disabled:\s*!!js\b/;
const DISABLED_TRUE = /^\s+disabled:\s*true\s*$/;
const BLOCK_DISABLED_TRUE = /^[ \t]+disabled:[ \t]*true[ \t]*(?:#.*)?$/;
const jsTag = {
  tag: 'tag:yaml.org,2002:js',
  resolve: (source: string) => ({ __jsExpr: source }),
};

interface RowEntry {
  readonly id: string;
  readonly name: string;
  readonly disabled: unknown;
}

interface BlockEntry {
  readonly block: SpannedBlock;
  readonly rows: readonly RowEntry[];
  readonly needsTyped: boolean;
}

function scalarText(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}

function trimmedTail(lines: readonly string[]): readonly string[] {
  let end = lines.length;
  while (end > 0 && (lines[end - 1] ?? '').trim() === '') end -= 1;
  return lines.slice(0, end);
}

function stripCr(line: string): string {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

function collectNames(value: unknown, names: string[]): void {
  if (Array.isArray(value)) {
    for (const item of value) collectNames(item, names);
    return;
  }
  if (typeof value !== 'object' || value === null) return;
  for (const [key, item] of Object.entries(value)) {
    if (key === 'name') {
      const text = scalarText(item);
      if (text !== undefined) names.push(text);
    }
    collectNames(item, names);
  }
}

function insertIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const ids: string[] = [];
  for (const item of value) {
    const record = asRecord(item);
    const id = record === undefined ? undefined : scalarText(record['id']);
    if (id !== undefined) ids.push(id);
  }
  return ids;
}

function rowEntriesOf(record: Readonly<Record<string, unknown>> | undefined): readonly RowEntry[] {
  const insert = record?.['insert'];
  if (!Array.isArray(insert)) return [];
  const entries: RowEntry[] = [];
  for (const item of insert) {
    const row = asRecord(item);
    if (row === undefined) continue;
    const id = scalarText(row['id']);
    const name = scalarText(row['name']);
    if (id === undefined || name === undefined) continue;
    entries.push({ id, name, disabled: row['disabled'] });
  }
  return entries;
}

function isGuardValue(value: unknown): boolean {
  return isRecord(value) && '__jsExpr' in value;
}

function indicatorOffset(token: Node['srcToken'], index: number, fallback: number): number {
  if (token !== undefined && token.type === 'block-seq') {
    const item = token.items[index];
    const start = item?.start.find((one) => one.type === 'seq-item-ind');
    if (start !== undefined) return start.offset;
  }
  return fallback;
}

function endLineExclusive(lineCounter: LineCounter, offset: number): number {
  const pos = lineCounter.linePos(offset);
  return pos.col === 1 ? pos.line - 1 : pos.line;
}

function nodeNeedsTyped(node: ParsedNode): boolean {
  if (isAlias(node)) return true;
  if (!isMap(node)) return false;
  for (const pair of node.items) {
    const key = pair.key;
    if (key === null || key === undefined || !isScalar(key)) continue;
    if (key.value !== 'insert') continue;
    const value = pair.value;
    if (value === undefined || value === null) return false;
    if (isAlias(value)) return true;
    if (!isSeq(value)) return false;
    if (value.flow === true) return true;
    return value.items.some((item) => !isMap(item) || item.flow === true);
  }
  return false;
}

function isModuleBlock(nestedIds: readonly string[]): boolean {
  return nestedIds.length > 0 && nestedIds.every((id) => id.startsWith(MODULE_ROW_PREFIX));
}

function rowLines(rows: readonly ModuleRow[]): readonly string[] {
  return [
    '- insert:',
    ...rows.flatMap((row) => [`    - id: ${row.id}`, `      name: '${row.name}'`]),
  ];
}

function isSequenceText(text: string): boolean {
  const document = parseDocument(text, { logLevel: 'silent', customTags: [jsTag] });
  return document.errors.length === 0 && isSeq(document.contents);
}

function appendBlocksTo(text: string, blocks: readonly PatchBlock[]): string {
  const kept = text
    .split('\n')
    .filter((line) => line.trim() !== '[]')
    .join('\n')
    .replace(/\s+$/, '');
  let out = kept === '' ? '' : `${kept}\n`;
  for (const block of blocks) out += `\n${block.body}\n`;
  return out;
}

function lineDisabledLines(body: readonly string[], disabled: boolean, eol: string): readonly string[] {
  let guarded = false;
  for (const line of body) {
    if (GUARD_LINE.test(line)) guarded = true;
  }
  const next: string[] = [];
  for (let index = 0; index < body.length; index += 1) {
    const line = body[index] ?? '';
    if (GUARD_LINE.test(line)) {
      if (guarded) next.push(line);
      continue;
    }
    if (DISABLED_TRUE.test(line)) {
      if (disabled && !guarded) next.push(line);
      continue;
    }
    next.push(line);
    if (!/^\s+name:/.test(line)) continue;
    if (!disabled) {
      if (!guarded) next.push(`${GUARD}${eol}`);
      continue;
    }
    if (guarded) continue;
    let already = false;
    for (let ahead = index + 1; ahead < body.length; ahead += 1) {
      if (/^\s*-\s+id:/.test(body[ahead] ?? '')) break;
      if (DISABLED_TRUE.test(body[ahead] ?? '')) {
        already = true;
        break;
      }
    }
    if (!already) next.push(`      disabled: true${eol}`);
  }
  return next;
}

function trailingBlankLines(lines: readonly string[]): readonly string[] {
  let start = lines.length;
  while (start > 0 && (lines[start - 1] ?? '').trim() === '') start -= 1;
  return lines.slice(start);
}

function typedDisabledLines(entry: BlockEntry, disabled: boolean, eol: string): readonly string[] {
  const lines = ['- insert:'];
  for (const row of entry.rows) {
    lines.push(`    - id: ${row.id}`);
    lines.push(`      name: '${row.name}'`);
    if (!disabled) {
      lines.push(GUARD);
      continue;
    }
    lines.push(isGuardValue(row.disabled) ? GUARD : '      disabled: true');
  }
  return lines.map((line) => `${line}${eol}`);
}

export function readPatchDocument(text: string): PatchDocumentRead {
  const lineCounter = new LineCounter();
  const parsed = parseDocument(text, {
    lineCounter,
    logLevel: 'silent',
    customTags: [jsTag],
    keepSourceTokens: true,
  });
  if (parsed.errors.length > 0) {
    return { ok: false, reason: `${PARSE_PREFIX}${parsed.errors[0]?.message ?? '原因不明'}` };
  }
  const rawLines = text.split('\n');
  const raw = parsed.toJS() as unknown;
  const rawItems = Array.isArray(raw) ? raw : [];
  const root = parsed.contents;
  const nodes: readonly ParsedNode[] = isSeq(root) ? root.items : [];
  const rootToken = root?.srcToken;
  const entries: BlockEntry[] = [];
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (node === undefined) continue;
    const range = node.range;
    if (range === null || range === undefined) continue;
    const startOffset = indicatorOffset(rootToken, index, range[0]);
    const from = Math.max(0, lineCounter.linePos(startOffset).line - 1);
    let to = endLineExclusive(lineCounter, range[2]);
    if (to <= from) to = from + 1;
    while (to < rawLines.length && (rawLines[to] ?? '').trim() === '') to += 1;
    const body = trimmedTail(rawLines.slice(from, to).map(stripCr)).join('\n');
    if (body.trim() === '') continue;
    const record = asRecord(rawItems[index]);
    const topId = record === undefined ? undefined : scalarText(record['id']);
    const hasInsert = record !== undefined && Object.prototype.hasOwnProperty.call(record, 'insert');
    const insertValue = record?.['insert'];
    const insert = topId === undefined && hasInsert && (insertValue === null || Array.isArray(insertValue));
    const nestedIds = insertIds(insertValue);
    const names: string[] = [];
    collectNames(rawItems[index], names);
    const label = topId ?? nestedIds.join(', ');
    const key = topId !== undefined ? `id:${topId}` : insert ? `insert:${nestedIds.join(', ')}` : `block:${String(entries.length)}`;
    const block: SpannedBlock = {
      key,
      id: label === '' ? key : label,
      insert,
      body,
      names,
      from,
      to,
      nestedIds,
    };
    entries.push({ block, rows: rowEntriesOf(record), needsTyped: nodeNeedsTyped(node) });
  }
  const blocks = (): readonly SpannedBlock[] => entries.map((entry) => entry.block);
  const moduleRows = (): readonly ModuleRow[] => {
    const rows: ModuleRow[] = [];
    for (const item of rawItems) {
      const record = asRecord(item);
      const insert = record?.['insert'];
      if (!Array.isArray(insert)) continue;
      for (const nested of insert) {
        const row = asRecord(nested);
        const id = row?.['id'];
        const name = row?.['name'];
        if (typeof id !== 'string' || typeof name !== 'string' || !id.startsWith(MODULE_ROW_PREFIX)) continue;
        rows.push({ id, name });
      }
    }
    return rows;
  };
  const replaceBlocks = (incoming: readonly PatchBlock[]): string => {
    const wanted = new Map(incoming.map((block) => [block.key, block]));
    const spans = entries.map((entry) => entry.block).filter((span) => wanted.has(span.key));
    const lines = text.split('\n');
    for (const span of [...spans].reverse()) {
      const replacement = (wanted.get(span.key)?.body ?? '').split('\n');
      lines.splice(span.from, span.to - span.from, ...replacement);
    }
    return lines.join('\n');
  };
  const appendBlocks = (incoming: readonly PatchBlock[]): string => {
    return appendBlocksTo(text, incoming);
  };
  const withoutBlocks = (keys: ReadonlySet<string>): string => {
    const spans = entries.map((entry) => entry.block).filter((block) => keys.has(block.key));
    if (spans.length === 0) return text;
    const drop = new Set<number>();
    for (const span of spans) {
      for (let index = span.from; index < span.to; index += 1) drop.add(index);
    }
    const kept = rawLines.filter((_line, index) => !drop.has(index));
    const joined = kept.join('\n').replace(/\s+$/, '');
    return joined === '' ? '' : `${joined}\n`;
  };
  const withModuleRows = (rows: readonly ModuleRow[]): string => {
    const all = blocks();
    const ours = all.filter((block) => isModuleBlock(block.nestedIds));
    const foreign = new Set(
      all
        .filter((block) => !ours.includes(block))
        .flatMap((block) => block.nestedIds.filter((id) => id.startsWith(MODULE_ROW_PREFIX))),
    );
    const desired = rows.filter((row) => !foreign.has(row.id));
    const replacement = desired.length === 0 ? [] : [...rowLines(desired)];
    if (ours.length === 0) {
      if (desired.length === 0) return text;
      if (isSeq(root) && root.items.length === 0 && root.range !== null && root.range !== undefined) {
        return `${text.slice(0, root.range[0])}${replacement.join('\n')}\n${text.slice(root.range[1])}`;
      }
      const base = text === '' || text.endsWith('\n') ? text : `${text}\n`;
      const gap = base === '' || base.endsWith('\n\n') ? '' : '\n';
      return `${base}${gap}${replacement.join('\n')}\n`;
    }
    const output: string[] = [];
    let cursor = 0;
    for (const block of ours) {
      output.push(...rawLines.slice(cursor, block.from));
      if (block === ours[0]) output.push(...replacement);
      cursor = block.to;
    }
    output.push(...rawLines.slice(cursor));
    const first = output.findIndex((line) => line.trim() !== '');
    const kept = first === -1 ? [] : output.slice(first);
    const joined = kept.join('\n');
    const nextText = joined === '' ? '' : joined.endsWith('\n') ? joined : `${joined}\n`;
    return isSequenceText(nextText) ? nextText : `${nextText}[]\n`;
  };
  const setModuleRowsDisabled = (disabled: boolean): string => {
    const ours = entries.filter((entry) => isModuleBlock(entry.block.nestedIds));
    if (ours.length === 0) return text;
    const eol = text.includes('\r\n') ? '\r' : '';
    const output: string[] = [];
    let cursor = 0;
    for (const entry of ours) {
      const block = entry.block;
      output.push(...rawLines.slice(cursor, block.from));
      const body = rawLines.slice(block.from, block.to);
      if (entry.needsTyped) {
        const tail = trailingBlankLines(body);
        output.push(...typedDisabledLines(entry, disabled, eol), ...tail);
      } else {
        output.push(...lineDisabledLines(body, disabled, eol));
      }
      cursor = block.to;
    }
    output.push(...rawLines.slice(cursor));
    return output.join('\n');
  };
  const mergeBlocks = (incoming: readonly PatchBlock[], overwrite: ReadonlySet<string>): MergeResult => {
    const own = blocks();
    const mine = new Set(own.map((block) => block.key));
    const written: string[] = [];
    const skipped: string[] = [];
    const take: PatchBlock[] = [];
    for (const block of incoming) {
      if (!mine.has(block.key) || overwrite.has(block.key)) {
        take.push(block);
        written.push(block.id);
        continue;
      }
      skipped.push(block.id);
    }
    if (take.length === 0) return { ok: true, text, written, skipped };
    const replaced = replaceBlocks(take.filter((block) => mine.has(block.key)));
    const nextText = appendBlocksTo(replaced, take.filter((block) => !mine.has(block.key)));
    const check = readPatchDocument(nextText);
    if (!check.ok) return { ok: false, reason: check.reason };
    const expected = new Set([...mine, ...take.map((block) => block.key)]);
    const checked = check.document.blocks();
    if (checked.length !== expected.size || new Set(checked.map((block) => block.key)).size !== expected.size) {
      return { ok: false, reason: '写入前的自检没过：行的 id 会重复或丢行' };
    }
    return { ok: true, text: nextText, written, skipped };
  };
  const blockById = (id: string): PatchBlock | undefined =>
    blocks().find((block) => !block.insert && block.id === id);
  const blockDisabled = (id: string): boolean => {
    const block = blockById(id);
    if (block === undefined) return false;
    return block.body.split('\n').some((line) => BLOCK_DISABLED_TRUE.test(line));
  };
  const document: PatchDocument = {
    blocks,
    blockById,
    blockDisabled,
    withBlockDisabled: (id: string, disabled: boolean): string => withBlockDisabled(text, id, disabled),
    moduleRows,
    replaceBlocks,
    appendBlocks,
    withoutBlocks,
    withModuleRows,
    setModuleRowsDisabled,
    mergeBlocks,
    text: () => text,
  };
  return { ok: true, document };
}

export function withBlockDisabled(source: string, id: string, disabled: boolean): string {
  const lines = source.split('\n');
  const escaped = escapeRegExp(id);
  const startPattern = new RegExp(`^- id:[ \\t]*(?:"${escaped}"|${escaped})[ \\t]*(?:#.*)?\\r?$`);
  const from = lines.findIndex((line) => startPattern.test(line));
  if (from < 0) {
    if (!disabled) return source;
    const base = source
      .split('\n')
      .filter((line) => line.trim() !== '[]')
      .join('\n')
      .replace(/\s+$/, '');
    return `${base === '' ? '' : `${base}\n\n`}- id: ${id}\n  disabled: true\n`;
  }
  let to = from + 1;
  while (to < lines.length && !/^- /.test(lines[to] ?? '')) to += 1;
  const span = { from, to };
  if (disabled) {
    const next = [...lines];
    for (let index = span.from + 1; index < span.to; index += 1) {
      if (/^[ \t]+disabled:/.test(next[index] ?? '')) {
        next[index] = '  disabled: true';
        return `${next.join('\n').replace(/\s+$/, '')}\n`;
      }
    }
    let at = span.to;
    while (at > span.from + 1 && (next[at - 1] ?? '').trim() === '') at -= 1;
    next.splice(at, 0, '  disabled: true');
    return `${next.join('\n').replace(/\s+$/, '')}\n`;
  }
  const block = lines.slice(span.from, span.to).filter((line) => !/^[ \t]+disabled:/.test(line));
  const own = block.slice(1).filter((line) => line.trim() !== '' && !/^[ \t]*#/.test(line));
  if (own.length > 0) {
    const next = [...lines.slice(0, span.from), ...block, ...lines.slice(span.to)];
    return `${next.join('\n').replace(/\s+$/, '')}\n`;
  }
  let dropFrom = span.from;
  if (dropFrom > 0 && (lines[dropFrom - 1] ?? '').trim() === '') dropFrom -= 1;
  const next = [...lines.slice(0, dropFrom), ...lines.slice(span.to)];
  return `${next.join('\n').replace(/\s+$/, '')}\n`;
}

export function nestedIdsOf(body: string): readonly string[] {
  const read = readPatchDocument(body);
  if (!read.ok) return [];
  return read.document.blocks().flatMap((block) => block.nestedIds);
}
