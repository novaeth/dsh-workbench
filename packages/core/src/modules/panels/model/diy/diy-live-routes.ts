import type { DebugStore, RecordStore, RouteTable } from '@dsh-workbench/shared/host-internal';
import { DIY_DEBUG_ROUTE, DIY_RECORD_ROUTE } from '@dsh-workbench/shared/contract/protocol/panels';

export function diyDebugRoutes(store: DebugStore): RouteTable {
  return {
    [DIY_DEBUG_ROUTE]: () => ({ ok: true, state: store.live(Date.now()) }),
  };
}

export function diyRecordRoutes(store: RecordStore): RouteTable {
  return {
    [DIY_RECORD_ROUTE]: () => ({ ok: true, state: store.live(Date.now()) }),
  };
}
