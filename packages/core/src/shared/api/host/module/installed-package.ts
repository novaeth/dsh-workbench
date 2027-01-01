import { text as textOf } from '@dsh-workbench/shared/host-internal/guards';
import { authorTextOf } from '@dsh-workbench/shared/host-internal/supply';
import { isPackageName } from '@dsh-workbench/shared/host-internal/data';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DISCOVER_DOC_FILES, createDiscoverDocReader } from '../market/discover-doc';
import type {
  DiscoverDoc,
  DiscoverDocKind,
  InstalledPackageInfo,
} from '@dsh-workbench/shared/contract/protocol/market-index';

export interface InstalledPackageReaderOptions {
  readonly profileDir: string | null;
  readonly sharedLibsDir: string | null;
  readonly pluginDirOf?: ((pkg: string) => string | undefined) | undefined;
}

export interface InstalledPackageReader {
  info(pkg: string): InstalledPackageInfo | null;
  doc(pkg: string, version: string, kind: DiscoverDocKind): Promise<DiscoverDoc>;
}

interface Found {
  readonly dir: string;
  readonly manifest: Record<string, unknown>;
}

function keywordsOf(manifest: Record<string, unknown>): readonly string[] {
  const value = manifest['keywords'];
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value.flatMap((item) => {
        const text = textOf(item);
        return text === '' ? [] : [text];
      }),
    ),
  ];
}

function manifestOf(dir: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function safeName(pkg: string): boolean {
  const text = pkg.trim();
  if (!isPackageName(text)) return false;
  return !text.split('/').some((part) => part === '' || part === '.' || part === '..');
}

export function createInstalledPackageReader(
  options: InstalledPackageReaderOptions,
): InstalledPackageReader {
  const docs = createDiscoverDocReader();

  function dirsOf(pkg: string): readonly string[] {
    const dirs: string[] = [];
    const plugin = options.pluginDirOf?.(pkg);
    if (plugin !== undefined && existsSync(join(plugin, 'package.json'))) dirs.push(plugin);
    if (!safeName(pkg)) return dirs;
    if (options.profileDir !== null) dirs.push(join(options.profileDir, 'node_modules', pkg));
    if (options.sharedLibsDir !== null) dirs.push(join(options.sharedLibsDir, pkg));
    return [...new Set(dirs)];
  }

  function find(pkg: string, version: string | undefined, strict: boolean): Found | null {
    for (const dir of dirsOf(pkg)) {
      const manifest = manifestOf(dir);
      if (manifest === null) continue;
      if (strict && version !== undefined && version !== '' && textOf(manifest['version']) !== version) {
        continue;
      }
      return { dir, manifest };
    }
    return null;
  }

  function info(pkg: string): InstalledPackageInfo | null {
    const key = pkg.trim();
    if (key === '') return null;
    const found = find(key, undefined, false);
    if (found === null) return null;
    const version = textOf(found.manifest['version']);
    const description = textOf(found.manifest['description']);
    const author = authorTextOf(found.manifest);
    const homepage = textOf(found.manifest['homepage']);
    const next: InstalledPackageInfo = {
      pkg: key,
      ...(version === '' ? {} : { version }),
      ...(description === '' ? {} : { description }),
      ...(author === '' ? {} : { author }),
      ...(homepage === '' ? {} : { homepage }),
      keywords: keywordsOf(found.manifest),
    };
    return next;
  }

  function doc(pkg: string, version: string, kind: DiscoverDocKind): Promise<DiscoverDoc> {
    const key = pkg.trim();
    return docs.read(kind, version, {
      key: `${key}\u0000${version}`,
      read: () => {
        const found = find(key, version, true);
        if (found === null) return { state: 'missing' as const };
        const file = join(found.dir, DISCOVER_DOC_FILES[kind]);
        if (!existsSync(file)) return { state: 'missing' as const };
        return { state: 'text' as const, text: readFileSync(file, 'utf8') };
      },
    });
  }

  return { info, doc };
}
