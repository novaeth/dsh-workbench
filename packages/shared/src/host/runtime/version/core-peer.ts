import type { ModuleUpdateBlock } from '../../../contract/protocol/bundle-install.js';
import type { DiscoverCompat } from '../../../contract/protocol/market-index.js';
import { checkVersionRange } from './version-range.js';

export type CorePeerVerdict = 'none' | 'satisfied' | 'unsatisfied' | 'malformed' | 'unknown';

export function corePeerOfManifest(
  manifest: { readonly peerDependencies?: unknown } | undefined,
): string | undefined {
  const peers = manifest?.peerDependencies;
  if (typeof peers !== 'object' || peers === null || Array.isArray(peers)) return undefined;
  const range = (peers as Readonly<Record<string, unknown>>)['@dsh-workbench/core'];
  return typeof range === 'string' && range.trim() !== '' ? range.trim() : undefined;
}

export function corePeerVerdictOf(
  peer: string | undefined,
  runningVersion: string | undefined,
): CorePeerVerdict {
  const range = peer?.trim() ?? '';
  if (range === '') return 'none';
  if (runningVersion === undefined || runningVersion.trim() === '') return 'unknown';
  const verdict = checkVersionRange(range, runningVersion);
  if (verdict === 'satisfied') return 'satisfied';
  if (verdict === 'malformed') return 'malformed';
  return 'unsatisfied';
}

export function corePeerCompatOf(verdict: CorePeerVerdict): DiscoverCompat {
  if (verdict === 'unsatisfied') return 'incompatible';
  if (verdict === 'malformed' || verdict === 'unknown') return 'unknown';
  return 'ok';
}

export function corePeerBlockOf(
  peer: string | undefined,
  runningVersion: string | undefined,
): ModuleUpdateBlock | undefined {
  const verdict = corePeerVerdictOf(peer, runningVersion);
  if (verdict === 'none' || verdict === 'satisfied') return undefined;
  if (verdict === 'unsatisfied') {
    return {
      kind: 'needs-workbench',
      requirements: { '@dsh-workbench/core': peer?.trim() ?? '' },
      runtimeVersion: runningVersion?.trim() ?? '',
    };
  }
  return { kind: 'unverified' };
}
