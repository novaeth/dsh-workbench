import type { ApprovalCall, DebugState } from '@dsh-workbench/shared/host';
import { debugPrecheckOf } from '../diy-browser/diy-debug-tools';
import {
  DIY_DEBUG_START_TOOL,
  DIY_RECORD_PREPARE_TOOL,
  MODULES_INSTALL_TOOL,
  MODULES_UNINSTALL_TOOL,
  MODULES_UNINSTALL_PLUGIN_TOOL,
  MODULES_UPDATE_PLUGIN_TOOL,
  MODULES_UPDATE_TOOL,
  PANELS_HIDE_TOOL,
  PANELS_MOVE_TOOL,
  PANELS_SHOW_TOOL,
} from '../../unit';

export interface PanelApprovalProbes {
  readonly switchDenyOf?: ((id: string) => string | undefined) | undefined;
  readonly moduleDenyOf?: ((unit: string) => string | undefined) | undefined;
  readonly debugOf?: (() => DebugState | null) | undefined;
  readonly debugUnitsOf?: (
    workspace: string | undefined,
    session: string | undefined,
  ) => readonly string[];
  readonly pluginDenyOf?: ((name: string, updating: boolean) => string | undefined) | undefined;
  readonly recordUrlDenyOf?:
    | ((ask: {
        readonly unit: string;
        readonly url: string;
        readonly workspace?: string | undefined;
        readonly session?: string | undefined;
      }) => string | undefined)
    | undefined;
}

const SWITCH_ROWS: readonly string[] = [PANELS_SHOW_TOOL, PANELS_HIDE_TOOL, PANELS_MOVE_TOOL];

const MODULE_ROWS: readonly string[] = [MODULES_INSTALL_TOOL, MODULES_UPDATE_TOOL, MODULES_UNINSTALL_TOOL];

function textOf(call: ApprovalCall, key: string): string {
  const raw = call.arguments;
  const value = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>)[key] : undefined;
  return typeof value === 'string' ? value.trim() : '';
}

function debugUnitDenyOf(call: ApprovalCall, probes: PanelApprovalProbes): string | undefined {
  if (call.name !== DIY_DEBUG_START_TOOL || probes.debugUnitsOf === undefined) return undefined;
  if (textOf(call, 'unit') !== '') return undefined;
  const units = probes.debugUnitsOf(call.workspace, call.session);
  if (units.length === 1) return undefined;
  return `需要一个 unit（已安装的：${units.join(', ') || '（空）'}）`;
}

function rowDenyOf(
  call: ApprovalCall,
  rows: readonly string[],
  lookup: ((id: string) => string | undefined) | undefined,
): string | undefined {
  if (call.name === undefined || !rows.includes(call.name)) return undefined;
  return lookup?.(textOf(call, 'id'));
}

function pluginDenyOf(call: ApprovalCall, probes: PanelApprovalProbes): string | undefined {
  if (probes.pluginDenyOf === undefined) return undefined;
  if (call.name !== MODULES_UPDATE_PLUGIN_TOOL && call.name !== MODULES_UNINSTALL_PLUGIN_TOOL) return undefined;
  return probes.pluginDenyOf(textOf(call, 'plugin'), call.name === MODULES_UPDATE_PLUGIN_TOOL);
}

function recordDenyOf(call: ApprovalCall, probes: PanelApprovalProbes): string | undefined {
  if (call.name !== DIY_RECORD_PREPARE_TOOL) return undefined;
  if (probes.recordUrlDenyOf === undefined) return undefined;
  const unit = textOf(call, 'unit') || 'page';
  return probes.recordUrlDenyOf({
    unit,
    url: textOf(call, 'url'),
    ...(call.workspace === undefined ? {} : { workspace: call.workspace }),
    ...(call.session === undefined ? {} : { session: call.session }),
  });
}

export function approvalPrecheckOf(call: ApprovalCall, probes: PanelApprovalProbes): string | undefined {
  return (
    debugPrecheckOf(call, probes.debugOf) ??
    debugUnitDenyOf(call, probes) ??
    rowDenyOf(call, SWITCH_ROWS, probes.switchDenyOf) ??
    rowDenyOf(call, MODULE_ROWS, probes.moduleDenyOf) ??
    pluginDenyOf(call, probes) ??
    recordDenyOf(call, probes)
  );
}
