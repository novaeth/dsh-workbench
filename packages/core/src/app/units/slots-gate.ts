import type { DshClientContext } from '@dsh-workbench/shared';
import { attemptEntry, reportEntryFailure } from '@/shared/hooks/runtime/entry-report';
import { createBootGate, type BootGate } from '@/app/layouts/env-gate/boot-gate';
import { releaseGate } from '@/app/layouts/env-gate/gate-release';
import { openDataReadGate } from '@/shared/hooks/data/data-read-gate';

export interface GateSeatsInput {
  readonly ctx: DshClientContext;
}

export function assembleGateSeats(input: GateSeatsInput): void {
  const { ctx } = input;
  attemptEntry('env-gate', () => {
    let gate: BootGate | undefined;
    try {
      gate = createBootGate(ctx, { onReleased: () => releaseGate(ctx.layout) });
    } catch (error) {
      openDataReadGate();
      reportEntryFailure('env-gate', error);
    }
    if (gate === undefined) return;
    ctx.effect(() => () => gate.close(), 'dsh-workbench: env gate');
  });
}
