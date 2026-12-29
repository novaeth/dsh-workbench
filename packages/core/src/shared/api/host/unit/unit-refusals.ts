import { refusalRowsFrom } from '@/kernel/host/unit-health';

export interface UnitRefusalRow {
  readonly unit: string;
  readonly pkg?: string;
  readonly reasons: readonly string[];
}

export function refusalRowsOf(registry: {
  refusals(): readonly UnitRefusalRow[];
}): UnitRefusalRow[] {
  return refusalRowsFrom(registry.refusals());
}
