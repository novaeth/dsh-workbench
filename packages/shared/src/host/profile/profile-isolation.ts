export const ISOLATION_BLOCK_IDS: ReadonlySet<string> = new Set([
  'session-persistence-jsonl',
  'storage-json',
  'attachment-local',
  'sandbox-policy',
]);

export const DATA_ROOT_BLOCK_IDS: ReadonlySet<string> = new Set([
  'session-persistence-jsonl',
  'storage-json',
  'attachment-local',
]);

export const OWN_WORKBENCH_ROOT = /DSH_WORKBENCH_HOME|dshHomePath\(\s*['"]workbench/;

export const STALE_SANDBOX_ROOT =
  /workspaceRoot: !!js (?:process\.env\.DSH_WORKBENCH_HOME \?\? )?dshHomePath\(\s*['"]workbench['"]\)/;

export function rewriteProfileHome(body: string, profile: string): string {
  if (profile === '' || profile === 'workbench') return body;
  return body.replace(/(dshHomePath\(\s*['"])workbench(?=[/'"])/g, `$1${profile}`);
}

export function ownsWorkbenchRoot(body: string): boolean {
  return OWN_WORKBENCH_ROOT.test(body);
}

export function staleSandboxOf(body: string): boolean {
  return STALE_SANDBOX_ROOT.test(body);
}
