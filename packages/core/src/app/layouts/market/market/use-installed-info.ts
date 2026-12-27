import { useEffect, useState } from 'react';
import type { InstalledPackageInfo } from '@dsh-workbench/shared/contract/protocol/market-index';
import { readInstalledInfo } from '@/shared/hooks/data/market-queries';

export interface LoadedInfo {
  readonly pkg: string;
  readonly info: InstalledPackageInfo | null;
}

export type InstalledInfoRead =
  | { readonly kind: 'info'; readonly info: InstalledPackageInfo | null }
  | { readonly kind: 'failed' };

export async function readInstalledInfoSafely(pkg: string): Promise<InstalledInfoRead> {
  try {
    const response = await readInstalledInfo(pkg);
    return response.ok ? { kind: 'info', info: response.info } : { kind: 'failed' };
  } catch {
    return { kind: 'failed' };
  }
}

export function nextLoadedInfo(
  previous: LoadedInfo | null,
  pkg: string,
  read: InstalledInfoRead,
): LoadedInfo | null {
  if (read.kind === 'failed') return previous;
  return { pkg, info: read.info };
}

export function useInstalledInfo(pkg: string | undefined): InstalledPackageInfo | null {
  const key = pkg?.trim() ?? '';
  const [loaded, setLoaded] = useState<LoadedInfo | null>(null);
  useEffect(() => {
    if (key === '') return undefined;
    let live = true;
    void readInstalledInfoSafely(key).then((read) => {
      if (live) setLoaded((current) => nextLoadedInfo(current, key, read));
    });
    return () => {
      live = false;
    };
  }, [key]);
  return loaded !== null && loaded.pkg === key ? loaded.info : null;
}
