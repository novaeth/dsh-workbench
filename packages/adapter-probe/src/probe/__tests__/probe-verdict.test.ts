import { describe, expect, it } from 'vitest';
import { aggregate, binStateOf, extensionStateOf, rankOf, worstOf } from '../../index.js';
import { binNeedOf, extensionNeedOf, libNeedOf, needStateOf } from '@dsh-workbench/shared/testing';


const DEMO = extensionNeedOf('inventory', { commands: ['envs'] });
const WORKFLOW = libNeedOf('opencli-workflow', {
  version: '1.1.23',
  purpose: '发布编排',
  sources: [{ kind: 'npm', registryEnv: 'X', registryDefault: 'https://r.invalid/' }],
});

describe('aggregate：交叉依赖并进结论', () => {
  const libMissing = needStateOf(WORKFLOW, 'missing', {
    command: 'npm i --prefix ... opencli-workflow@1.1.23',
    provision: 'ready',
    detail: '共用依赖 opencli-workflow 没装',
  });
  const libUnsatisfied = needStateOf(WORKFLOW, 'unsatisfied', {
    installed: '1.1.20',
    command: 'npm i --prefix ... opencli-workflow@1.1.23',
    detail: '装的是 1.1.20，声明要 1.1.23',
  });
  const libBehind = needStateOf(WORKFLOW, 'outdated', {
    installed: '1.1.22',
    latest: '1.1.23',
    command: 'npm i --prefix ... opencli-workflow@1.1.23',
  });
  const libOk = needStateOf(WORKFLOW, 'ok', { installed: '1.1.23' });
  const extensionOk = needStateOf(DEMO, 'ok');

  it('库缺了 → unit missing，那条 need 带安装命令', () => {
    const out = aggregate('inventory', [DEMO, WORKFLOW], [extensionOk, libMissing]);

    expect(out.status).toBe('missing');
    expect(out.needs.find((need) => need.kind === 'lib')?.command).toContain('opencli-workflow@1.1.23');
    expect(out.detail).toContain('opencli-workflow');
  });

  it('★ 库有新版本（命令都齐）→ 结论是 outdated；显示成「依赖有新版本」由 marketStatus 决定', () => {
    const out = aggregate('inventory', [DEMO, WORKFLOW], [extensionOk, libBehind]);

    expect(out.status).toBe('outdated');
    expect(out.needs.find((need) => need.kind === 'lib')?.latest).toBe('1.1.23');
  });

  it('★ 库在、但装的不是声明要的那一支 → **没装好**（与"没装"同一档），排障区说清差在哪', () => {
    const out = aggregate('inventory', [DEMO, WORKFLOW], [extensionOk, libUnsatisfied]);

    expect(out.status).toBe('missing');
    const state = out.needs.find((need) => need.kind === 'lib');
    expect(state?.detail).toContain('1.1.20');
    expect(state?.detail).toContain('1.1.23');
  });

  it('库都在 → 不影响结论（ok）', () => {
    const out = aggregate('inventory', [DEMO, WORKFLOW], [extensionOk, libOk]);

    expect(out.status).toBe('ok');
    expect(out.needs).toHaveLength(2);
  });

  it('没声明库 → 结论里只有 extension 那条 need', () => {
    const out = aggregate('issues', [DEMO], [extensionOk]);

    expect(out.needs.map((need) => need.kind)).toEqual(['extension']);
  });

  it('required: false 缺了 → 不影响结论（ok），不是 missing', () => {
    const optional = libNeedOf('optional-lib', { required: false });
    const out = aggregate('inventory', [optional], [needStateOf(optional, 'missing')]);

    expect(out.status).toBe('ok');
    expect(out.needs[0]?.status).toBe('missing');
    expect(out.needs[0]?.required).toBe(false);
  });

  it('★ 必装依赖旧 + 可选依赖缺 → 汇总仍是 outdated，可选那条带 required:false', () => {
    const optional = libNeedOf('optional-lib', { required: false });
    const behind = needStateOf(WORKFLOW, 'outdated', {
      installed: '1.1.22',
      latest: '1.1.23',
      command: 'npm i --prefix ... opencli-workflow@1.1.23',
    });
    const out = aggregate(
      'inventory',
      [WORKFLOW, optional],
      [behind, needStateOf(optional, 'missing')],
    );

    expect(out.status).toBe('outdated');
    expect(out.needs.find((need) => need.name === 'optional-lib')?.required).toBe(false);
  });
});

describe('extensionStateOf：装的时候按计划步骤跑', () => {
  it('★ 缺插件 → 那条 need 带上整份计划（可选卸载、宿主通道都还在），不只一行拼起来的命令', () => {
    const need = extensionNeedOf('inventory', {
      sources: [{ kind: 'git', url: 'git@x:demo.git' }],
    });

    const state = extensionStateOf({ need, command: 'opencli', sources: need.sources ?? [] });

    expect(state.status).toBe('missing');
    expect(state.steps?.some((step) => step.kind === 'run' && step.line.includes("git clone 'git@x:demo.git'"))).toBe(true);
    expect(state.command).toContain("git clone 'git@x:demo.git'");
    expect(state.command).not.toContain('plugin install');
  });
});

describe('extensionStateOf：没有来源时不拼旧更新命令', () => {
  it('缺命令且没有声明来源 → 不给命令', () => {
    const state = extensionStateOf({
      need: DEMO,
      hit: { commands: [] },
      command: 'opencli',
      sources: [],
    });

    expect(state.status).toBe('outdated');
    expect(state.command).toBeUndefined();
  });
});

