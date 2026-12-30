import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { applyChangelog } from '../release/changelog.mjs';
import { readState, writeState } from '../release/release-journal.mjs';
import { RELEASE_STEP_RUNNERS } from '../release/release-step-runners.mjs';
import { NeedsUser, ReleaseError } from '../release/release-util.mjs';

const KINDS = [
  'claim',
  'changelogGate',
  'journal',
  'acceptanceGate',
  'licenseGate',
  'loginGate',
  'preflight',
  'writeChangelog',
  'gate',
  'checks',
  'writeManifest',
  'publish',
  'verify',
  'index',
  'refresh',
  'finish',
];

const roots = [];

function tempRoot() {
  const root = mkdtempSync(join(tmpdir(), 'wb-runners-'));
  roots.push(root);
  return root;
}

function caughtOf(fn) {
  try {
    fn();
    return undefined;
  } catch (error) {
    return error;
  }
}

const manifestOf = (version = '1.0.0') => ({ name: '@t/demo', version, dsh: { workbench: { unit: 'demo' } } });

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('RELEASE_STEP_RUNNERS', () => {
  it('16 个 kind 一条不多一条不少，顺序固定，且只有 publish 带 rollback', () => {
    expect(Object.keys(RELEASE_STEP_RUNNERS)).toEqual(KINDS);
    for (const kind of KINDS) {
      expect(typeof RELEASE_STEP_RUNNERS[kind].run).toBe('function');
    }
    expect(KINDS.filter((kind) => typeof RELEASE_STEP_RUNNERS[kind].rollback === 'function')).toEqual(['publish']);
  });
});

describe('licenseGate', () => {
  it('有 licenseError 原样抛出，没有则放行', () => {
    const error = new ReleaseError('许可证缺失');
    expect(caughtOf(() => RELEASE_STEP_RUNNERS.licenseGate.run({}, { licenseError: error }))).toBe(error);
    expect(caughtOf(() => RELEASE_STEP_RUNNERS.licenseGate.run({}, { licenseError: undefined }))).toBeUndefined();
  });
});

describe('changelogGate', () => {
  it('缺条目且没有 changelogNote → NeedsUser(changelog)', () => {
    const root = tempRoot();
    const error = caughtOf(() =>
      RELEASE_STEP_RUNNERS.changelogGate.run(
        {},
        { root, asked: { changelogNote: '' }, plan: { target: 'market', version: '1.0.0' } },
      ),
    );
    expect(error).toBeInstanceOf(NeedsUser);
    expect(error.step).toBe('changelog');
    expect(error.extra).toEqual({ target: 'market', version: '1.0.0' });
  });

  it('带了 changelogNote 就放行', () => {
    const root = tempRoot();
    expect(
      caughtOf(() =>
        RELEASE_STEP_RUNNERS.changelogGate.run(
          {},
          { root, asked: { changelogNote: '补记更新' }, plan: { target: 'market', version: '1.0.0' } },
        ),
      ),
    ).toBeUndefined();
  });

  it('step.version 覆盖 plan.version 来判条目', () => {
    const root = tempRoot();
    const written = applyChangelog(root, { version: '2.0.0', kind: 'added', note: '新功能', date: '2026-12-30' });
    expect(written?.action).toBe('written');
    expect(
      caughtOf(() =>
        RELEASE_STEP_RUNNERS.changelogGate.run(
          { version: '2.0.0' },
          { root, asked: { changelogNote: '' }, plan: { target: 'market', version: '1.0.0' } },
        ),
      ),
    ).toBeUndefined();
    const error = caughtOf(() =>
      RELEASE_STEP_RUNNERS.changelogGate.run(
        {},
        { root, asked: { changelogNote: '' }, plan: { target: 'market', version: '1.0.0' } },
      ),
    );
    expect(error).toBeInstanceOf(NeedsUser);
    expect(error.extra).toEqual({ target: 'market', version: '1.0.0' });
  });
});

