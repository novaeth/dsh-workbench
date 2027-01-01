import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { REPO, exemptionFilesOf, exemptionProblemsOf, read, sourceIndex, walk } from '../lib.mjs';
import {
  bareShellFindings,
  diyPosixFindings,
  electronFactFindings,
  envPrefixFindings,
  envPrefixProblems,
  homeReadFindings,
  hostOsFindings,
  linkTypeFindings,
  pathSplitFindings,
  pathWriteFindings,
  pathWriteProblems,
  planPosixFindings,
  shellInvocationFindings,
} from '../platform-scan-rules.mjs';

const SOURCE_EXT = /\.(?:ts|tsx|mjs|cjs|js)$/;
const SHELL_EXT = /\.sh$/;
const TEST_FILE = /\.test\.[cm]?[jt]sx?$/;
const ENV_PREFIX_EXEMPTIONS = [
  {
    file: 'packages/adapter-probe/src/toolchain/toolchain.ts',
    binding: '*',
    why: '写的是 node shim 脚本本体：#!/bin/sh 里用 env 设 ELECTRON_RUN_AS_NODE 才是对的',
  },
];

const SHELL_INVOCATION_OWN = 'packages/shared/src/host/platform/ops/shell-render.ts';
const LINK_TYPE_OWN = 'packages/core/scripts/selfcheck/platform-scan-rules.mjs';
const PATH_SPLIT_OWN = 'packages/core/scripts/selfcheck/platform-scan-rules.mjs';
const PATH_WRITE_OWN = 'packages/core/scripts/selfcheck/platform-scan-rules.mjs';
const PATH_WRITE_EXEMPTIONS = [
  {
    file: 'packages/shared/src/host/runtime/desktop-runtime.ts',
    binding: '*',
    why: '给子进程新建的 env 对象：故意归一成 PATH 并删掉原键，消费方读 .PATH',
  },
  {
    file: 'packages/core/scripts/selfcheck/checks/workshop-wiring.mjs',
    binding: '*',
    why: '改的是活的 process.env（Windows 上由 Node 代理解析大小写），不是复制出来的 env',
  },
];
const SHELL_PROBE_OWN = 'packages/core/scripts/selfcheck/lib.mjs';
const PLAN_SCAN_DIRS = ['packages/adapter-supply/src', 'packages/adapter-runtime/src/data'];

function collectSource(out, file) {
  if (TEST_FILE.test(file)) return;
  const source = read(file);
  if (!SOURCE_EXT.test(file) && !SHELL_EXT.test(file) && !source.startsWith('#!')) return;
  out.push({ rel: file.slice(REPO.length + 1).replaceAll('\\', '/'), source });
}

function packageSources() {
  const out = [];
  const packagesRoot = join(REPO, 'packages');
  for (const name of readdirSync(packagesRoot)) {
    for (const sub of ['src', 'scripts', 'bin']) {
      for (const file of walk(join(packagesRoot, name, sub))) collectSource(out, file);
    }
  }
  for (const file of walk(join(REPO, 'scripts'))) collectSource(out, file);
  return out;
}

const LANDING_MANIFEST = join(REPO, 'packages', 'core', 'scripts', 'selfcheck', 'platform-landings.json');

function platformPaths() {
  try {
    const manifest = JSON.parse(read(LANDING_MANIFEST));
    const full = [
      ...Object.keys(manifest.allow ?? {}),
      ...Object.keys(manifest.exempt ?? {}),
      ...Object.values(manifest.landings ?? {}).map((entry) => entry.path),
      ...Object.values(manifest.ports ?? {}).map((entry) => entry.path),
    ].filter((one) => typeof one === 'string' && one !== '');
    const trimmed = full.map((one) => /^packages\/[^/]+\/src\/(.+)$/u.exec(one)?.[1]).filter(Boolean);
    return [...full, ...trimmed];
  } catch {
    return [];
  }
}

const ADAPTERS = platformPaths();

function normal(name) {
  return name.replaceAll('\\', '/');
}

function isAdapter(name) {
  return ADAPTERS.some((suffix) => name.endsWith(suffix));
}

function isTest(name) {
  return name.includes('/__tests__/') || /\.test\.[cm]?[jt]sx?$/.test(name);
}

function runtimeSources() {
  return sourceIndex()
    .map(({ name, source }) => ({ rel: normal(name), source }))
    .filter(({ rel }) => !isAdapter(rel) && !isTest(rel));
}

function srcSources() {
  return packageSources().filter(({ rel }) => rel.includes('/src/'));
}

function diyEntries() {
  const entries = [];
  for (const file of walk(join(REPO, 'packages', 'core', 'src'))) {
    const rel = file.slice(REPO.length + 1).replaceAll('\\', '/');
    if (!/\/diy-[^/]*\.ts$/.test(rel)) continue;
    if (isTest(rel)) continue;
    entries.push({ rel, source: read(file) });
  }
  return entries;
}

function planEntries() {
  const entries = [];
  for (const dir of PLAN_SCAN_DIRS) {
    for (const file of walk(join(REPO, dir))) {
      if (!SOURCE_EXT.test(file)) continue;
      const rel = file.slice(REPO.length + 1).replaceAll('\\', '/');
      if (isTest(rel)) continue;
      entries.push({ rel, source: read(file) });
    }
  }
  return entries;
}

function exemptionsScanOf(entries, exemptions, problems, hits) {
  const raw = entries.flatMap(({ rel, source }) =>
    problems(source).map(() => ({ file: rel, binding: '*' })),
  );
  return [...hits, ...exemptionProblemsOf(exemptions, raw)];
}