describe('NeedState 严重度与最差汇总', () => {
  const states = ['ok', 'unchecked', 'outdated', 'unsatisfied', 'missing'] as const;

  it('严重度顺序：ok < unchecked < outdated < unsatisfied < missing', () => {
    expect(states.map((state) => rankOf(state))).toEqual([0, 1, 2, 3, 4]);
  });

  it('worstOf 取最差的一条；unchecked 比 ok 差', () => {
    const ok = needStateOf(WORKFLOW, 'ok');
    const unchecked = needStateOf(WORKFLOW, 'unchecked');
    const outdated = needStateOf(WORKFLOW, 'outdated');
    const unsatisfied = needStateOf(WORKFLOW, 'unsatisfied');
    const missing = needStateOf(WORKFLOW, 'missing');

    expect(worstOf([ok, unchecked])).toBe(unchecked);
    expect(worstOf([missing, outdated, unsatisfied])).toBe(missing);
    expect(worstOf([unsatisfied, outdated])).toBe(unsatisfied);
  });
});

describe('extensionStateOf：模块声明的版本下限也要被判', () => {
  const pinned = extensionNeedOf('inventory', { commands: ['envs'], version: '>=0.4.2' });

  it('★ 装的是最新版、但低于声明下限 → unsatisfied（不是 ok，也不是 outdated）', () => {
    const state = extensionStateOf({
      need: pinned,
      hit: { commands: ['envs'] },
      command: 'opencli',
      release: { installed: '0.4.0', latest: '0.4.0' },
      sources: [],
    });

    expect(state.status).toBe('unsatisfied');
    expect(state.detail).toContain('0.4.0');
    expect(state.detail).toContain('>=0.4.2');
  });

  it('★ 低于下限、但源上有新版本 → 仍然是 outdated（升级能修好，优先给升级）', () => {
    const state = extensionStateOf({
      need: pinned,
      hit: { commands: ['envs'] },
      command: 'opencli',
      release: { installed: '0.4.0', latest: '0.5.0' },
      sources: [],
    });

    expect(state.status).toBe('outdated');
    expect(state.latest).toBe('0.5.0');
  });

  it('★ 达到下限 → ok（声明不额外加分）', () => {
    const state = extensionStateOf({
      need: pinned,
      hit: { commands: ['envs'] },
      command: 'opencli',
      release: { installed: '0.4.5' },
      sources: [],
    });

    expect(state.status).toBe('ok');
  });

  it('★ 没声明下限 → 照旧只看命令与新版', () => {
    const state = extensionStateOf({
      need: extensionNeedOf('inventory', { commands: ['envs'] }),
      hit: { commands: ['envs'] },
      command: 'opencli',
      release: { installed: '0.0.1' },
      sources: [],
    });

    expect(state.status).toBe('ok');
  });
});

describe('aggregate：运行时对不上时的结论', () => {

describe('同一个名字被两个模块用不同要求声明 → 各判各的，不把严的那条广播出去', () => {
  it('★ extension：命令集各不相同，插件能力一样，结论分别落在各自缺的那几条上', () => {
    const loose = extensionNeedOf('inventory', { commands: ['envs'] });
    const strict = extensionNeedOf('inventory', { commands: ['envs', 'jobs'] });
    const hit = { commands: ['envs'] };

    const first = extensionStateOf({ need: loose, hit, command: 'opencli', sources: [] });
    const second = extensionStateOf({ need: strict, hit, command: 'opencli', sources: [] });

    expect(first.status).toBe('ok');
    expect(second.status).toBe('outdated');
    expect(second.detail).toContain('jobs');
  });

  it('★ bin：同一个命令，一个只要它在、一个要指定版本，按各自的要求判', () => {
    const presence = { kind: 'bin', name: 'gitops', purpose: '跑平台命令' } as const;
    const anyVersion = { ...presence, install: { kind: 'npm', package: 'opencli-workflow' } } as const;
    const pinned = {
      ...presence,
      install: {
        kind: 'release',
        repo: 'team/gitops',
        version: '1.2.3',
        assets: {},
        bin: 'gitops',
      },
    } as const;

    const loose = binStateOf(anyVersion, true, '1.1.34');
    const strict = binStateOf(pinned, true, '1.1.34');

    expect(loose.status).toBe('ok');
    expect(strict.status).toBe('outdated');
    expect(strict.detail).toContain('1.2.3');
  });

  it('★ bin 安装命令按显式 platform 判，不看当前进程平台', () => {
    const need = binNeedOf('gitops', {
      install: { kind: 'command', line: 'brew install acme/tap/gitops', platforms: ['win32'] },
    });

    const windows = binStateOf(need, false, undefined, undefined, undefined, {
      env: {},
      platform: 'win32',
    });
    const linux = binStateOf(need, false, undefined, undefined, undefined, {
      env: {},
      platform: 'linux',
    });

    expect(windows.command).toBe('brew install acme/tap/gitops');
    expect(linux.command).toBeUndefined();
  });
});

  it('★ 没有问题进来 → 照旧按依赖算', () => {
    const need = extensionNeedOf('inventory', { commands: ['envs'] });
    const capability = aggregate('issues', [need], [needStateOf(need, 'ok')]);

    expect(capability.status).toBe('ok');
  });
});
