import { gunzipSync, unzipSync } from 'fflate';
import { unpackTar } from 'modern-tar';


export type ArchiveKind = 'zip' | 'tar.gz';


export function archiveKindOf(name: string): ArchiveKind | undefined {
  const lower = name.trim().toLowerCase();
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) return 'tar.gz';
  if (lower.endsWith('.zip')) return 'zip';
  return undefined;
}

function normalizeEntryPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '');
}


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

async function readTarEntry(bytes: Uint8Array, wanted: string): Promise<Uint8Array | undefined> {
  const entries = await unpackTar(gunzipSync(bytes), {
    filter: (header) => header.type === 'file' || header.type === 'directory' || header.type === undefined,
  });
  const hit = pickOf(
    entries.map((entry) => ({ path: entry.header.name, data: entry.data })),
    wanted,
  );
  if (hit === undefined) return undefined;
  return hit.data === undefined ? new Uint8Array(0) : new Uint8Array(hit.data);
}

function readZipEntry(bytes: Uint8Array, wanted: string): Uint8Array | undefined {
  const files = unzipSync(bytes, { filter: (file) => !file.name.endsWith('/') });
  const hit = pickOf(
    Object.entries(files).map(([path, data]) => ({ path, data })),
    wanted,
  );
  return hit?.data;
}


export async function readArchiveEntry(options: {
  readonly bytes: Uint8Array;
  readonly entry: string;
  readonly kind: ArchiveKind;
}): Promise<Uint8Array | undefined> {
  return options.kind === 'zip'
    ? readZipEntry(options.bytes, options.entry)
    : readTarEntry(options.bytes, options.entry);
}
