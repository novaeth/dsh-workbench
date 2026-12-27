import type { ProbePort, UnitCapability } from '@dsh-workbench/shared/host';
import { declaredPluginCommands } from '@dsh-workbench/shared/host';
import { createDependencyProbe, type DependencyProbeCallOptions, type DependencyProbeFactoryOptions } from '../probe/dependency-probe.js';
import { registerPreflight } from '../preflight/preflight-route.js';

export interface WorkbenchProbePort extends ProbePort {
  probeUnits(options: DependencyProbeCallOptions): Promise<UnitCapability[]>;
}

export function createProbePort(options: DependencyProbeFactoryOptions = {}): WorkbenchProbePort {
  const dependencyProbe = createDependencyProbe(options);
  return { probeUnits: (input) => dependencyProbe.probeUnits(input), registerPreflight, declaredPluginCommands };
}

export type { DependencyProbeCallOptions, DependencyProbeFactoryOptions };
