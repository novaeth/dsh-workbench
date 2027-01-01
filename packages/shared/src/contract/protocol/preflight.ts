export const PREFLIGHT_SNAPSHOT_FILE = 'preflight.json';

export function preflightSnapshotPathOf(root: string): string {
  if (root === '') return PREFLIGHT_SNAPSHOT_FILE;
  if (root.endsWith('/') || root.endsWith('\\')) return `${root}${PREFLIGHT_SNAPSHOT_FILE}`;
  return `${root}${root.includes('\\') ? '\\' : '/'}${PREFLIGHT_SNAPSHOT_FILE}`;
}

export const preflightEvidencePathOf = preflightSnapshotPathOf;
