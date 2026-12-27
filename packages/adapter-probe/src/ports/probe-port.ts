import type { ProbePort } from '@dsh-workbench/shared/host';
import { declaredPluginCommands } from '@dsh-workbench/shared/host';
import { probeUnits } from '../probe/probe-units.js';
import { registerPreflight } from '../preflight/preflight-route.js';

export function createProbePort(): ProbePort {
  return { probeUnits, registerPreflight, declaredPluginCommands };
}
