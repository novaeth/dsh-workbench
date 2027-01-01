import type { ProbePort } from '@dsh-workbench/shared/host-internal/adapters';
import type { UnitCapability } from '@dsh-workbench/shared/host-internal/unit';
import { createDependencyProbe, type DependencyProbeCallOptions, type DependencyProbeFactoryOptions } from '../probe/dependency-probe.js';
import { createProbeInstanceState, type ProbeInstanceState } from '../probe/probe-instance.js';
import { registerPreflight } from '../preflight/preflight-route.js';

export interface WorkbenchProbeOptions extends DependencyProbeFactoryOptions {
  readonly instance?: ProbeInstanceState | undefined;
}

export interface WorkbenchProbePort extends ProbePort {
  probeUnits(options: DependencyProbeCallOptions): Promise<UnitCapability[]>;
}

export function createProbePort(options: WorkbenchProbeOptions = {}): WorkbenchProbePort {
  const instance = options.instance ?? createProbeInstanceState();
  const dependencyProbe = createDependencyProbe({ ...options, instance });
  return {
    probeUnits: (input) => dependencyProbe.probeUnits(input),
    registerPreflight: (input) => registerPreflight({ ...input, instance }),
  };
}

export type { DependencyProbeCallOptions, DependencyProbeFactoryOptions };