describe('acceptanceGate', () => {
  const run = (root) =>
    caughtOf(() => RELEASE_STEP_RUNNERS.acceptanceGate.run({}, { root, plan: { target: 'registry' } }));

  it('没有 design.json → NeedsUser(acceptance)', () => {
    const error = run(tempRoot());
    expect(error).toBeInstanceOf(NeedsUser);
    expect(error.step).toBe('acceptance');
    expect(error.text).toBe('还没有 design.json。请先在真实卡片上逐条验证，再运行 design accept。');
  });

  it('design.json 不是合法 JSON → NeedsUser(acceptance)，不是直接退出进程', () => {
    const root = tempRoot();
    writeFileSync(join(root, 'design.json'), '{ not json');
    const error = run(root);
    expect(error).toBeInstanceOf(NeedsUser);
    expect(error.step).toBe('acceptance');
    expect(error.text).toContain('design.json 不是合法 JSON');
  });

  it('验收清单为空 → NeedsUser(acceptance)', () => {
    const root = tempRoot();
    writeFileSync(join(root, 'design.json'), JSON.stringify({ acceptance: [] }));
    const error = run(root);
    expect(error).toBeInstanceOf(NeedsUser);
    expect(error.step).toBe('acceptance');
    expect(error.text).toBe('验收清单为空。请先在真实卡片上逐条验证，再运行 design accept。');
  });

  it('还有未勾完的条目 → NeedsUser(acceptance) 打出进度', () => {
    const root = tempRoot();
    writeFileSync(
      join(root, 'design.json'),
      JSON.stringify({ acceptance: [{ checked: true }, { checked: false }, { text: '未勾' }] }),
    );
    const error = run(root);
    expect(error).toBeInstanceOf(NeedsUser);
    expect(error.step).toBe('acceptance');
    expect(error.text).toBe('还有 2 条验收未勾选（1/3）。请先在真实卡片上完成验证，确认无误后再发布。');
  });

  it('全部勾完就放行', () => {
    const root = tempRoot();
    writeFileSync(join(root, 'design.json'), JSON.stringify({ acceptance: [{ checked: true }, { checked: true }] }));
    expect(run(root)).toBeUndefined();
  });
});

describe('writeChangelog', () => {
  it('写入成功回填 changelogReport', () => {
    const root = tempRoot();
    const context = {
      root,
      asked: { changelogKind: 'added', changelogNote: '新增导出' },
      plan: { target: 'market', version: '1.2.0' },
    };
    RELEASE_STEP_RUNNERS.writeChangelog.run({}, context);
    expect(context.changelogReport).toEqual({ version: '1.2.0', action: 'written' });
    expect(readFileSync(join(root, 'CHANGELOG.md'), 'utf8')).toContain('新增导出');
  });

  it('没有 note 且缺条目 → NeedsUser(changelog)', () => {
    const root = tempRoot();
    applyChangelog(root, { version: '1.0.0', kind: 'changed', note: '旧版本', date: '2026-12-29' });
    const error = caughtOf(() =>
      RELEASE_STEP_RUNNERS.writeChangelog.run(
        {},
        { root, asked: { changelogKind: 'changed', changelogNote: '' }, plan: { target: 'market', version: '1.2.0' } },
      ),
    );
    expect(error).toBeInstanceOf(NeedsUser);
    expect(error.step).toBe('changelog');
    expect(error.text).toContain('1.2.0');
    expect(error.extra).toEqual({ target: 'market', version: '1.2.0' });
  });

  it('没有 note 也没有更新日志文件 → NeedsUser(changelog)', () => {
    const root = tempRoot();
    const error = caughtOf(() =>
      RELEASE_STEP_RUNNERS.writeChangelog.run(
        {},
        { root, asked: { changelogKind: 'changed', changelogNote: '' }, plan: { target: 'market', version: '1.2.0' } },
      ),
    );
    expect(error).toBeInstanceOf(NeedsUser);
    expect(error.step).toBe('changelog');
    expect(error.text).toContain('CHANGELOG.md');
  });
});

