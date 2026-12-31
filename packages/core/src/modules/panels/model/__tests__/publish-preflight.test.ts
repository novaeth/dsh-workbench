import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { Seam, SeamOutcome } from '@dsh-workbench/shared/host-internal/seam';
import { WORKBENCH_SEAM } from '@dsh-workbench/shared/host-internal/seam';
import { createPublishPreflight, resetSupportedCache, type PublishPreflightAsk } from '../publish/publish-preflight';
import { createGatePassStore } from '../diy/diy-gate';
import { toolchainStampOf } from '@/shared/api/host/diy/diy-toolchain';
import { gatePassInputOf, gatePassKeyOf, issueGatePass } from '@/shared/api/host/diy/diy-gate-pass';

interface Step {
  readonly match: string;
  readonly exitCode: number;
  readonly stdout?: string;
  readonly stderr?: string;
}

interface Rig {
  readonly root: string;
  readonly requests: Array<{ readonly command: string; readonly intent: unknown }>;
}

function outcomeOf(step: Step): SeamOutcome {
  return {
    exitCode: step.exitCode,
    timedOut: false,
    aborted: false,
    stdout: step.stdout ?? '',
    stderr: step.stderr ?? '',
    truncated: false,
    stalled: false,
  };
}

function withSeam(rig: Rig, steps: readonly Step[]) {
  const seam = {
    async run(request: { command?: string; intent: unknown }) {
      const command = request.command ?? '';
      rig.requests.push({ command, intent: request.intent });
      const step = [...steps].reverse().find((one) => command.includes(one.match));
      return outcomeOf(step ?? { match: '', exitCode: 0 });
    },
    facts: () => [],
  } as unknown as Seam;
  const ctx = {
    get: (key: string) => (key === WORKBENCH_SEAM ? seam : undefined),
  } as unknown as DshHostContext;
  return ctx;
}

