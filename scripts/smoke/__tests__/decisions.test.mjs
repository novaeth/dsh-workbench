import { describe, expect, it } from 'vitest';
import { frontAppMatched, frontAppVerdict } from '../decisions/front-app.mjs';
import {
  appendVerdict,
  argvRoundTripVerdict,
  callOperatorVerdict,
  pwshArgvRoundTripVerdict,
  spacedPathVerdict,
  timeoutVerdict,
} from '../decisions/platform-shell.mjs';
import { installPlanVerdict, legacyLineVerdict } from '../decisions/install-plan.mjs';
import {
  bundleRowVerdict,
  danglingVerdict,
  packedVerdict,
  preflightVerdict,
  productHealVerdict,
  reachabilityVerdict,
  seededVerdict,
  storePinVerdict,
} from '../decisions/runtime-heal.mjs';
import { linksVerdict } from '../decisions/self-update-links.mjs';
import { pathsVerdict } from '../decisions/paths.mjs';

const byName = (checks, part) => checks.find((check) => check.name.includes(part));

describe('平台冒烟纯裁决：paths / front-app', () => {
  it('中文空格路径与目录链接全过', () => {
    const checks = pathsVerdict({
      text: '中文 and spaces\n',
      parentIsDir: true,
      linkText: 'a',
      linkIsSymbolic: true,
      linkPointsTarget: true,
      linkRemoved: true,
      targetFileExists: true,
    });
    expect(checks).toHaveLength(6);
    expect(checks.every((check) => check.ok)).toBe(true);
  });

  it('removePath 删掉目标或留了链接都判红', () => {
    const checks = pathsVerdict({
      text: '中文 and spaces\n',
      parentIsDir: true,
      linkText: 'a',
      linkIsSymbolic: true,
      linkPointsTarget: true,
      linkRemoved: false,
      targetFileExists: true,
    });
    expect(byName(checks, 'removePath').ok).toBe(false);
  });

  it('前台应用按平台匹配预期', () => {
    expect(frontAppMatched('com.apple.TextEdit', 'darwin')).toBe(true);
    expect(frontAppMatched('1234', 'linux')).toBe(true);
    expect(frontAppMatched('1234', 'win32')).toBe(true);
    expect(frontAppMatched('TextEdit', 'darwin')).toBe(false);
    expect(frontAppMatched('abc', 'linux')).toBe(false);
  });

  it('前台上报四问：读得出、对得上、带回得来、找不到不装成功', () => {
    const checks = frontAppVerdict({
      os: 'darwin',
      app: 'com.apple.TextEdit',
      exitCode: 0,
      raw: 'com.apple.TextEdit\n',
      backCommand: 'open -a TextEdit',
      backExitCode: 0,
      missingExitCode: 1,
    });
    expect(checks.every((check) => check.ok)).toBe(true);
    const bad = frontAppVerdict({
      os: 'darwin',
      app: '',
      exitCode: 1,
      raw: '',
      backCommand: undefined,
      backExitCode: undefined,
      missingExitCode: 0,
    });
    expect(bad.every((check) => check.ok === false)).toBe(true);
  });
});

