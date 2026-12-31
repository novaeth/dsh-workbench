import { describe, expect, it } from 'vitest';
import {
  OS,
  PLATFORM_TEST_RUNNER,
  SMOKE_INDEX,
  coveringJobsOf,
  declaredEntriesOf,
  declaredPlatformsOf,
  fullSuiteOf,
  isRegisteredPlatformPath,
  jobCovers,
  jobsOf,
  manifestFindingsOf,
  missingCoverage,
  runnerOsOf,
  scanSource,
  scanTestText,
  smokeScriptFindings,
  testsForOs,
  testsOfEntry,
  testsOfManifest,
  unregisteredHostFactTests,
} from '../selfcheck/platform-ci-rules.mjs';

const jobOf = (id, images, commands, advisory = false) => ({
  id,
  images: new Set(images),
  commands,
  advisory,
});

const workflowsOf = (jobs, name = 'ci.yml') => [{ name, jobs }];

const ALL_LEGS = ['darwin', 'win32', 'linux'];

describe('scanSource', () => {
  it('process.platform 与三 OS 字面量', () => {
    expect(scanSource("export const fine = process.platform === 'win32' ? 1 : 2;")).toEqual(['win32']);
    expect(scanSource("export const fine = 'darwin';")).toEqual(['darwin']);
    expect(scanSource("export const fine = 'linux';")).toEqual(['linux']);
  });

  it('process.platform 透传时补全三 OS', () => {
    expect(scanSource('export const os = process.platform;')).toEqual(OS);
  });

  it('hostOs 标识符记三 OS，win32 import 记 win32', () => {
    expect(scanSource('export const fine = hostOs;')).toEqual(OS);
    expect(scanSource("import { win32 } from 'node:path';\nexport const fine = win32.join('a', 'b');")).toEqual([
      'win32',
    ]);
  });

  it('ComSpec、taskkill 与 taskkill.exe 记 win32', () => {
    expect(scanSource('export const cmd = process.env.ComSpec;')).toEqual(['win32']);
    expect(scanSource("export const cmd = 'taskkill';")).toEqual(['win32']);
    expect(scanSource("export const cmd = 'taskkill.exe';")).toEqual(['win32']);
    expect(scanSource("export const cmd = 'ComSpec';")).toEqual(['win32']);
    expect(scanSource('export const kill = taskkill;')).toEqual(['win32']);
  });

  it('无关代码与类型位置返回 undefined', () => {
    expect(scanSource('export const fine = 1;')).toBeUndefined();
    expect(scanSource('export const fine = 42;')).toBeUndefined();
    expect(scanSource("export type Fine = 'darwin' | 'win32';")).toBeUndefined();
    expect(scanSource('export interface Probe { readonly hostOs: string }')).toBeUndefined();
  });

  it('.tsx 文件名按 TSX 解析', () => {
    expect(scanSource("export const el = <div />;\nexport const os = 'win32';", 'probe.tsx')).toEqual(['win32']);
  });
});

describe('scanTestText', () => {
  it('认出测试里的宿主事实信号', () => {
    expect(scanTestText("export const fine = process.platform === 'win32';")).toBe(true);
    expect(scanTestText('const home = process.env.USERPROFILE;')).toBe(true);
    expect(scanTestText("const c = 'ComSpec';")).toBe(true);
    expect(scanTestText('const c = taskkill;')).toBe(true);
    expect(scanTestText('export const fine = 1;')).toBe(false);
  });
});