function scaffold(root: string, unit = 'demo'): string {
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');
  const dir = path.join(root, 'packages', `module-${unit}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({
      name: `@dsh-workbench/module-${unit}`,
      version: '0.1.0',
      dsh: { workbench: { unit } },
    }),
  );
  return dir;
}

function withBin(root: string): string {
  const bin = path.join(root, 'node_modules', '.bin');
  fs.mkdirSync(bin, { recursive: true });
  const file = path.join(bin, 'dsh-wb-module');
  fs.writeFileSync(file, '');
  return file;
}

const gates = createGatePassStore();

function preflightWithGates(
  ctx: DshHostContext,
  deps: Omit<Parameters<typeof createPublishPreflight>[1], 'gates'>,
) {
  return createPublishPreflight(ctx, { gates, ...deps });
}

function withGatePass(root: string, dir: string, unit = 'demo'): void {
  const scope = { workspace: root, unit, name: `@dsh-workbench/module-${unit}` };
  const bin = path.join(root, 'node_modules', '.bin', 'dsh-wb-module');
  gates.set(gatePassKeyOf(scope), issueGatePass(gatePassInputOf(scope, dir, toolchainStampOf(bin)), Date.now()));
}

const ASK: PublishPreflightAsk = { unit: 'demo', workspace: '/w/repo', arguments: { unit: 'demo', target: 'team' } };

describe('createPublishPreflight：弹审批之前把能判的先判掉', () => {
  let root = '';
  let dir = '';

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-preflight-'));
    dir = scaffold(root);
  });

  afterEach(() => {
    gates.clear();
    resetSupportedCache();
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('没有工具链：说清先 pnpm install，不去跑 seam', async () => {
    const rig: Rig = { root, requests: [] };
    const preflight = preflightWithGates(withSeam(rig, []), {
      root: () => root,
      previewOf: () => null,
      inferredAuthorOf: async () => undefined,
    });

    const reason = await preflight(ASK);

    expect(reason).toContain('pnpm install');
    expect(rig.requests).toHaveLength(0);
  });

  it('工具链还不认 --preflight：跳过预检，退回原来的审批流程', async () => {
    withBin(root);
    withGatePass(root, dir);
    const rig: Rig = { root, requests: [] };
    const preflight = preflightWithGates(
      withSeam(rig, [{ match: '--help', exitCode: 0, stdout: '选项：--yes --json' }]),
      { root: () => root, previewOf: () => null, inferredAuthorOf: async () => undefined },
    );

    expect(await preflight(ASK)).toBeUndefined();
    expect(rig.requests.map((one) => one.command.includes('--preflight'))).toEqual([false]);
  });

  it('★ 预检通过：不返回理由，只执行一次不带 --yes 的检查', async () => {
    withBin(root);
    withGatePass(root, dir);
    const rig: Rig = { root, requests: [] };
    const preflight = preflightWithGates(
      withSeam(rig, [
        { match: '--help', exitCode: 0, stdout: '--preflight --json' },
        { match: '--preflight', exitCode: 0, stdout: '{"ok":true,"preflight":true}' },
      ]),
      {
        root: () => root,
        previewOf: () => null,
        inferredAuthorOf: async () => 'Ada',
      },
    );

    expect(await preflight(ASK)).toBeUndefined();
    const run = rig.requests[1]?.command ?? '';
    expect(run).toContain('--preflight');
    expect(run).not.toContain('--yes');
    expect(rig.requests[1]?.intent).toEqual({ kind: 'none' });
  });

  it('★★ 工具链能力缓存认 PATH：PATH 变了就重新判一次', async () => {
    withBin(root);
    withGatePass(root, dir);
    const rig: Rig = { root, requests: [] };
    const preflight = preflightWithGates(
      withSeam(rig, [
        { match: '--help', exitCode: 0, stdout: '--preflight --json' },
        { match: '--preflight', exitCode: 0, stdout: '{"ok":true,"preflight":true}' },
      ]),
      { root: () => root, previewOf: () => null, inferredAuthorOf: async () => 'Ada' },
    );
    const helps = (): number => rig.requests.filter((one) => one.command.includes('--help')).length;

    vi.stubEnv('PATH', '/first/bin');
    expect(await preflight(ASK)).toBeUndefined();
    expect(helps()).toBe(1);

    vi.stubEnv('PATH', '/second/bin');
    expect(await preflight(ASK)).toBeUndefined();
    expect(helps()).toBe(2);
  });

  it('★ needsUser：把还差哪一步与命令原样带回来，并说清下一步', async () => {
    withBin(root);
    withGatePass(root, dir);
    const rig: Rig = { root, requests: [] };
    const payload = JSON.stringify({
      ok: false,
      target: 'team',
      needsUser: { step: 'login', text: '团队源尚未登录', command: 'npm login --registry https://npm.demo.test/' },
    });
    const preflight = preflightWithGates(
      withSeam(rig, [
        { match: '--help', exitCode: 0, stdout: '--preflight' },
        { match: '--preflight', exitCode: 3, stdout: payload },
      ]),
      { root: () => root, previewOf: () => null, inferredAuthorOf: async () => undefined },
    );

    const reason = await preflight(ASK);

    expect(reason).toContain('发布前检查未通过');
    expect(reason).toContain('团队源尚未登录');
    expect(reason).toContain('npm login --registry https://npm.demo.test/');
    expect(reason).toContain('重新调用 workbench_diy_publish（unit=demo）');
  });

  it('别的退出码：带回退出码与尾巴，不假装通过', async () => {
    withBin(root);
    withGatePass(root, dir);
    const rig: Rig = { root, requests: [] };
    const preflight = preflightWithGates(
      withSeam(rig, [
        { match: '--help', exitCode: 0, stdout: '--preflight' },
        { match: '--preflight', exitCode: 2, stderr: '✖ 该包不是 wb 模块包' },
      ]),
      { root: () => root, previewOf: () => null, inferredAuthorOf: async () => undefined },
    );

    const reason = await preflight(ASK);

    expect(reason).toContain('命令退出码 2');
    expect(reason).toContain('该包不是 wb 模块包');
  });

  it('★ 工具链在自动检查之后变过：拒绝，并要求重跑自动检查', async () => {
    const bin = withBin(root);
    withGatePass(root, dir);
    fs.writeFileSync(bin, 'changed-toolchain-binary');
    const rig: Rig = { root, requests: [] };
    const preflight = preflightWithGates(withSeam(rig, []), {
      root: () => root,
      previewOf: () => null,
      inferredAuthorOf: async () => undefined,
    });

    const reason = await preflight(ASK);

    expect(reason).toContain('工具链在自动检查之后变过');
    expect(reason).toContain('workbench_diy_gate');
    expect(rig.requests).toHaveLength(0);
  });

  it('没跑过门禁：拒绝，并给 workbench_diy_gate 的命令', async () => {
    withBin(root);
    const rig: Rig = { root, requests: [] };
    const preflight = preflightWithGates(
      withSeam(rig, [{ match: '--help', exitCode: 0, stdout: '--preflight' }]),
      { root: () => root, previewOf: () => null, inferredAuthorOf: async () => undefined },
    );

    const reason = await preflight(ASK);

    expect(reason).toContain('还没有跑过自动检查');
    expect(reason).toContain('workbench_diy_gate');
    expect(rig.requests).toHaveLength(0);
  });

  it('缺坐标（没 target / market 没 source）：先拒绝并给坐标，不跑 seam', async () => {
    withBin(root);
    withGatePass(root, dir);
    const rig: Rig = { root, requests: [] };
    const preflight = preflightWithGates(
      withSeam(rig, [{ match: '--help', exitCode: 0, stdout: '--preflight' }]),
      { root: () => root, previewOf: () => null, inferredAuthorOf: async () => undefined },
    );

    const noTarget = await preflight({ ...ASK, arguments: { unit: 'demo' } });
    expect(noTarget).toContain('先确定 target');

    const noSource = await preflight({ ...ASK, arguments: { unit: 'demo', target: 'market' } });
    expect(noSource).toContain('模块来源 id');
    expect(rig.requests).toHaveLength(0);
  });

  it('refresh 只改元数据：不要求坐标、不吃自动检查', async () => {
    withBin(root);
    const rig: Rig = { root, requests: [] };
    const preflight = preflightWithGates(
      withSeam(rig, [{ match: '--help', exitCode: 0, stdout: '--preflight' }]),
      { root: () => root, previewOf: () => null, inferredAuthorOf: async () => undefined },
    );

    expect(await preflight({ ...ASK, arguments: { unit: 'demo', refresh: true } })).toBeUndefined();
    expect(rig.requests).toHaveLength(0);
  });

  it('verify 那一趟不跑预检（它本来就不问）', async () => {
    withBin(root);
    const rig: Rig = { root, requests: [] };
    const preflight = preflightWithGates(
      withSeam(rig, [{ match: '--help', exitCode: 0, stdout: '--preflight' }]),
      { root: () => root, previewOf: () => null, inferredAuthorOf: async () => undefined },
    );

    expect(await preflight({ ...ASK, arguments: { unit: 'demo', verify: true } })).toBeUndefined();
    expect(rig.requests).toHaveLength(0);
  });

  it('请求字段非法（标签含换行）：把同一请求问题作为预检失败返回，不跑 seam', async () => {
    withBin(root);
    withGatePass(root, dir);
    const rig: Rig = { root, requests: [] };
    const preflight = preflightWithGates(
      withSeam(rig, [{ match: '--help', exitCode: 0, stdout: '--preflight' }]),
      { root: () => root, previewOf: () => null, inferredAuthorOf: async () => undefined },
    );

    const reason = await preflight({
      ...ASK,
      arguments: { unit: 'demo', target: 'team', labels: ['一\n二'] },
    });

    expect(reason).toContain('发布前检查未通过');
    expect(reason).toContain('标签是 1–2 个短词：每项一行非空文字');
    expect(rig.requests).toHaveLength(0);
  });
});

describe('门禁凭据开关关着：不凭通行证，退回询问', () => {
  let root = '';

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-preflight-off-'));
    scaffold(root);
  });

  afterEach(() => {
    gates.clear();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('★ 开关关着，没有凭据也放行到审批：发布时会再运行自动检查', async () => {
    withBin(root);
    const rig: Rig = { root, requests: [] };
    const preflight = preflightWithGates(
      withSeam(rig, [
        { match: '--help', exitCode: 0, stdout: '--preflight --json' },
        { match: '--preflight', exitCode: 0, stdout: '{"ok":true,"preflight":true}' },
      ]),
      {
        root: () => root,
        previewOf: () => null,
        inferredAuthorOf: async () => 'Ada',
        gateSwitch: () => ({ enabled: false, source: 'env' }),
      },
    );

    expect(await preflight(ASK)).toBeUndefined();
    expect(rig.requests.some((one) => one.command.includes('--preflight'))).toBe(true);
  });

  it('开关开着又没有凭据：照旧拒绝，并说清先去跑自动检查', async () => {
    withBin(root);
    const rig: Rig = { root, requests: [] };
    const preflight = preflightWithGates(withSeam(rig, []), {
      root: () => root,
      previewOf: () => null,
      inferredAuthorOf: async () => 'Ada',
      gateSwitch: () => ({ enabled: true, source: 'default' }),
    });

    expect(await preflight(ASK)).toContain('自动检查');
    expect(rig.requests).toHaveLength(0);
  });
});
