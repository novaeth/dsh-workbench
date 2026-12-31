import ts from 'typescript';

export const PLATFORM_TEST_RUNNER = 'scripts/ci/platform-tests.mjs';
export const SMOKE_INDEX = 'scripts/smoke/index.mjs';
export const OS = ['darwin', 'win32', 'linux'];
const OS_SET = new Set(OS);
const CANDIDATE = /process\.platform|\bhostOs\b|\bwin32\b|\bdarwin\b|\blinux\b|\bComSpec\b|\btaskkill\b/;
const TEST_CANDIDATE = /process\.platform|\bUSERPROFILE\b|\bComSpec\b|\btaskkill\b/u;

function inTypePosition(node) {
  if (node === undefined) return false;
  return (
    ts.isTypeNode(node) ||
    ts.isImportDeclaration(node) ||
    ts.isExportDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isPropertySignature(node) ||
    ts.isPropertyDeclaration(node)
  );
}

export function scanSource(text, name = 'probe.ts') {
  if (!CANDIDATE.test(text)) return undefined;
  const source = ts.createSourceFile(
    name,
    text,
    ts.ScriptTarget.Latest,
    true,
    name.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found = new Set();
  let sensitive = false;
  let passThrough = false;
  const mark = (os) => {
    sensitive = true;
    for (const one of os) found.add(one);
  };
  const visit = (node, parent) => {
    if (
      ts.isPropertyAccessExpression(node) &&
      node.name.text === 'platform' &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'process'
    ) {
      sensitive = true;
      passThrough = true;
    }
    if (
      ts.isPropertyAccessExpression(node) &&
      node.name.text === 'ComSpec' &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'env'
    ) {
      mark(['win32']);
    }
    if (
      ts.isIdentifier(node) &&
      (node.text === 'hostOs' || node.text === 'win32' || node.text === 'ComSpec' || node.text === 'taskkill') &&
      !inTypePosition(parent) &&
      !(ts.isPropertyAccessExpression(parent) && parent.name === node)
    ) {
      mark(node.text === 'hostOs' ? OS : ['win32']);
    }
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && !inTypePosition(parent)) {
      if (OS_SET.has(node.text)) mark([node.text]);
      if (node.text === 'taskkill' || node.text === 'taskkill.exe' || node.text === 'ComSpec') mark(['win32']);
    }
    ts.forEachChild(node, (child) => visit(child, node));
  };
  visit(source, undefined);
  if (!sensitive) return undefined;
  if (found.size === 0 && passThrough) for (const one of OS) found.add(one);
  return OS.filter((one) => found.has(one));
}

export function scanTestText(text) {
  return TEST_CANDIDATE.test(text);
}

export function testsOfEntry(entry) {
  if (Array.isArray(entry.tests)) return entry.tests;
  if (typeof entry.tests === 'object' && entry.tests !== null) return Object.values(entry.tests).flat();
  return [];
}

export function testsForOs(entry, os) {
  if (Array.isArray(entry.tests)) return entry.tests;
  if (typeof entry.tests === 'object' && entry.tests !== null && Array.isArray(entry.tests[os])) {
    return entry.tests[os];
  }
  return [];
}

export function testsOfManifest(manifest) {
  const out = new Set();
  for (const group of ['allow', 'landings', 'ports']) {
    for (const entry of Object.values(manifest[group] ?? {})) {
      for (const test of testsOfEntry(entry)) out.add(test);
    }
  }
  for (const tests of Object.values(manifest.suites ?? {})) {
    for (const test of tests ?? []) out.add(test);
  }
  return [...out].sort();
}

function declaredTestsOf(manifest) {
  return new Set(testsOfManifest(manifest));
}

export function declaredPlatformsOf(entry) {
  if (Array.isArray(entry.platforms)) return entry.platforms;
  return Array.isArray(entry.os) ? entry.os : [];
}

export function isRegisteredPlatformPath(rel, manifest) {
  if (Object.hasOwn(manifest.allow ?? {}, rel)) return true;
  for (const group of ['landings', 'ports']) {
    for (const entry of Object.values(manifest[group] ?? {})) {
      if (entry.path === rel) return true;
    }
  }
  return false;
}