function envPrefixScan() {
  const entries = srcSources();
  return exemptionsScanOf(
    entries,
    ENV_PREFIX_EXEMPTIONS,
    envPrefixProblems,
    envPrefixFindings(entries, exemptionFilesOf(ENV_PREFIX_EXEMPTIONS)),
  );
}

function pathWriteScan() {
  const entries = packageSources();
  const skip = exemptionFilesOf(PATH_WRITE_EXEMPTIONS);
  skip.add(PATH_WRITE_OWN);
  return exemptionsScanOf(
    entries,
    PATH_WRITE_EXEMPTIONS,
    pathWriteProblems,
    pathWriteFindings(entries, skip),
  );
}

function criterion({ title, tags, scan, ok, fail = (hits) => hits.join(' · ') }) {
  return {
    title,
    ...(tags === undefined ? {} : { tags }),
    run(_ctx, report) {
      const found = scan();
      const hits = Array.isArray(found) ? found : found.hits;
      const passed = hits.length === 0;
      report(title, passed, passed ? ok(found) : fail(hits, found));
    },
  };
}

function simpleCriterion(title, scan, ok) {
  return criterion({ title, scan, ok });
}

export const checks = [
  simpleCriterion(
    '★ Desktop/Electron 的原始事实只在平台适配器里读（业务代码只许问能力）',
    () => electronFactFindings(runtimeSources()),
    () => '只在 adapters/probe/platform、adapters/probe/toolchain、platform/client 与测试里',
  ),
  simpleCriterion(
    '★ 宿主 OS 的原始判定只在平台适配器里读（业务代码只问 capabilities）',
    () => hostOsFindings(runtimeSources()),
    () => '只在 adapters/probe/platform、toolchain、browser-wake、self-update、runtime-seed 与 client 契约里',
  ),
  criterion({
    title: '★ 数据根只从系统的用户主目录来：源码里不许自己读 HOME 环境变量（Windows 上它常常没设）',
    scan: () => homeReadFindings(packageSources()),
    ok: () => '只用 homedir() / userInfo().homedir',
    fail: (hits) => `改用 homedir()：${hits.join(' · ')}`,
  }),
  criterion({
    title: '★ 环境变量走宿主的 env 覆盖：命令行里不许手拼 env NAME=value / $env:NAME',
    scan: envPrefixScan,
    ok: () =>
      ENV_PREFIX_EXEMPTIONS.length === 0
        ? '都走宿主 resolve({ env }) 的覆盖，命令行里只有命令本身'
        : `都走宿主 resolve({ env }) 的覆盖；例外：${ENV_PREFIX_EXEMPTIONS.map((row) => `${row.file}（${row.why}）`).join('、')}`,
  }),
  criterion({
    title: '★ 起 shell 的写法只有一处：pwsh / bash 的启动参数由渲染层给',
    tags: ['win32'],
    scan: () => shellInvocationFindings(srcSources(), new Set([SHELL_INVOCATION_OWN])),
    ok: () => `只在 ${SHELL_INVOCATION_OWN}（执行缝与自举都从那里拿 invocation）`,
    fail: (hits) => `改用 shell-render 的 invocationOf：${hits.join(' · ')}`,
  }),
  criterion({
    title: '★ DIY 录制这一层没有 POSIX-only 的壳命令（Windows 上没有那些东西）',
    tags: ['win32'],
    scan: () => diyPosixFindings(diyEntries()),
    ok: () => '用 node:fs 与执行缝的 argv：不拼 wc / cat / tail / grep / tr / pkill / kill -0',
  }),
  criterion({
    title: '★ 安装计划里没有 POSIX-only 编排（Windows 上没有 rm -rf / ln -s / cp -R，pwsh 5.1 也不认 ||）',
    tags: ['win32'],
    scan: () => planPosixFindings(planEntries()),
    ok: ({ scanned }) => `计划步骤是 PluginPlanStep[]（run 的 env 字段带环境变量），扫 ${scanned} 个文件零命中`,
    fail: (hits) => `改成 PluginPlanStep[]：${hits.join(' · ')}`,
  }),
  simpleCriterion(
    '★ 建链接必须显式给类型（Windows 上目录链接只能是 junction，不给类型建不起来）',
    () => linkTypeFindings(packageSources(), new Set([LINK_TYPE_OWN])),
    () => '都传了中立的 junction（或走 linkDir），链接类型的平台分支只有 dirLinkTypeOf 一处',
  ),
  simpleCriterion(
    '★ PATH 只许按 node:path 的 delimiter 切（Windows 上分隔符是分号）',
    () => pathSplitFindings(packageSources(), new Set([PATH_SPLIT_OWN])),
    () => 'PATH 都按 node:path 的 delimiter 切',
  ),
  simpleCriterion(
    '★ 写 PATH 时认已有键名（Windows 上是 Path；复制 env 后写死 PATH 会把 System32 顶掉）',
    pathWriteScan,
    () => '写 PATH 都先认已有键名',
  ),
  simpleCriterion(
    '★ 起 POSIX 探针只有一处（脚本与 bin 里写死 bash / sh，换台没装 shell 的机器整条判据就崩）',
    () => bareShellFindings(packageSources(), new Set([SHELL_PROBE_OWN])),
    () => `只有 ${SHELL_PROBE_OWN} 起 POSIX 探针`,
  ),
];
