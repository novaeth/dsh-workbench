import type { Seam } from '@dsh-workbench/shared/host-internal/seam';

export function probeableModuleOf(
  module: {
    readonly local?: boolean | undefined;
    readonly fromRegistry?: boolean | undefined;
    readonly registry?: string | undefined;
  },
  seam: Seam | undefined,
  fallback: string | undefined,
): boolean {
  if (module.local === true || module.fromRegistry === false || seam === undefined) return false;
  return (module.registry ?? fallback) !== undefined;
}