describe('平台冒烟纯裁决：platform-shell', () => {
  it('argv 往返：正常 JSON 相等过，非零退出或坏 JSON 走 bad', () => {
    expect(argvRoundTripVerdict({ args: ['a', 'b'], exitCode: 0, stdout: '["a","b"]\n', stderr: '' })).toEqual({
      bad: false,
      ok: true,
      detail: '',
    });
    expect(argvRoundTripVerdict({ args: ['a'], exitCode: 2, stdout: '', stderr: 'boom' })).toMatchObject({
      bad: true,
      ok: false,
    });
    expect(argvRoundTripVerdict({ args: ['a'], exitCode: 0, stdout: 'not-json', stderr: '' })).toMatchObject({
      bad: true,
      ok: false,
    });
    expect(pwshArgvRoundTripVerdict({ args: ['a'], exitCode: 0, stdout: '["b"]', stderr: '', rendered: 'x' })).toMatchObject({
      bad: false,
      ok: false,
    });
  });

  it('调用运算符与启动参数按渲染层口径判', () => {
    const checks = callOperatorVerdict({
      pwshQuoted: "& 'C:/a b/tool' 'x y'",
      pwshPlain: 'node x',
      bashQuoted: "'C:/a b/tool' 'x y'",
      pwshInvocation: { file: 'pwsh', args: ['-NoProfile', '-NonInteractive', '-Command', "& 'x'"] },
      pwshQuotedLine: "'pwsh' '-NoProfile'",
      bashInvocation: { file: 'bash', args: ['-c', 'echo hi'] },
    });
    expect(checks.every((check) => check.ok)).toBe(true);
    const bad = callOperatorVerdict({
      pwshQuoted: "'C:/a b/tool' 'x y'",
      pwshPlain: 'node x',
      bashQuoted: "'C:/a b/tool' 'x y'",
      pwshInvocation: { file: 'pwsh', args: ['-NoProfile', '-NonInteractive', '-Command', "'x'"] },
      pwshQuotedLine: "pwsh 'x'",
      bashInvocation: { file: 'bash', args: ['-c', 'echo hi'] },
    });
    expect(bad.filter((check) => !check.ok)).toHaveLength(3);
  });

  it('带空格参数、超时、追加读回按事实判', () => {
    expect(spacedPathVerdict({ exitCode: 0, got: ['a b', "c'd"], stderr: '' }).ok).toBe(true);
    expect(spacedPathVerdict({ exitCode: 0, got: ['a b'], stderr: '' }).ok).toBe(false);
    expect(timeoutVerdict({ timedOut: true, spent: 1200 }).ok).toBe(true);
    expect(timeoutVerdict({ timedOut: true, spent: 9000 }).ok).toBe(false);
    const good = '{"entries":[{"url":"https://a.test/接口"}]}\n{"entries":[{"url":"https://a.test/b"}]}\n';
    expect(appendVerdict({ text: good }).every((check) => check.ok)).toBe(true);
    expect(appendVerdict({ text: 'x\n' }).every((check) => check.ok === false)).toBe(true);
  });
});

describe('平台冒烟纯裁决：install-plan', () => {
  const goodFacts = () => ({
    error: undefined,
    target: '/t',
    channelJs: 'channel-v1\n',
    registry: 'https://registry.test.invalid/',
    witnesses: [{ kind: 'run' }, { kind: 'remove', marker: true }, { kind: 'mkdir' }, { kind: 'copy', marker: false, dir: true }],
    installArgv: ['install', '--prefix', '/t'],
    copied: 'channel-v1\n',
    nested: 'deep\n',
    viaLink: 'channel-v1\n',
    linked: true,
    points: true,
    failed: { tool: 'pnpm', argv: ['fail'], failed: true },
    failedFound: true,
    failedBeforeOpencli: true,
    opencliArgv: ['list', '--catalog', '-f', 'json'],
    opencliRegistry: 'https://registry.test.invalid/',
    leaked: [],
  });

  it('整条计划十一问全过', () => {
    const checks = installPlanVerdict(goodFacts());
    expect(checks).toHaveLength(11);
    expect(checks.every((check) => check.ok)).toBe(true);
  });

  it('失败 run 顺序颠倒、泄漏 env、读不到 copy 都判红', () => {
    const facts = goodFacts();
    facts.failedBeforeOpencli = false;
    facts.leaked = ['NPM_CONFIG_REGISTRY=x'];
    facts.copied = '读不到';
    const checks = installPlanVerdict(facts);
    expect(byName(checks, 'optional 的失败 run').ok).toBe(false);
    expect(byName(checks, '命令行里搜不到').ok).toBe(false);
    expect(byName(checks, 'copy 把渠道内容').ok).toBe(false);
  });

  it('旧写法反例：非零退出且链接没落地才过', () => {
    expect(legacyLineVerdict({ exitCode: 1, stderr: '', legacyExists: false, legacyTarget: '/l' }).every((check) => check.ok)).toBe(true);
    expect(legacyLineVerdict({ exitCode: 0, stderr: '', legacyExists: true, legacyTarget: '/l' }).every((check) => check.ok === false)).toBe(true);
  });
});

