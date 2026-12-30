import type { DshHostContext } from '@dsh-workbench/shared/host-internal';
import {
  DIY_DEBUG_SERVICE,
  DIY_RECORD_SERVICE,
  MCP_TOOLS_SERVICE,
  PANEL_STATE_SERVICE,
  TOOLBOX_SERVICE,
  WORKBENCH_ADAPTERS,
  WORKBENCH_SEAM,
} from '@dsh-workbench/shared/host-internal';
import type {
  AdapterSet,
  DebugStore,
  McpToolsPort,
  PanelStateStore,
  RecordStore,
  Seam,
  ToolboxPort,
} from '@dsh-workbench/shared/host-internal';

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