describe('journal', () => {
  const execOf = (files) => (command, argv = []) => {
    expect(command).toBe('npm');
    expect(argv).toContain('--dry-run');
    return { status: 0, stdout: JSON.stringify([{ files: files.map((path) => ({ path })) }]), stderr: '' };
  };

  it('写 run 记录并回填 fingerprint', () => {
    const root = tempRoot();
    writeFileSync(join(root, 'package.json'), JSON.stringify(manifestOf()));
    const home = join(root, '.home');
    const context = {
      root,
      exec: execOf(['package.json']),
      home,
      unit: 'demo',
      manifest: manifestOf(),
      plan: { target: 'market', version: '1.2.0' },
      flags: {},
      journal: undefined,
      indexPlan: { source: { url: 'https://git.example/demo.git' }, policy: 'follow' },
      tracking: true,
    };
    RELEASE_STEP_RUNNERS.journal.run({}, context);
    expect(context.fingerprint).toMatch(/^[0-9a-f]{16}$/);
    const state = readState(home, 'demo');
    expect(state.target).toBe('market');
    expect(state.name).toBe('@t/demo');
    expect(state.status).toBe('intent');
    expect(state.run.state).toBe('running');
    expect(state.run.phase).toBe('preflight');
    expect(state.run.fingerprint).toBe(context.fingerprint);
    expect(state.run.indexPlan).toEqual({ source: { url: 'https://git.example/demo.git' }, policy: 'follow' });
  });

  it('resume 与 index-only 冻结发布记录里的版本', () => {
    const root = tempRoot();
    const home = join(root, '.home');
    const base = {
      root,
      home,
      unit: 'demo',
      manifest: manifestOf(),
      plan: { target: 'git', version: '2.0.0' },
    };
    RELEASE_STEP_RUNNERS.journal.run({}, { ...base, flags: { resume: true }, journal: { version: '1.0.0' }, fingerprint: 'f'.repeat(16) });
    expect(readState(home, 'demo').version).toBe('1.0.0');
    const otherHome = join(root, '.home-next');
    RELEASE_STEP_RUNNERS.journal.run(
      {},
      { ...base, home: otherHome, flags: { indexOnly: true }, journal: { version: '1.1.0' }, fingerprint: 'a'.repeat(16) },
    );
    expect(readState(otherHome, 'demo').version).toBe('1.1.0');
    const thirdHome = join(root, '.home-plain');
    RELEASE_STEP_RUNNERS.journal.run(
      {},
      { ...base, home: thirdHome, flags: {}, journal: { version: '1.0.0' }, fingerprint: 'b'.repeat(16) },
    );
    expect(readState(thirdHome, 'demo').version).toBeUndefined();
  });
});

