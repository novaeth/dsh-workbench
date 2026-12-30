import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import { WORKBENCH_ADAPTERS } from '@dsh-workbench/shared/host-internal/adapters';
import {
  DIY_DEBUG_SERVICE,
  DIY_RECORD_SERVICE,
  MCP_TOOLS_SERVICE,
  PANEL_STATE_SERVICE,
  TOOLBOX_SERVICE,
} from '@dsh-workbench/shared/host-internal/base';
import { WORKBENCH_SEAM } from '@dsh-workbench/shared/host-internal/seam';
import type { AdapterSet, McpToolsPort, ToolboxPort } from '@dsh-workbench/shared/host-internal/adapters';
import type { DebugStore, RecordStore } from '@dsh-workbench/shared/host-internal/diy';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import type { PanelStateStore } from '@dsh-workbench/shared/host-internal/unit';

export interface HostPorts {
  [WORKBENCH_ADAPTERS]: AdapterSet;
  [WORKBENCH_SEAM]: Seam;
  [PANEL_STATE_SERVICE]: PanelStateStore;
  [TOOLBOX_SERVICE]: ToolboxPort;
  [MCP_TOOLS_SERVICE]: McpToolsPort;
  [DIY_DEBUG_SERVICE]: DebugStore;
  [DIY_RECORD_SERVICE]: RecordStore;
}

export type HostPortKey = keyof HostPorts;

export function portOf<K extends HostPortKey>(
  ctx: DshHostContext,
  key: K,
  strict?: boolean,
): HostPorts[K] | undefined {
  return ctx.get(key, strict) as HostPorts[K] | undefined;
}

export function providePort<K extends HostPortKey>(ctx: DshHostContext, key: K, value: HostPorts[K]): void {
  ctx.provide(key, value);
}