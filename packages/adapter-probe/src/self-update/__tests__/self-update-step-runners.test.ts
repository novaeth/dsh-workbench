import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createFakeProcesses } from '@dsh-workbench/shared/testing';
import type { ProcessSpawnOptions } from '@dsh-workbench/shared/host-internal/seam';
import { updateJournalFile } from '@dsh-workbench/shared/host-internal/supply';
import type { SelfUpdatePaths, SelfUpdateRequest } from '@dsh-workbench/shared/host-internal/adapters';
import { selfUpdateStepsOf, type SelfUpdateStep, type SelfUpdateSteps } from '../self-update-steps.js';
import { STEP_RUNNERS } from '../self-update-step-runners.js';
import type { SelfUpdateStepContext } from '../self-update-step-types.js';

const ROOT = mkdtempSync(join(tmpdir(), 'dsh-wb-step-runners-'));
const FROM = '1.2.3-beta.2';
const TO = '1.2.3-beta.3';
const CORE = '@dsh-workbench/core';
const ARTIFACTS = ['client.js', 'dist/client/index.js', 'dist/host/index.js'];
const AT = '2026-11-10T12:00:00.000Z';

afterAll(() => {
  rmSync(ROOT, { recursive: true, force: true });
});

function caseDirs(): { request: SelfUpdateRequest; paths: SelfUpdatePaths } {
  const home = mkdtempSync(join(ROOT, 'home-'));
  const profileDir = join(home, 'profiles', 'desktop');
  mkdirSync(profileDir, { recursive: true });
  writeFileSync(
    join(profileDir, 'package.json'),
    `${JSON.stringify(
      {
        name: 'dsh-profile-desktop',
        private: true,
        dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', CORE] } },
        dependencies: { [CORE]: FROM },
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  const dir = join(home, 'workbench');
  return {
    request: { dshHome: home, profile: 'desktop', pkg: CORE, from: FROM, to: TO, pinned: true },
    paths: {
      dir,
      planFile: join(dir, 'self-update-plan.json'),
      marker: join(dir, 'self-update.json'),
      log: join(dir, 'self-update.log'),
      versionsDir: join(dir, 'versions'),
    },
  };
}

function planOf(
  request: SelfUpdateRequest,
  paths: SelfUpdatePaths,
  over: Partial<Parameters<typeof selfUpdateStepsOf>[2]> = {},
): SelfUpdateSteps {
  return selfUpdateStepsOf(request, paths, { bootWindowMs: 0, bootGraceMs: 0, bootPollMs: 0, ...over });
}

function materialize(input: { versionsDir: string; version: string; packages: readonly string[] }): void {
  const dir = join(input.versionsDir, input.version);
  for (const pkg of input.packages) {
    const pkgDir = join(dir, 'node_modules', pkg);
    mkdirSync(pkgDir, { recursive: true });
    writeFileSync(join(pkgDir, 'package.json'), JSON.stringify({ name: pkg, version: input.version }), 'utf8');
  }
  for (const artifact of ARTIFACTS) {
    const file = join(dir, 'node_modules', CORE, artifact);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, input.version, 'utf8');
  }
}

function installing(
  packages: readonly string[],
  versionsDir: string,
  version: string,
  reply: { exitCode?: number | null; stdout?: string } = {},
) {
  return createFakeProcesses((call: ProcessSpawnOptions) => {
    if (call.args.includes('install')) materialize({ versionsDir, version, packages });
    return { stdout: reply.stdout ?? '+ 工作台 7 个包', ...reply };
  });
}

function stepOf<K extends SelfUpdateStep['kind']>(plan: SelfUpdateSteps, kind: K): Extract<SelfUpdateStep, { kind: K }> {
  const found = plan.steps.find((step) => step.kind === kind);
  if (found === undefined) throw new Error(`plan has no ${kind} step`);
  return found as Extract<SelfUpdateStep, { kind: K }>;
}

function contextOf(
  plan: SelfUpdateSteps,
  processes: SelfUpdateStepContext['deps']['processes'],
  extra: { log?: (message: string) => void; now?: string; flip?: SelfUpdateStepContext['deps']['flip'] } = {},
): SelfUpdateStepContext {
  const log = extra.log ?? (() => undefined);
  return {
    plan,
    deps: {
      processes,
      now: () => extra.now ?? AT,
      ...(extra.flip === undefined ? {} : { flip: extra.flip }),
    },
    now: () => extra.now ?? AT,
    log,
    flippedAt: AT,
  };
}

function emptyProcesses() {
  return createFakeProcesses(() => ({ stdout: '' })).host;
}

describe('自更新一步一个 runner', () => {
  it('★ version：铺好版本目录并回报路径', async () => {
    const { request, paths } = caseDirs();
    const plan = planOf(request, paths, { at: AT });
    const step = stepOf(plan, 'version');

    const outcome = await STEP_RUNNERS.version.apply(step, contextOf(plan, emptyProcesses()));

    expect(outcome).toEqual({ ok: true, detail: `版本目录已铺好：${step.project.dir}` });
    expect(existsSync(join(plan.versionDir, 'package.json'))).toBe(true);
  });

  it('★ verify：目录不全失败，补齐后通过', async () => {
    const { request, paths } = caseDirs();
    const plan = planOf(request, paths, { at: AT });
    const step = stepOf(plan, 'verify');
    const ctx = contextOf(plan, emptyProcesses());

    expect(await STEP_RUNNERS.verify.apply(step, ctx)).toEqual({
      ok: false,
      detail: '装完自检没过：版本目录里的包或客户端产物不全',
    });

    materialize({ versionsDir: paths.versionsDir, version: TO, packages: plan.packages });
    expect(await STEP_RUNNERS.verify.apply(step, ctx)).toEqual({ ok: true, detail: '装完自检过了' });
  });

  it('★ install：装完回报版本；退出码不对报失败详情', async () => {
    const { request, paths } = caseDirs();
    const plan = planOf(request, paths, { at: AT });
    const step = stepOf(plan, 'install');

    const ok = await STEP_RUNNERS.install.apply(
      step,
      contextOf(plan, installing(plan.packages, paths.versionsDir, TO).host),
    );
    expect(ok).toEqual({ ok: true, detail: `安装完成：${TO}` });

    const failed = await STEP_RUNNERS.install.apply(
      step,
      contextOf(plan, installing(plan.packages, paths.versionsDir, TO, { exitCode: 1, stdout: 'ERR_PNPM' }).host),
    );
    expect(failed.ok).toBe(false);
    expect(failed.detail).toContain('装这一版没成（退出码 1）');
  });

  it('★ prune：按 keep 清旧版本；没有别的目录时如实说没动', async () => {
    const { request, paths } = caseDirs();
    const plan = planOf(request, paths, { at: AT });
    const step = stepOf(plan, 'prune');
    const ctx = contextOf(plan, emptyProcesses());

    const untouched = await STEP_RUNNERS.prune.apply(step, ctx);
    expect(untouched.ok).toBe(true);
    expect(untouched.detail).toContain('旧版本目录没动');

    mkdirSync(join(paths.versionsDir, '0.9.0'), { recursive: true });
    const pruned = await STEP_RUNNERS.prune.apply(step, ctx);
    expect(pruned.ok).toBe(true);
    expect(pruned.detail).toContain('清掉了 1 个旧版本（0.9.0）');
  });

  it('★ bundles：清单缺了补回，在的话报一直在', async () => {
    const { request, paths } = caseDirs();
    const plan = planOf(request, paths, { at: AT });
    const step = stepOf(plan, 'bundles');
    const ctx = contextOf(plan, emptyProcesses());

    const intact = await STEP_RUNNERS.bundles.apply(step, ctx);
    expect(intact).toEqual({ ok: true, detail: `清单里 ${CORE} 那一行一直都在` });

    const manifestPath = join(plan.profileDir, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      dsh: { profile: { bundles: string[] } };
    };
    manifest.dsh.profile.bundles = manifest.dsh.profile.bundles.filter((item) => item !== CORE);
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

    const repaired = await STEP_RUNNERS.bundles.apply(step, ctx);
    expect(repaired).toEqual({ ok: true, detail: `清单里缺了 ${CORE} 这一行，已经补回` });
  });

  it('★ marker：版本目录全就写 committed 并报就绪，不全不写', async () => {
    const { request, paths } = caseDirs();
    const plan = planOf(request, paths, { at: AT });
    const step = stepOf(plan, 'marker');
    const lines: string[] = [];
    const ctx = contextOf(plan, emptyProcesses(), { log: (line) => lines.push(line) });

    const broken = await STEP_RUNNERS.marker.apply(step, ctx);
    expect(broken.ok).toBe(false);
    expect(broken.detail).toContain('切过去之前又不对了');

    materialize({ versionsDir: paths.versionsDir, version: TO, packages: plan.packages });
    const ok = await STEP_RUNNERS.marker.apply(step, ctx);
    expect(ok).toEqual({ ok: true, detail: `${plan.version} 已就绪，重启后生效` });
    expect(lines).toContain('marker 落 pending-restart');
    expect(JSON.parse(readFileSync(plan.markerPath, 'utf8'))).toMatchObject({ state: 'pending-restart', version: TO });
  });

  it('★ expect-boot：窗口内没重启就返回 pending，不抛', async () => {
    const { request, paths } = caseDirs();
    const plan = planOf(request, paths, { at: AT });
    const step = stepOf(plan, 'expect-boot');

    const outcome = await STEP_RUNNERS['expect-boot'].apply(step, contextOf(plan, emptyProcesses()));

    expect(outcome.ok).toBe(true);
    expect(outcome.state).toBe('pending');
    expect(outcome.detail).toContain('还没重启过');
  });
});

describe('switch runner：窗口与闸门各自成路', () => {
  it('★ 依赖不是托管形态：不切、不留事务日志、报现场没动', async () => {
    const { request, paths } = caseDirs();
    const plan = planOf(request, paths, { at: AT });
    const manifestPath = join(plan.profileDir, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dependencies: Record<string, string> };
    manifest.dependencies[CORE] = 'github:someone/dsh-workbench#v1.2.3';
    writeFileSync(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`);
    materialize({ versionsDir: paths.versionsDir, version: TO, packages: plan.packages });

    const outcome = await STEP_RUNNERS.switch.apply(
      stepOf(plan, 'switch'),
      contextOf(plan, emptyProcesses()),
    );

    expect(outcome.ok).toBe(false);
    expect(outcome.detail).toContain('这些依赖不是托管形态');
    expect(outcome.detail).toContain('现场没动');
    expect(existsSync(updateJournalFile(paths.dir))).toBe(false);
  });

  it('★ 新版本要更高的 dsh：不兼容分支带上要求与运行版本', async () => {
    const { request, paths } = caseDirs();
    const plan = planOf({ ...request, dshVersion: '0.2.2-rc.1' }, paths, { at: AT });
    materialize({ versionsDir: paths.versionsDir, version: TO, packages: plan.packages });
    writeFileSync(
      join(paths.versionsDir, TO, 'node_modules', CORE, 'package.json'),
      `${JSON.stringify({ name: CORE, version: TO, engines: { dsh: '>=0.2.2-rc.2' } })}\n`,
      'utf8',
    );

    const outcome = await STEP_RUNNERS.switch.apply(
      stepOf(plan, 'switch'),
      contextOf(plan, emptyProcesses()),
    );

    expect(outcome.ok).toBe(false);
    expect(outcome.detail).toContain('不兼容');
    expect(outcome.failure).toBe('incompatible');
    expect(outcome.requirements).toEqual({ 'engines.dsh': '>=0.2.2-rc.2' });
    expect(outcome.runtimeVersion).toBe('0.2.2-rc.1');
  });

  it('★ 版本目录不全：先报不全，不碰事务日志', async () => {
    const { request, paths } = caseDirs();
    const plan = planOf(request, paths, { at: AT });

    const outcome = await STEP_RUNNERS.switch.apply(
      stepOf(plan, 'switch'),
      contextOf(plan, emptyProcesses()),
    );

    expect(outcome.ok).toBe(false);
    expect(outcome.detail).toContain('版本目录不全');
    expect(existsSync(updateJournalFile(paths.dir))).toBe(false);
  });
});