describe('平台冒烟纯裁决：runtime-heal', () => {
  it('store pin 三问：命令不写 store-dir、dir 指向 toolchain、旧记录不污染', () => {
    const checks = storePinVerdict({ commandStore: '', commandDir: '/tc', expectedDir: '/tc', afterForeignStore: '' });
    expect(checks.every((check) => check.ok)).toBe(true);
    expect(storePinVerdict({ commandStore: '/s', commandDir: '/tc', expectedDir: '/tc', afterForeignStore: '/f' }).filter((check) => !check.ok)).toHaveLength(2);
  });

  it('断链不算装好、真文件才算；pnpm 主版本锁 10；tarball/前置/种子各一问', () => {
    expect(danglingVerdict({ linkExists: false, linkPkgExists: false, realPkgExists: true }).every((check) => check.ok)).toBe(true);
    expect(danglingVerdict({ linkExists: true, linkPkgExists: true, realPkgExists: false }).every((check) => check.ok === false)).toBe(true);
    expect(reachabilityVerdict({ major: 10 })[0].ok).toBe(true);
    expect(reachabilityVerdict({ major: 9 })[0].ok).toBe(false);
    expect(packedVerdict({ exists: true, exitCode: 0 })[0].ok).toBe(true);
    expect(packedVerdict({ exists: false, exitCode: 1 })[0].ok).toBe(false);
    expect(preflightVerdict({ ok: true, note: '' })[0].ok).toBe(true);
    expect(seededVerdict({ exitCode: 0, modulesExists: true })[0].ok).toBe(true);
    expect(seededVerdict({ exitCode: 1, modulesExists: true })[0].ok).toBe(false);
  });

  it('就地自愈五问：一次成功、留 prev、store 换到 B、opencli 在位、失败重装一次', () => {
    const good = {
      ok: true,
      attempts: 1,
      firstDetail: 'ok',
      prevCount: 1,
      storeAfter: '/b',
      storeB: '/b',
      storeMatches: true,
      opencliPkgExists: true,
      toolchainOpencliDir: '/tc',
      retryOk: true,
      retryReinstalled: true,
      retried: 2,
    };
    expect(productHealVerdict(good).every((check) => check.ok)).toBe(true);
    const bad = productHealVerdict({ ...good, attempts: 2, prevCount: 0, storeMatches: false, opencliPkgExists: false, retried: 1 });
    expect(bad.filter((check) => !check.ok)).toHaveLength(5);
    expect(productHealVerdict({ ...good, firstDetail: 'ERR_PNPM_UNEXPECTED_STORE' })[0].ok).toBe(false);
  });

  it('清单那一行五问：补回末尾、幂等、缺依赖/坏 JSON 拒绝且不写', () => {
    const good = {
      bundle: '@dsh-workbench/core',
      firstRepaired: true,
      firstSelected: true,
      firstBundles: ['@deepseek-ai/dsh-base', '@dsh-workbench/core'],
      secondRepaired: false,
      afterSame: true,
      refused: 'dependency-missing',
      refusedSame: true,
      unreadable: 'broken-manifest',
      unreadableSame: true,
    };
    expect(bundleRowVerdict(good).every((check) => check.ok)).toBe(true);
    const bad = bundleRowVerdict({ ...good, firstBundles: ['@dsh-workbench/core'], refused: 'none', unreadableSame: false });
    expect(bad.filter((check) => !check.ok)).toHaveLength(3);
  });
});

describe('平台冒烟纯裁决：self-update-links', () => {
  const goodFacts = () => ({
    migration: {
      linkedNew: true,
      realDirCount: 0,
      fingerprintOld: '1:10',
      oldFingerprint: '1:10',
      bundlesRow: true,
      marker: { state: 'pending-restart' },
      installedCore: true,
    },
    next: { linkedNewer: true, fingerprintNew: '2:20', newFingerprint: '2:20' },
    incomplete: {
      linkedNewer: true,
      exitCode: 1,
      bundlesRow: true,
      marker: { state: 'failed', reason: 'incomplete' },
      fingerprintNewer: '3:30',
      newerFingerprint: '3:30',
      badInstalled: false,
    },
    rollback: {
      linkedBad: true,
      currentLinkTarget: '/bad',
      marker: { state: 'pending-restart' },
      versionInstalls: 1,
      otherInstalls: 2,
      supersededExists: true,
    },
    home: { stampsEqual: true, currentStamps: ['missing', 'missing'] },
  });

  it('五段十七问全过', () => {
    const checks = linksVerdict(goodFacts());
    expect(checks).toHaveLength(17);
    expect(checks.every((check) => check.ok)).toBe(true);
  });

  it('旧目录被改、缺行、marker 不对、额外重装、碰真实数据根都判红', () => {
    const facts = goodFacts();
    facts.migration.fingerprintOld = '1:11';
    facts.migration.bundlesRow = false;
    facts.incomplete.marker = { state: 'pending-restart' };
    facts.incomplete.badInstalled = true;
    facts.rollback.versionInstalls = 2;
    facts.home.stampsEqual = false;
    const checks = linksVerdict(facts);
    expect(checks.filter((check) => !check.ok)).toHaveLength(6);
  });
});
