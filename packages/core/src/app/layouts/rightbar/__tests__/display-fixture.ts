import { deriveMarketDisplay } from '../../market/market-rows/market-display';
import { targetIdOfRow } from '../../market/market-state/market-target';
import { emptyMarketSnapshot } from '../../market/market-rows/market-display';
import type { ClientFacts, MarketDisplayState } from '../../market/market-rows/market-display';
import type { MarketRow } from '../../market/market-rows/market-row-types';
import type { Pending } from '../../market/market-rows/market-pending-rows';

const REMOVING = new Set(['uninstall', 'remove-bundle', 'uninstall-plugin']);
const UPDATING = new Set(['update', 'update-bundle', 'install-version', 'update-plugin', 'update-workbench']);

function activityKindOf(action: Pending['action']): 'installing' | 'updating' | 'updating-deps' | 'removing' | 'migrating' | 'dismissing' {
  if (REMOVING.has(action)) return 'removing';
  if (UPDATING.has(action)) return 'updating';
  if (action === 'update-dependency') return 'updating-deps';
  if (action === 'migrate-workbench') return 'migrating';
  if (action === 'dismiss-followup') return 'dismissing';
  return 'installing';
}

function targetOfPending(pending: Pending): string {
  if (pending.row !== undefined) return targetIdOfRow(pending.row);
  if (pending.id.startsWith('unit:') || pending.id.startsWith('plugin:') || pending.id.startsWith('workbench:')) return pending.id;
  if (pending.id.startsWith('extension:') || pending.id.startsWith('lib:')) return `shared:${pending.id}`;
  return `unit:${pending.id}`;
}

export function displayOfPending(
  rows: readonly MarketRow[],
  pending: Pending | null,
  landed: boolean,
): MarketDisplayState {
  const now = Date.now();
  const snapshot = {
    ...emptyMarketSnapshot(),
    serverNow: now,
    activity:
      pending === null
        ? []
        : [
            {
              requestId: pending.id,
              target: targetOfPending(pending),
              kind: activityKindOf(pending.action),
              status: landed ? ('succeeded' as const) : ('working' as const),
              landing: 'none' as const,
              startedAt: pending.since ?? now,
              ...(pending.label === undefined ? {} : { label: pending.label }),
              ...(landed && REMOVING.has(pending.action) ? { result: 'removed' as const } : {}),
            },
          ],
  };
  const facts: ClientFacts = { clientSessionStartedAt: now };
  return deriveMarketDisplay({ snapshot: snapshot, facts: facts, rows: rows });
}
