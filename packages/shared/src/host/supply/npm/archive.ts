import { gunzipSync, inflateRawSync } from 'node:zlib';

/**
 * 认得的归档格式：发布产物里最常见的那两种。
 */
export type ArchiveKind = 'zip' | 'tar.gz';

/**
 * 按文件名猜归档格式。
 * @param name 资产名（含扩展名）。
 * @returns 认得的格式；猜不出就是 `undefined`。
 */
export function archiveKindOf(name: string): ArchiveKind | undefined {
  const lower = name.trim().toLowerCase();
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) return 'tar.gz';
  if (lower.endsWith('.zip')) return 'zip';
  return undefined;
}

function normalizeEntryPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '');
}

/**
 * 从归档的路径表里挑出「声明的那个文件」：先找完全相等的；没有再剥掉唯一的那层顶层目录
 * （绝大多数发布产物打出来是 `gh_2.106.0_macOS_arm64/bin/gh`，而声明只写 `bin/gh`）。
 * @param paths 归档里的全部路径。
 * @param wanted 声明的路径，例如 `bin/gh`。
 * @returns 归档里对应的那条路径；对不上就是 `undefined`。
 */
export function pickArchiveEntry(paths: readonly string[], wanted: string): string | undefined {
  const pairs = paths.map((path) => [normalizeEntryPath(path), path] as const);
  const right = normalizeEntryPath(wanted).replace(/^\/+/, '');
  if (right === '') return undefined;
  const exact = pairs.find(([path]) => path === right);
  if (exact !== undefined) return exact[1];
  const tops = new Set(pairs.map(([path]) => path.split('/')[0] ?? ''));
  if (tops.size !== 1) return undefined;
  const top = [...tops][0];
  if (top === undefined || top === '') return undefined;
  return pairs.find(([path]) => path === `${top}/${right}`)?.[1];
}

function textOf(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

function cutAtNul(text: string): string {
  const at = text.indexOf('\u0000');
  return at < 0 ? text : text.slice(0, at);
}

function octalAt(block: Uint8Array, from: number, length: number): number {
  const raw = cutAtNul(textOf(block.subarray(from, from + length))).trim();
  if (raw === '') return 0;
  const value = Number.parseInt(raw, 8);
  return Number.isFinite(value) ? value : 0;
}

interface TarEntry {
  readonly path: string;
  readonly size: number;
  readonly bodyAt: number;
}

function tarEntriesOf(raw: Uint8Array): readonly TarEntry[] {
  const entries: TarEntry[] = [];
  let at = 0;
  let longName: string | undefined;
  while (at + 512 <= raw.length) {
    const header = raw.subarray(at, at + 512);
    if (header.every((byte) => byte === 0)) break;
    const size = octalAt(header, 124, 12);
    const type = String.fromCharCode(header[156] ?? 0);
    const bodyAt = at + 512;
    const body = raw.subarray(bodyAt, bodyAt + size);
    if (type === 'L') {
      longName = cutAtNul(textOf(body));
    } else if (type === 'x' || type === 'g') {
      const match = /(?:^|\n)\d+ path=([^\n]+)/.exec(textOf(body));
      if (match?.[1] !== undefined) longName = match[1];
    } else {
      const name = cutAtNul(textOf(header.subarray(0, 100)));
      const prefix = cutAtNul(textOf(header.subarray(345, 500)));
      const path = longName ?? (prefix === '' ? name : `${prefix}/${name}`);
      longName = undefined;
      if (type === '0' || type === '\u0000' || type === '7' || type === '5') {
        entries.push({ path, size, bodyAt });
      }
    }
    at = bodyAt + Math.ceil(size / 512) * 512;
  }
  return entries;
}

function pickOf<T extends { readonly path: string }>(
  entries: readonly T[],
  wanted: string,
): T | undefined {
  const path = pickArchiveEntry(
    entries.map((entry) => entry.path),
    wanted,
  );
  if (path === undefined) return undefined;
  return entries.find((entry) => entry.path === path);
}

function readTarEntry(bytes: Uint8Array, wanted: string): Uint8Array | undefined {
  const raw = gunzipSync(Buffer.from(bytes));
  const hit = pickOf(tarEntriesOf(new Uint8Array(raw)), wanted);
  if (hit === undefined) return undefined;
  return new Uint8Array(raw.subarray(hit.bodyAt, hit.bodyAt + hit.size));
}

function u16(bytes: Uint8Array, at: number): number {
  return (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8);
}

function u32(bytes: Uint8Array, at: number): number {
  return u16(bytes, at) + u16(bytes, at + 2) * 0x10000;
}

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;

interface ZipEntry {
  readonly path: string;
  readonly method: number;
  readonly compressedSize: number;
  readonly localAt: number;
}

function zipEntriesOf(bytes: Uint8Array): readonly ZipEntry[] {
  let eocd = -1;
  for (let at = bytes.length - 22; at >= 0; at -= 1) {
    if (u32(bytes, at) === EOCD) {
      eocd = at;
      break;
    }
  }
  if (eocd < 0) throw new Error('这不是一个完整的 zip（没有中央目录）');
  const count = u16(bytes, eocd + 10);
  let at = u32(bytes, eocd + 16);
  const entries: ZipEntry[] = [];
  for (let index = 0; index < count; index += 1) {
    if (u32(bytes, at) !== CENTRAL) throw new Error('zip 中央目录读不下去了');
    const method = u16(bytes, at + 10);
    const compressedSize = u32(bytes, at + 20);
    const nameLength = u16(bytes, at + 28);
    const extraLength = u16(bytes, at + 30);
    const commentLength = u16(bytes, at + 32);
    const localAt = u32(bytes, at + 42);
    const path = textOf(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.push({ path, method, compressedSize, localAt });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function readZipEntry(bytes: Uint8Array, wanted: string): Uint8Array | undefined {
  const hit = pickOf(
    zipEntriesOf(bytes).filter((entry) => !entry.path.endsWith('/')),
    wanted,
  );
  if (hit === undefined) return undefined;
  const nameLength = u16(bytes, hit.localAt + 26);
  const extraLength = u16(bytes, hit.localAt + 28);
  const start = hit.localAt + 30 + nameLength + extraLength;
  const body = bytes.subarray(start, start + hit.compressedSize);
  if (hit.method === 0) return new Uint8Array(body);
  if (hit.method === 8) return new Uint8Array(inflateRawSync(Buffer.from(body)));
  throw new Error(`这个 zip 用了不认的压缩方式（${hit.method}）`);
}

/**
 * 从一个归档里取出声明的那个文件。
 * @param options 归档字节、要找的路径与归档格式。
 * @returns 文件内容；归档里没有就是 `undefined`。
 */
export async function readArchiveEntry(options: {
  readonly bytes: Uint8Array;
  readonly entry: string;
  readonly kind: ArchiveKind;
}): Promise<Uint8Array | undefined> {
  return options.kind === 'zip'
    ? readZipEntry(options.bytes, options.entry)
    : readTarEntry(options.bytes, options.entry);
}