export function declaredEntriesOf(manifest) {
  const out = { ...(manifest.allow ?? {}) };
  for (const group of ['landings', 'ports']) {
    for (const [id, entry] of Object.entries(manifest[group] ?? {})) {
      if (typeof entry.path === 'string' && entry.path.trim() !== '') out[entry.path] = { ...entry, id };
    }
  }
  return out;
}

export function unregisteredHostFactTests(tests, declared) {
  return tests.filter((test) => !declared.has(test));
}

export function runnerOsOf(image) {
  const clean = image.replace(/^['"]|['"]$/gu, '');
  if (/^ubuntu/iu.test(clean)) return 'linux';
  if (/^macos/iu.test(clean)) return 'darwin';
  if (/^windows/iu.test(clean)) return 'win32';
  return undefined;
}

export function jobsOf(text) {
  const lines = text.split(/\r?\n/u);
  const jobs = [];
  const indentOf = (line) => (line.match(/^\s*/u)?.[0].length ?? 0);
  let current;
  let inJobs = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (/^jobs:\s*$/u.test(line)) {
      inJobs = true;
      continue;
    }
    if (!inJobs) continue;
    if (line.trim() !== '' && indentOf(line) === 0) break;
    const header = /^ {2}([A-Za-z0-9_-]+):\s*$/u.exec(line);
    if (header !== null) {
      current = { id: header[1], images: new Set(), commands: [], advisory: false };
      jobs.push(current);
      continue;
    }
    if (current === undefined) continue;
    if (/^ {4}continue-on-error:\s*true\s*$/u.test(line)) current.advisory = true;
    const run = /^\s+(?:-\s+)?run:\s*(.*)$/u.exec(line);
    if (run !== null) {
      const body = run[1].trim();
      if (body === '|' || body === '>' || body === '|-' || body === '>-') {
        const base = indentOf(line);
        const block = [];
        let next = index + 1;
        while (next < lines.length && (lines[next].trim() === '' || indentOf(lines[next]) > base)) {
          block.push(lines[next]);
          next += 1;
        }
        current.commands.push(block.join('\n'));
        index = next - 1;
      } else if (body !== '') {
        current.commands.push(body);
      }
      continue;
    }
    const matrixOs = /^\s*-\s*os:\s*([^\s#]+)/u.exec(line);
    if (matrixOs !== null) {
      const mapped = runnerOsOf(matrixOs[1]);
      if (mapped !== undefined) current.images.add(mapped);
      continue;
    }
    const runsOn = /^\s+runs-on:\s*([^\s#]+)/u.exec(line);
    if (runsOn !== null && !runsOn[1].startsWith('${{')) {
      const mapped = runnerOsOf(runsOn[1]);
      if (mapped !== undefined) current.images.add(mapped);
    }
  }
  return jobs;
}

export function fullSuiteOf(command, pkgName) {
  if (/\bpnpm\s+(?:-w|--workspace-root)\s+run\s+(?:check|coverage)\b/u.test(command)) return true;
  if (new RegExp(`pnpm\\s+--filter\\s+${pkgName.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}\\s+run\\s+(?:test|coverage)\\b`, 'u').test(command)) {
    return true;
  }
  return /\bvitest\s+run\b/u.test(command) && !/(?:src|scripts)\/[^\s]*\.test\.[cm]?[jt]sx?/u.test(command);
}

export function jobCovers(job, testRel, pkgName) {
  const pkgRel = testRel.replace(/^packages\/[^/]+\//u, '');
  for (const command of job.commands) {
    if (command.includes(testRel) || command.includes(pkgRel)) return true;
    if (command.includes(PLATFORM_TEST_RUNNER)) return true;
    if (fullSuiteOf(command, pkgName)) return true;
  }
  return false;
}

export function coveringJobsOf(testRel, workflowsList, pkgName) {
  const out = [];
  for (const workflow of workflowsList) {
    for (const job of workflow.jobs) {
      if (jobCovers(job, testRel, pkgName)) {
        out.push({ workflow: workflow.name, job: job.id, oses: job.images, advisory: job.advisory });
      }
    }
  }
  return out;
}

export function missingCoverage(testRel, os, workflowsList, pkgName) {
  return !coveringJobsOf(testRel, workflowsList, pkgName).some((one) => !one.advisory && one.oses.has(os));
}

export function smokeScriptFindings(workflowsList, hasSmokeIndex) {
  const findings = [];
  const workflow = workflowsList.find((one) => one.name === 'platform-smoke.yml');
  const job = workflow?.jobs.find((one) => one.id === 'smoke');
  if (job === undefined) {
    return ['platform-smoke.yml 里没有 smoke job：平台冒烟不再被 CI 跑'];
  }
  if (job.advisory) findings.push('platform-smoke 的 smoke job 是 advisory：平台腿不再阻塞');
  const missingOs = OS.filter((one) => !job.images.has(one));
  if (missingOs.length > 0) findings.push(`platform-smoke 少了 ${missingOs.join('、')} 腿`);
  const commands = job.commands.join('\n');
  if (!commands.includes(SMOKE_INDEX)) {
    findings.push(`${SMOKE_INDEX} 没被 platform-smoke 跑到：目录里新加的冒烟脚本不会被执行`);
  }
  if (!hasSmokeIndex) findings.push(`${SMOKE_INDEX} 不存在：冒烟脚本没有入口`);
  return findings;
}

export function manifestFindingsOf(sites, workflowsList, env) {
  const findings = [];
  const manifest = env.manifest;
  const declared = declaredEntriesOf(manifest);
  const declaredTests = declaredTestsOf(manifest);
  for (const [rel, os] of sites) {
    if (Object.hasOwn(manifest.exempt ?? {}, rel)) continue;
    const entry = declared[rel];
    if (entry === undefined || !isRegisteredPlatformPath(rel, manifest)) {
      findings.push(`${rel} 是平台调用点，但登记表里没有它（或只写了 id 没指到 path）`);
      continue;
    }
    if (Object.hasOwn(manifest.allow ?? {}, rel) && (entry.reason ?? '').trim() === '') {
      findings.push(`${rel} 在 allow 里但没有 reason：迁移基线必须写清为什么先放行`);
    }
    const declaredOs = [...declaredPlatformsOf(entry)].sort();
    const found = [...os].sort();
    if (declaredOs.join(',') !== found.join(',')) {
      findings.push(`${rel} 的平台分支变了：登记写 ${declaredOs.join('+') || '空'}，源码是 ${found.join('+')}`);
    }
    const tests = testsOfEntry(entry);
    if (tests.length === 0) {
      findings.push(`${rel} 没登记任何测试`);
      continue;
    }
    const present = [];
    for (const test of tests) {
      if (env.hasFile(test)) present.push(test);
      else findings.push(`${rel} 登记的测试不存在：${test}`);
    }
    for (const one of os) {
      const osTests = testsForOs(entry, one);
      if (osTests.length === 0) {
        findings.push(`${rel} 的 ${one} 分支没有登记按 OS 的测试`);
        continue;
      }
      if (!osTests.some((test) => present.includes(test) && !missingCoverage(test, one, workflowsList, env.pkgNameOf(test)))) {
        findings.push(`${rel} 的 ${one} 分支没有任何测试在 ${one} 腿上跑（登记：${osTests.join('、') || '无'}）`);
      }
    }
  }
  for (const rel of Object.keys(declared)) {
    if (!sites.has(rel)) findings.push(`${rel} 在登记表里，但已经不算平台调用点（或文件没了）`);
  }
  for (const [name, tests] of Object.entries(manifest.suites ?? {})) {
    if (!Array.isArray(tests) || tests.length === 0) {
      findings.push(`suites.${name} 是空的`);
      continue;
    }
    for (const test of tests) {
      if (!env.hasFile(test)) findings.push(`suites.${name} 登记的测试不存在：${test}`);
    }
  }
  for (const test of unregisteredHostFactTests(env.hostFactTests, declaredTests)) {
    findings.push(`${test} 有宿主事实，但不在 sites[].tests 或 suites 里：登记后才会在对应腿上跑`);
  }
  const runnerJobs = [];
  for (const workflow of workflowsList) {
    for (const job of workflow.jobs) {
      if (job.commands.some((command) => command.includes(PLATFORM_TEST_RUNNER))) runnerJobs.push(job);
    }
  }
  if (runnerJobs.length === 0) {
    findings.push(`${PLATFORM_TEST_RUNNER} 没被任何 workflow 跑到：清单里的平台测试没有腿`);
  } else {
    for (const one of OS) {
      if (!runnerJobs.some((job) => job.images.has(one))) findings.push(`${PLATFORM_TEST_RUNNER} 少了 ${one} 腿`);
    }
  }
  return findings;
}
