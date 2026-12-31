import type { HostOs } from '../../../contract/protocol/platform.js';
import { primaryBridgeIssueOf } from '../../../lib/bridge/bridge-issue-order.js';
import { quoteShellArgFor } from '../ops/shell-text.js';

export function bridgeFixOf(command: string, issues: readonly string[], platform: HostOs): string | undefined {
  const token = quoteShellArgFor(command, platform);
  switch (primaryBridgeIssueOf(issues)) {
    case 'daemon-stale':
      return `${token} daemon stop && ${token} daemon restart`;
    case 'profile-stale':
    case 'profile':
      return `${token} profile list`;
    case 'daemon':
      return `${token} daemon restart`;
    default:
      return undefined;
  }
}
