export const BRIDGE_ISSUE_ORDER = [
  'daemon-stale',
  'daemon',
  'extension-incompatible',
  'extension',
  'profile',
  'profile-stale',
  'unknown',
] as const;

export type BridgeIssue = (typeof BRIDGE_ISSUE_ORDER)[number];

export function bridgeIssuesInOrder(issues: Iterable<string>): BridgeIssue[] {
  const present = new Set(issues);
  return BRIDGE_ISSUE_ORDER.filter((issue) => present.has(issue));
}

export function primaryBridgeIssueOf(issues: readonly string[]): string | undefined {
  return BRIDGE_ISSUE_ORDER.find((issue) => issues.includes(issue)) ?? issues[0];
}
