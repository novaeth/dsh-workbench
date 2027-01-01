import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { pollUntil } from '@dsh-workbench/shared/host-internal/runtime';
import { tailLines } from '@dsh-workbench/shared/host-internal/platform';
import { ensureProfileBundle } from '@dsh-workbench/shared/host-internal/profile';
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
import { installVersionDir, versionMissingOf, versionSelfCheck, writeVersionProject } from './version/version-dir.js';
import { runSelfUpdateCommand } from './self-update-command.js';
import { switchStep } from './self-update-switch.js';

async function versionStep(step: SelfUpdateVersionStep): Promise<StepOutcome> {
  writeVersionProject(step.project);
  return { ok: true, detail: `版本目录已铺好：${step.project.dir}` };
}

async function installStep(step: SelfUpdateInstallStep, ctx: SelfUpdateStepContext): Promise<StepOutcome> {
  const { plan, deps, log } = ctx;
  const result = await installVersionDir({
    project: { dir: plan.versionDir, manifest: '', workspace: '' },
    version: plan.version,
    command: 'pnpm install',
    writeProject: false,
    packages: plan.packages,
    deps: {
      run: async () => {
        const attempt = await runSelfUpdateCommand(step, deps);
        return { ok: attempt.code === 0, detail: tailLines(attempt.output, 8) };
      },
      log,
    },
  });
  if (!result.ok) {
    const still = versionMissingOf({ versionDir: plan.versionDir, version: plan.version, packages: plan.packages });
    return { ok: false, detail: still.length > 0 ? `装了两遍还是不全（${still.join('、')}）：${result.detail}` : result.detail };
  }
  return { ok: true, detail: result.reinstalled ? result.detail : `安装完成：${plan.version}` };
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
  const verdictOf = () =>
    bootVerdict({
      target: boot.target,
      since: flippedAt,
      boot: readBootRecord(boot.file),
      up: readBootRecord(boot.upFile),
      now: now(),
    });
  const reached = await pollUntil(() => verdictOf() === 'confirmed', {
    waitMs: boot.windowMs,
    pollMs: boot.pollMs,
    now: () => Date.parse(now()),
    ...(deps.sleep === undefined ? {} : { sleep: deps.sleep }),
  });
  if (reached === 'met') {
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
  return { ok: true, detail: `还没重启过，${boot.target} 先留着（重启后生效）`, state: 'pending' };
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