describe('登记表读取', () => {
  it('testsOfEntry 接受数组与按 OS 对象', () => {
    expect(testsOfEntry({ tests: ['a.test.ts'] })).toEqual(['a.test.ts']);
    expect(testsOfEntry({ tests: { win32: ['a.test.ts'], linux: ['b.test.ts'] } })).toEqual([
      'a.test.ts',
      'b.test.ts',
    ]);
    expect(testsOfEntry({})).toEqual([]);
  });

  it('testsForOs 按 OS 取测试', () => {
    expect(testsForOs({ tests: ['a.test.ts'] }, 'win32')).toEqual(['a.test.ts']);
    expect(testsForOs({ tests: { win32: ['a.test.ts'] } }, 'win32')).toEqual(['a.test.ts']);
    expect(testsForOs({ tests: { win32: ['a.test.ts'] } }, 'linux')).toEqual([]);
    expect(testsForOs({}, 'win32')).toEqual([]);
  });

  it('testsOfManifest 汇总 allow / landings / ports / suites 并去重排序', () => {
    const manifest = {
      allow: { 'a.ts': { tests: ['z.test.ts', 'a.test.ts'] } },
      landings: { one: { path: 'a.ts', tests: { win32: ['b.test.ts'] } } },
      ports: { two: { path: 'b.ts', tests: ['c.test.ts'] } },
      suites: { shared: ['d.test.ts', 'a.test.ts'] },
    };
    expect(testsOfManifest(manifest)).toEqual([
      'a.test.ts',
      'b.test.ts',
      'c.test.ts',
      'd.test.ts',
      'z.test.ts',
    ]);
  });

  it('declaredEntriesOf 与 declaredPlatformsOf', () => {
    const manifest = {
      allow: { 'allow.ts': { os: ['win32'] } },
      landings: { one: { path: 'landing.ts', platforms: ['darwin', 'linux'], tests: [] } },
      ports: { two: { path: '  ' }, three: { path: 'port.ts', os: ['win32'] } },
    };
    const declared = declaredEntriesOf(manifest);
    expect(Object.keys(declared).sort()).toEqual(['allow.ts', 'landing.ts', 'port.ts']);
    expect(declared['landing.ts']?.id).toBe('one');
    expect(declaredPlatformsOf(declared['landing.ts'])).toEqual(['darwin', 'linux']);
    expect(declaredPlatformsOf(declared['allow.ts'])).toEqual(['win32']);
    expect(declaredPlatformsOf({})).toEqual([]);
  });

  it('isRegisteredPlatformPath 认 allow 与带 path 的 landings / ports', () => {
    const manifest = {
      allow: { 'a.ts': {} },
      landings: { one: { path: 'landing.ts' }, idOnly: {} },
      ports: { two: { path: 'port.ts' } },
    };
    expect(isRegisteredPlatformPath('a.ts', manifest)).toBe(true);
    expect(isRegisteredPlatformPath('landing.ts', manifest)).toBe(true);
    expect(isRegisteredPlatformPath('port.ts', manifest)).toBe(true);
    expect(isRegisteredPlatformPath('b.ts', manifest)).toBe(false);
    expect(isRegisteredPlatformPath('idOnly', manifest)).toBe(false);
  });

  it('unregisteredHostFactTests 过滤已登记测试', () => {
    expect(unregisteredHostFactTests(['a.test.ts'], new Set()).length).toBe(1);
    expect(unregisteredHostFactTests(['a.test.ts'], new Set(['a.test.ts']))).toEqual([]);
  });
});

describe('runnerOsOf', () => {
  it('认 ubuntu / macos / windows 并剥掉引号', () => {
    expect(runnerOsOf('ubuntu-latest')).toBe('linux');
    expect(runnerOsOf("'macos-14'")).toBe('darwin');
    expect(runnerOsOf('windows-2022')).toBe('win32');
    expect(runnerOsOf('self-hosted')).toBeUndefined();
  });
});

describe('jobsOf', () => {
  it('matrix.include 的 os、runs-on 与单行 run', () => {
    const jobs = jobsOf(
      [
        'jobs:',
        '  test:',
        '    strategy:',
        '      matrix:',
        '        include:',
        '          - os: windows-2022',
        '          - os: ubuntu-latest',
        '    runs-on: macos-14',
        '    steps:',
        '      - run: pnpm test',
      ].join('\n'),
    );
    expect(jobs.length).toBe(1);
    expect([...jobs[0].images].sort()).toEqual(['darwin', 'linux', 'win32']);
    expect(jobs[0].commands).toEqual(['pnpm test']);
    expect(jobs[0].advisory).toBe(false);
  });

  it('多行 run 块与 CRLF', () => {
    const text = [
      'jobs:',
      '  smoke:',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      - run: |',
      `          node ${PLATFORM_TEST_RUNNER}`,
      '',
    ].join('\r\n');
    const jobs = jobsOf(text);
    expect(jobs[0].images.has('linux')).toBe(true);
    expect(jobs[0].commands[0]).toContain(PLATFORM_TEST_RUNNER);
  });

  it('advisory、runs-on 为表达式与 jobs 之后的顶层键', () => {
    const jobs = jobsOf(
      [
        'jobs:',
        '  advisory:',
        `    runs-on: \${{ matrix.os }}`,
        '    continue-on-error: true',
        '    steps:',
        '      - run: pnpm -w run test',
        '',
        'env:',
        '  FOO: bar',
      ].join('\n'),
    );
    expect(jobs.length).toBe(1);
    expect(jobs[0].advisory).toBe(true);
    expect(jobs[0].images.size).toBe(0);
    expect(jobs[0].commands).toEqual(['pnpm -w run test']);
  });
});

