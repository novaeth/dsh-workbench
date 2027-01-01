import type { DebugStore, RecordStore } from '@dsh-workbench/shared/host-internal/diy';
import type { RouteTable } from '@dsh-workbench/shared/host-internal/runtime';
import { now } from '@dsh-workbench/shared/host-internal/runtime';
import { DIY_DEBUG_ROUTE, DIY_RECORD_ROUTE } from '@dsh-workbench/shared/contract/protocol/panels';

export function diyDebugRoutes(store: DebugStore): RouteTable {
  return {
    [DIY_DEBUG_ROUTE]: () => ({ ok: true, state: store.live(now()) }),
  };
}

export function diyRecordRoutes(store: RecordStore): RouteTable {
  return {
    [DIY_RECORD_ROUTE]: () => ({ ok: true, state: store.live(now()) }),
  };
}
