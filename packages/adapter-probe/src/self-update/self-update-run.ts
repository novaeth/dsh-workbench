import { nowIso } from '@dsh-workbench/shared/host-internal/runtime';
import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { ensureProfileBundle } from '@dsh-workbench/shared/host-internal/profile';
import { writeSelfUpdateMarker } from '@dsh-workbench/shared/host-internal/supply';
import type { SelfUpdateStep, SelfUpdateSteps } from './self-update-steps.js';
import { noteSelfUpdateFailed } from './self-update-note.js';
import { writeCommittedMarker, writeSelfUpdateProgress } from './self-update-progress.js';
import { STEP_RUNNERS } from './self-update-step-runners.js';
import type {
  SelfUpdateRunDeps,
  SelfUpdateRunResult,
  SelfUpdateStepContext,
  StepOutcome,
  StepRunner,
} from './self-update-step-types.js';

export type { SelfUpdateRunDeps, SelfUpdateRunResult } from './self-update-step-types.js';
export {
  SELF_UPDATE_INUSE_POLL_MS,
  SELF_UPDATE_INUSE_WAIT_MS,
  selfUpdateJournalPath,
} from './self-update-switch.js';
export { runSelfUpdateCommand, profileInstallArgs } from './self-update-command.js';

export async function runSelfUpdateSteps(
  plan: SelfUpdateSteps,
  deps: SelfUpdateRunDeps,
): Promise<SelfUpdateRunResult> {
  const diag = deps.diag;
  const log = deps.log ?? (() => undefined);
  const now = deps.now ?? (() => nowIso());
  const ran: string[] = [];
  let flippedAt = now();
  let committed = false;
  for (const [index, step] of plan.steps.entries()) {
    writeSelfUpdateProgress(plan, { done: index + 1, total: plan.steps.length, step: step.kind }, now, log);
    const outcome = await stepOutcome(step, { plan, deps, now, log, flippedAt });
    if (outcome.marks === 'flip') flippedAt = now();
    if (outcome.committed === true) committed = true;
    if (!outcome.ok) {
      const manifest = holdBundles(plan, log);
      const detail = `${outcome.detail}；${manifest}`;
      if (committed) {
        log(detail);
        log(`${plan.version} 已经提交，重启后生效`);
        writeCommittedMarker(plan, now, log);
        return { ok: true, state: 'pending', detail, ran };
      }
      const failureInfo = {
        failure: outcome.failure,
        requirements: outcome.requirements,
        runtimeVersion: outcome.runtimeVersion,
      };
      writeSelfUpdateMarker(
        plan.markerPath,
        {
          kind: 'failed',
          version: plan.marker.from,
          at: now(),
          failure: outcome.failure,
          requirements: outcome.requirements,
          runtimeVersion: outcome.runtimeVersion,
        },
        plan.marker,
      );
      log(detail);
      log(`救法：${plan.rescue}`);
      noteSelfUpdateFailed(diag, plan.version, detail);
      return { ok: false, state: 'failed', detail, ran, ...failureInfo };
    }
    ran.push(step.kind);
    log(outcome.detail);
    if (outcome.state === 'pending') return { ok: true, state: 'pending', detail: outcome.detail, ran };
    if (outcome.state === 'failed') {
      noteSelfUpdateFailed(diag, plan.version, outcome.detail);
      return { ok: false, state: 'failed', detail: outcome.detail, ran };
    }
  }
  return { ok: true, state: 'ok', detail: `${plan.version} 已就绪，重启后生效`, ran };
}

function holdBundles(plan: SelfUpdateSteps, log: (message: string) => void): string {
  try {
    const check = ensureProfileBundle(plan.profileDir, plan.bundle);
    if (check.refusal !== undefined) return `清单里那一行没能确认（${check.refusal}）—— 按下面那条救法做`;
    return check.repaired ? `清单里那一行缺了，已补回 ${plan.bundle}` : `清单里 ${plan.bundle} 那一行还在`;
  } catch (error) {
    log(`清单那一行没核对完：${messageOf(error)}`);
    return '清单那一行没核对完';
  }
}

async function stepOutcome(step: SelfUpdateStep, ctx: SelfUpdateStepContext): Promise<StepOutcome> {
  try {
    const runner = STEP_RUNNERS[step.kind] as StepRunner<SelfUpdateStep['kind']>;
    return await runner.apply(step, ctx);
  } catch (error) {
    return { ok: false, detail: `${step.kind} 这一步抛了：${messageOf(error)}` };
  }
}