describe('fullSuiteOf 与覆盖判定', () => {
  const pkg = '@dsh-workbench/shared';
  const testRel = 'packages/shared/src/host/shell/__tests__/shell-text.test.ts';

  it('fullSuiteOf 认全量命令，不认指定测试文件', () => {
    expect(fullSuiteOf('pnpm -w run check', pkg)).toBe(true);
    expect(fullSuiteOf('pnpm --workspace-root run coverage', pkg)).toBe(true);
    expect(fullSuiteOf(`pnpm --filter ${pkg} run test`, pkg)).toBe(true);
    expect(fullSuiteOf(`pnpm --filter ${pkg} run coverage`, pkg)).toBe(true);
    expect(fullSuiteOf('pnpm --filter @dsh-workbench/other run test', pkg)).toBe(false);
    expect(fullSuiteOf('vitest run', pkg)).toBe(true);
    expect(fullSuiteOf(`vitest run ${testRel}`, pkg)).toBe(false);
  });

  it('jobCovers 认测试路径、包内路径、runner 脚本与全量 suite', () => {
    expect(jobCovers(jobOf('a', [], [`vitest run ${testRel}`]), testRel, pkg)).toBe(true);
    expect(jobCovers(jobOf('a', [], ['vitest run src/host/shell/__tests__/shell-text.test.ts']), testRel, pkg)).toBe(
      true,
    );
    expect(jobCovers(jobOf('a', [], [`node ${PLATFORM_TEST_RUNNER}`]), testRel, pkg)).toBe(true);
    expect(jobCovers(jobOf('a', [], ['pnpm -w run check']), testRel, pkg)).toBe(true);
    const unrelated = 'packages/shared/src/host/seam/__tests__/process.test.ts';
    expect(jobCovers(jobOf('a', [], [`vitest run ${unrelated}`]), testRel, pkg)).toBe(false);
  });

  it('coveringJobsOf 与 missingCoverage：advisory 不计、OS 要对上', () => {
    const workflowsList = [
      { name: 'ci.yml', jobs: [jobOf('leg', ['win32'], [`node ${PLATFORM_TEST_RUNNER}`])] },
      { name: 'advisory.yml', jobs: [jobOf('adv', ['win32'], [`node ${PLATFORM_TEST_RUNNER}`], true)] },
    ];
    const covering = coveringJobsOf(testRel, workflowsList, pkg);
    expect(covering.map((one) => one.job)).toEqual(['leg', 'adv']);
    expect(missingCoverage(testRel, 'win32', workflowsList, pkg)).toBe(false);
    expect(missingCoverage(testRel, 'linux', workflowsList, pkg)).toBe(true);
    const advisoryOnly = [{ name: 'advisory.yml', jobs: [jobOf('adv', ['win32'], [`node ${PLATFORM_TEST_RUNNER}`], true)] }];
    expect(missingCoverage(testRel, 'win32', advisoryOnly, pkg)).toBe(true);
  });
});

describe('smokeScriptFindings', () => {
  const smokeWorkflow = (job) => [{ name: 'platform-smoke.yml', jobs: [job] }];

  it('smoke job 齐全且跑 SMOKE_INDEX、入口存在 → 零命中', () => {
    const job = jobOf('smoke', ALL_LEGS, [`node ${SMOKE_INDEX}`]);
    expect(smokeScriptFindings(smokeWorkflow(job), true)).toEqual([]);
  });

  it('没有 smoke job', () => {
    expect(smokeScriptFindings([], true)).toEqual(['platform-smoke.yml 里没有 smoke job：平台冒烟不再被 CI 跑']);
    expect(smokeScriptFindings([{ name: 'platform-smoke.yml', jobs: [] }], true)).toEqual([
      'platform-smoke.yml 里没有 smoke job：平台冒烟不再被 CI 跑',
    ]);
  });

  it('advisory、缺腿、没跑入口、入口不存在', () => {
    const job = jobOf('smoke', ['linux'], ['pnpm -w run check'], true);
    const findings = smokeScriptFindings(smokeWorkflow(job), false);
    expect(findings).toEqual([
      'platform-smoke 的 smoke job 是 advisory：平台腿不再阻塞',
      'platform-smoke 少了 darwin、win32 腿',
      `${SMOKE_INDEX} 没被 platform-smoke 跑到：目录里新加的冒烟脚本不会被执行`,
      `${SMOKE_INDEX} 不存在：冒烟脚本没有入口`,
    ]);
  });
});

