import { messageOf } from '@dsh-workbench/shared/host-internal/base';
import { join } from 'node:path';
import { tailLines } from '@dsh-workbench/shared/host-internal/platform';
import { ensureProfileBundle } from '@dsh-workbench/shared/host-internal/profile';
import { removePath } from '@dsh-workbench/shared/host-internal/runtime';
import { writeSelfUpdateMarker } from '@dsh-workbench/shared/host-internal/supply';
import type {
  SelfUpdateBundlesStep,
  SelfUpdateExpectBootStep,
  SelfUpdateInstallStep,
  SelfUpdateMarkerStep,
  SelfUpdatePruneStep,
  SelfUpdateStep,
  SelfUpdateVerifyStep,
  SelfUpdateVersionStep,
} from './self-update-steps.js';
import type {
  SelfUpdateStepContext,
  StepOutcome,
  StepRunner,
} from './self-update-step-types.js';
import { bootVerdict, readBootRecord } from './self-update-boot.js';
import { pruneVersions } from './self-update-prune.js';
import { versionMissingOf, versionSelfCheck, writeVersionProject } from './version/version-dir.js';
import { runSelfUpdateCommand } from './self-update-command.js';
import { switchStep } from './self-update-switch.js';
import { installFailureFactsOf, recoveryOf } from '../runtime/install-attempt.js';

async function versionStep(step: SelfUpdateVersionStep): Promise<StepOutcome> {
  writeVersionProject(step.project);
  return { ok: true, detail: `版本目录已铺好：${step.project.dir}` };
}

async function installStep(step: SelfUpdateInstallStep, ctx: SelfUpdateStepContext): Promise<StepOutcome> {
  const { plan, deps, log } = ctx;
  const first = await runSelfUpdateCommand(step, deps);
  if (first.code !== 0) {
    return {
      ok: false,
      detail: `装这一版没成（退出码 ${first.code === null ? '拿不到' : String(first.code)}）：${tailLines(first.output, 8)}`,
    };
  }
  const missing = versionMissingOf({ versionDir: plan.versionDir, version: plan.version, packages: plan.packages });
  const recovery = recoveryOf(installFailureFactsOf(first.output, missing.length > 0), 'self-update');
  if (recovery !== 'clear-store') return { ok: true, detail: `安装完成：${plan.version}` };
  log(`装完少了 ${String(missing.length)} 个包（${missing.join('、')}），清掉 node_modules 重装一遍`);
  removePath(join(plan.versionDir, 'node_modules'));
  const second = await runSelfUpdateCommand(step, deps);
  const still = versionMissingOf({ versionDir: plan.versionDir, version: plan.version, packages: plan.packages });
  if (second.code !== 0 || still.length > 0) {
    return {
      ok: false,
      detail: `装了两遍还是不全（${still.length > 0 ? still.join('、') : 'pnpm 退出码不对'}）：${tailLines(second.output, 6)}`,
    };
  }
  return { ok: true, detail: `重装一遍补齐了：${plan.version}` };
}

async function verifyStep(step: SelfUpdateVerifyStep): Promise<StepOutcome> {
  const good = versionSelfCheck({ versionDir: step.versionDir, version: step.version, packages: step.packages });
  return good
    ? { ok: true, detail: '装完自检过了' }
    : { ok: false, detail: '装完自检没过：版本目录里的包或客户端产物不全' };
}

async function expectBootStep(step: SelfUpdateExpectBootStep, ctx: SelfUpdateStepContext): Promise<StepOutcome> {
  const { plan, deps, now, log, flippedAt } = ctx;
  const { boot } = step;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const deadline = Date.parse(now()) + boot.windowMs;
  for (;;) {
    const verdict = bootVerdict({
      target: boot.target,
      since: flippedAt,
      boot: readBootRecord(boot.file),
      up: readBootRecord(boot.upFile),
      now: now(),
    });
    if (verdict === 'confirmed') {
      try {
        writeSelfUpdateMarker(
          plan.markerPath,
          { kind: 'ok', version: boot.target, at: now(), phase: 'committed', committed: true },
          plan.marker,
        );
      } catch (error) {
        log(`状态文件没写成（${messageOf(error)}），当前版本已经启动`);
      }
      return { ok: true, detail: `${boot.target} 已经启动，当前版本确认可用` };
    }
    if (Date.parse(now()) >= deadline) {
      return { ok: true, detail: `还没重启过，${boot.target} 先留着（重启后生效）`, state: 'pending' };
    }
    await sleep(boot.pollMs);
  }
}

async function pruneStep(step: SelfUpdatePruneStep): Promise<StepOutcome> {
  const result = pruneVersions({
    versionsDir: step.versionsDir,
    profilesDir: step.profilesDir,
    keep: step.keep,
  });
  const kept = result.kept.length === 0 ? '没有别的' : result.kept.join('、');
  const removed =
    result.removed.length === 0
      ? '旧版本目录没动'
      : `清掉了 ${String(result.removed.length)} 个旧版本（${result.removed.join('、')}）`;
  const failed = result.failed.length === 0 ? '' : `；这 ${String(result.failed.length)} 个没清掉（${result.failed.join('、')}）`;
  return { ok: true, detail: `${removed}，留着 ${kept}${failed}` };
}

async function bundlesStep(step: SelfUpdateBundlesStep): Promise<StepOutcome> {
  const check = ensureProfileBundle(step.profileDir, step.bundle);
  if (check.refusal !== undefined) {
    return { ok: false, detail: `清单里那一行没法确认（${check.refusal}）：${check.path}` };
  }
  return check.repaired
    ? { ok: true, detail: `清单里缺了 ${step.bundle} 这一行，已经补回` }
    : { ok: true, detail: `清单里 ${step.bundle} 那一行一直都在` };
}

async function markerStep(step: SelfUpdateMarkerStep, ctx: SelfUpdateStepContext): Promise<StepOutcome> {
  const { plan, now, log } = ctx;
  const broken = versionMissingOf({ versionDir: plan.versionDir, version: plan.version, packages: plan.packages });
  if (broken.length > 0) return { ok: false, detail: `切过去之前又不对了（${broken.join('、')}）：${plan.versionDir}` };
  writeSelfUpdateMarker(
    plan.markerPath,
    { kind: 'committed', version: step.version, at: now() },
    plan.marker,
  );
  log(`marker 落 ${step.state}`);
  return { ok: true, detail: `${plan.version} 已就绪，重启后生效` };
}

export const STEP_RUNNERS: { [K in SelfUpdateStep['kind']]: StepRunner<K> } = {
  version: { apply: versionStep },
  install: { apply: installStep },
  verify: { apply: verifyStep },
  switch: switchStep,
  'expect-boot': { apply: expectBootStep },
  prune: { apply: pruneStep },
  bundles: { apply: bundlesStep },
  marker: { apply: markerStep },
};