describe('publish.rollback', () => {
  const rollback = (context, error) => RELEASE_STEP_RUNNERS.publish.rollback(context, error);

  const seedState = (home, extra = {}) =>
    writeState(home, 'demo', {
      target: 'registry',
      name: '@t/demo',
      version: '1.0.0',
      status: 'intent',
      run: { id: 'run-1', state: 'running', phase: 'publish' },
      ...extra,
    });

  const setup = ({ mode = 'release' } = {}) => {
    const root = tempRoot();
    const home = join(root, '.home');
    const manifest = manifestOf('1.0.0');
    const rollbackManifest = manifestOf('0.9.9');
    writeFileSync(join(root, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    seedState(home);
    const plan = { target: 'registry', mode, manifest, rollbackManifest, version: '1.0.0' };
    const info = { kind: 'registry', target: 'registry', registry: 'https://registry.example/' };
    return { root, home, plan, info };
  };

  const packageVersionAt = (root) => JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;

  it('registry 未开播直接 return，不改状态与 package.json', () => {
    const { root, home, plan, info } = setup();
    expect(rollback({ plan, home, unit: 'demo', info, root, tracking: true }, new ReleaseError('中途失败'))).toBeUndefined();
    expect(readState(home, 'demo').status).toBe('intent');
    expect(readState(home, 'demo').run.state).toBe('running');
    expect(packageVersionAt(root)).toBe('1.0.0');
  });

  it('registry 已发布写 published 状态并保留 run', () => {
    const { root, home, plan, info } = setup();
    rollback(
      { plan, home, unit: 'demo', info, root, tracking: true, publishStarted: true, published: true },
      new ReleaseError('发布中途失败'),
    );
    const state = readState(home, 'demo');
    expect(state.status).toBe('published');
    expect(state.registry).toBe('https://registry.example/');
    expect(state.run.id).toBe('run-1');
    expect(packageVersionAt(root)).toBe('1.0.0');
  });

  it('registry 在 otp 处等用户 → NeedsUser(otp) 直接 return，状态不动', () => {
    const { root, home, plan, info } = setup();
    rollback(
      { plan, home, unit: 'demo', info, root, tracking: true, publishStarted: true, published: false },
      new NeedsUser('otp', '请输入验证码'),
    );
    const state = readState(home, 'demo');
    expect(state.status).toBe('intent');
    expect(state.run.state).toBe('running');
    expect(packageVersionAt(root)).toBe('1.0.0');
  });

  it('registry 真失败 → rollbackFailureOf 回滚 package.json 并中断 run', () => {
    const { root, home, plan, info } = setup();
    rollback(
      { plan, home, unit: 'demo', info, root, tracking: true, publishStarted: true, published: false },
      new ReleaseError('推送失败'),
    );
    const state = readState(home, 'demo');
    expect(packageVersionAt(root)).toBe('0.9.9');
    expect(state.run.state).toBe('interrupted');
    expect(state.run.lastError).toMatchObject({ code: 'registry', text: '推送失败' });
  });

  it('registry 失败且不跟踪 run → 删掉状态文件但仍回滚 package.json', () => {
    const { root, home, plan, info } = setup();
    rollback(
      { plan, home, unit: 'demo', info, root, tracking: false, publishStarted: true, published: false },
      new ReleaseError('推送失败'),
    );
    expect(readState(home, 'demo')).toBeUndefined();
    expect(packageVersionAt(root)).toBe('0.9.9');
  });

  it('registry 失败在 index-only 档不回滚 package.json', () => {
    const { root, home, plan, info } = setup({ mode: 'index-only' });
    rollback(
      { plan, home, unit: 'demo', info, root, tracking: true, publishStarted: true, published: false },
      new ReleaseError('推送失败'),
    );
    expect(packageVersionAt(root)).toBe('1.0.0');
    expect(readState(home, 'demo').run.state).toBe('interrupted');
  });

  it('tarball 已成包 return，未成包才回滚', () => {
    const { root, home, plan } = setup();
    const tarballPlan = { ...plan, target: 'tarball' };
    const info = { kind: 'tarball', target: 'tarball', fileOf: (v) => join(root, `demo-${v}.tgz`) };
    rollback(
      { plan: tarballPlan, home, unit: 'demo', info, root, tracking: true, publishStarted: true, packed: true },
      new ReleaseError('校验失败'),
    );
    expect(packageVersionAt(root)).toBe('1.0.0');
    expect(readState(home, 'demo').run.state).toBe('running');
    rollback(
      { plan: tarballPlan, home, unit: 'demo', info, root, tracking: true, publishStarted: true, packed: false },
      new ReleaseError('打包中途失败'),
    );
    expect(packageVersionAt(root)).toBe('0.9.9');
    expect(readState(home, 'demo').run.lastError).toMatchObject({ code: 'tarball', text: '打包中途失败' });
  });

  it('git 已 commit return，未 commit 才回滚', () => {
    const { root, home, plan } = setup();
    const gitPlan = { ...plan, target: 'git' };
    const info = { kind: 'git', target: 'git', url: 'https://git.example/demo.git', tagOf: (v) => `v${v}`, packagePath: '.' };
    rollback(
      { plan: gitPlan, home, unit: 'demo', info, root, tracking: true, publishStarted: true, gitProgress: { committed: true } },
      new ReleaseError('推送失败'),
    );
    expect(packageVersionAt(root)).toBe('1.0.0');
    expect(readState(home, 'demo').run.state).toBe('running');
    rollback(
      { plan: gitPlan, home, unit: 'demo', info, root, tracking: true, publishStarted: true, gitProgress: { committed: false } },
      new ReleaseError('提交中途失败'),
    );
    expect(packageVersionAt(root)).toBe('0.9.9');
    expect(readState(home, 'demo').run.lastError).toMatchObject({ code: 'git', text: '提交中途失败' });
  });
});