describe('manifestFindingsOf', () => {
  const pkgName = '@dsh-workbench/shared';
  const siteRel = 'packages/shared/src/host/platform/facts.ts';
  const testRel = 'packages/shared/src/host/platform/__tests__/facts.test.ts';
  const suiteTest = 'packages/shared/src/host/platform/__tests__/suite.test.ts';
  const runnerJob = jobOf('platform', ALL_LEGS, [`node ${PLATFORM_TEST_RUNNER}`]);

  const envOf = (over = {}) => ({
    manifest: {
      landings: {
        facts: { path: siteRel, platforms: ['win32'], tests: { win32: [testRel] } },
      },
      ports: {},
      allow: {},
      suites: { shared: [suiteTest] },
      exempt: {},
    },
    hasFile: (rel) => rel === testRel || rel === suiteTest,
    hostFactTests: [testRel, suiteTest],
    pkgNameOf: () => pkgName,
    ...over,
  });

  it('干净登记零命中', () => {
    const sites = new Map([[siteRel, ['win32']]]);
    expect(manifestFindingsOf(sites, workflowsOf([runnerJob]), envOf())).toEqual([]);
  });

  it('豁免域里的站点跳过', () => {
    const sites = new Map([['packages/shared/src/host/legacy.ts', ['win32']]]);
    const env = envOf({
      manifest: { landings: {}, ports: {}, allow: {}, suites: {}, exempt: { 'packages/shared/src/host/legacy.ts': {} } },
      hostFactTests: [],
    });
    expect(manifestFindingsOf(sites, workflowsOf([runnerJob]), env)).toEqual([]);
  });

  it('平台调用点未登记', () => {
    const sites = new Map([['packages/shared/src/host/unlisted.ts', ['win32']]]);
    const env = envOf({
      manifest: { landings: {}, ports: {}, allow: {}, suites: {}, exempt: {} },
      hostFactTests: [],
    });
    expect(manifestFindingsOf(sites, workflowsOf([runnerJob]), env)).toEqual([
      'packages/shared/src/host/unlisted.ts 是平台调用点，但登记表里没有它（或只写了 id 没指到 path）',
    ]);
  });

  it('只写 id 没写 path 也算未登记', () => {
    const sites = new Map([[siteRel, ['win32']]]);
    const env = envOf({
      manifest: {
        ...envOf().manifest,
        landings: { facts: { platforms: ['win32'], tests: { win32: [testRel] } } },
      },
    });
    expect(manifestFindingsOf(sites, workflowsOf([runnerJob]), env)).toEqual([
      `${siteRel} 是平台调用点，但登记表里没有它（或只写了 id 没指到 path）`,
    ]);
  });

  it('allow 里没有 reason', () => {
    const sites = new Map([[siteRel, ['win32']]]);
    const env = envOf({
      manifest: {
        ...envOf().manifest,
        landings: {},
        allow: { [siteRel]: { platforms: ['win32'], tests: { win32: [testRel] } } },
      },
    });
    expect(manifestFindingsOf(sites, workflowsOf([runnerJob]), env)).toEqual([
      `${siteRel} 在 allow 里但没有 reason：迁移基线必须写清为什么先放行`,
    ]);
  });

  it('平台分支变了', () => {
    const sites = new Map([[siteRel, ['darwin', 'win32']]]);
    expect(manifestFindingsOf(sites, workflowsOf([runnerJob]), envOf())).toContain(
      `${siteRel} 的平台分支变了：登记写 win32，源码是 darwin+win32`,
    );
  });

  it('没登记任何测试', () => {
    const sites = new Map([[siteRel, ['win32']]]);
    const env = envOf({
      manifest: {
        ...envOf().manifest,
        landings: { facts: { path: siteRel, platforms: ['win32'], tests: [] } },
        suites: { shared: [suiteTest] },
      },
      hostFactTests: [suiteTest],
    });
    expect(manifestFindingsOf(sites, workflowsOf([runnerJob]), env)).toEqual([`${siteRel} 没登记任何测试`]);
  });

  it('登记的测试不存在', () => {
    const sites = new Map([[siteRel, ['win32']]]);
    const env = envOf({ hasFile: (rel) => rel === suiteTest, hostFactTests: [suiteTest] });
    expect(manifestFindingsOf(sites, workflowsOf([runnerJob]), env)).toEqual([
      `${siteRel} 登记的测试不存在：${testRel}`,
      `${siteRel} 的 win32 分支没有任何测试在 win32 腿上跑（登记：${testRel}）`,
    ]);
  });

  it('OS 分支没有登记按 OS 的测试', () => {
    const sites = new Map([[siteRel, ['win32']]]);
    const env = envOf({
      manifest: {
        ...envOf().manifest,
        landings: { facts: { path: siteRel, platforms: ['win32'], tests: { linux: [testRel] } } },
      },
    });
    expect(manifestFindingsOf(sites, workflowsOf([runnerJob]), env)).toContain(
      `${siteRel} 的 win32 分支没有登记按 OS 的测试`,
    );
  });

  it('OS 分支没有任何测试在对应腿上跑', () => {
    const sites = new Map([[siteRel, ['win32']]]);
    const darwinOnly = [{ name: 'ci.yml', jobs: [jobOf('platform', ['darwin'], [`node ${PLATFORM_TEST_RUNNER}`])] }];
    const findings = manifestFindingsOf(sites, darwinOnly, envOf());
    expect(findings).toContain(
      `${siteRel} 的 win32 分支没有任何测试在 win32 腿上跑（登记：${testRel}）`,
    );
    expect(findings).toContain(`${PLATFORM_TEST_RUNNER} 少了 win32 腿`);
    expect(findings).toContain(`${PLATFORM_TEST_RUNNER} 少了 linux 腿`);
  });

  it('advisory job 不算覆盖', () => {
    const sites = new Map([[siteRel, ['win32']]]);
    const advisory = [{ name: 'adv.yml', jobs: [jobOf('platform', ALL_LEGS, [`node ${PLATFORM_TEST_RUNNER}`], true)] }];
    expect(manifestFindingsOf(sites, advisory, envOf())).toContain(
      `${siteRel} 的 win32 分支没有任何测试在 win32 腿上跑（登记：${testRel}）`,
    );
  });

  it('登记表里但已不算平台调用点', () => {
    const sites = new Map();
    const findings = manifestFindingsOf(sites, workflowsOf([runnerJob]), envOf());
    expect(findings).toContain(`${siteRel} 在登记表里，但已经不算平台调用点（或文件没了）`);
  });

  it('suites 为空与 suite 测试不存在', () => {
    const sites = new Map([[siteRel, ['win32']]]);
    const env = envOf({
      manifest: { ...envOf().manifest, suites: { empty: [], broken: [suiteTest] } },
      hasFile: (rel) => rel === testRel,
      hostFactTests: [testRel, suiteTest],
    });
    expect(manifestFindingsOf(sites, workflowsOf([runnerJob]), env)).toEqual([
      'suites.empty 是空的',
      `suites.broken 登记的测试不存在：${suiteTest}`,
    ]);
  });

  it('宿主事实测试没登记', () => {
    const sites = new Map([[siteRel, ['win32']]]);
    const env = envOf({ hostFactTests: [testRel, suiteTest, 'packages/shared/src/host/__tests__/rogue.test.ts'] });
    expect(manifestFindingsOf(sites, workflowsOf([runnerJob]), env)).toEqual([
      'packages/shared/src/host/__tests__/rogue.test.ts 有宿主事实，但不在 sites[].tests 或 suites 里：登记后才会在对应腿上跑',
    ]);
  });

  it('runner 没被任何 workflow 跑到', () => {
    const sites = new Map([[siteRel, ['win32']]]);
    const findings = manifestFindingsOf(sites, workflowsOf([jobOf('other', ALL_LEGS, ['pnpm -w run build'])]), envOf());
    expect(findings).toContain(`${PLATFORM_TEST_RUNNER} 没被任何 workflow 跑到：清单里的平台测试没有腿`);
  });

  it('runner 少了 OS 腿', () => {
    const sites = new Map([[siteRel, ['win32']]]);
    const partial = workflowsOf([jobOf('platform', ['win32', 'linux'], [`node ${PLATFORM_TEST_RUNNER}`])]);
    expect(manifestFindingsOf(sites, partial, envOf())).toEqual([`${PLATFORM_TEST_RUNNER} 少了 darwin 腿`]);
  });
});
