#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execaSync } from 'execa';
import { DATA_ROOT_IDS, inspectionOf, patchIdsOf } from '../packages/core/scripts/data-root-rules.mjs';

const PROFILE_FILES = ['package.json', 'cordis.patch.yml'];
const DATA_ROOTS = ['sessions', 'storages', 'attachments'];
const REPO_DIR = fileURLToPath(new URL('..', import.meta.url));

function defaultExec(command, args, { cwd = REPO_DIR } = {}) {
  const result = execaSync(command, args, { cwd, reject: false, stdin: 'ignore' });
  return {
    exitCode: typeof result.exitCode === 'number' ? result.exitCode : 1,
    stdout: typeof result.stdout === 'string' ? result.stdout : '',
    stderr: typeof result.stderr === 'string' ? result.stderr : '',
  };
}

function sha256Of(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function baselineLinesOf(webDir) {
  const lines = [];
  for (const name of PROFILE_FILES) {
    const file = join(webDir, name);
    if (existsSync(file) && statSync(file).isFile()) lines.push(`${sha256Of(file)}  ${file}`);
  }
  return lines;
}

function changesOf(before, after) {
  const beforeLines = before === '' ? [] : before.split('\n');
  const afterLines = after === '' ? [] : after.split('\n');
  const beforeSet = new Set(beforeLines);
  const afterSet = new Set(afterLines);
  return [
    ...beforeLines.filter((line) => !afterSet.has(line)).map((line) => `- ${line}`),
    ...afterLines.filter((line) => !beforeSet.has(line)).map((line) => `+ ${line}`),
  ];
}

function normalizedDumpOf(text) {
  return text.replace(
    /\/profiles\/(?:web|workbench)\/cordis\.patch\.yml/g,
    '/profiles/<profile>/cordis.patch.yml',
  );
}

function sidebarDisabledOf(dump) {
  const lines = dump.split('\n');
  const index = lines.indexOf('- id: ui-sidebar');
  if (index === -1) return false;
  return lines.slice(index + 1, index + 3).some((line) => line.includes('disabled: true'));
}

export function runVerify(options = {}) {
  const env = options.env ?? process.env;
  const args = options.args ?? [];
  const repoDir = options.repoDir ?? REPO_DIR;
  const log = options.log ?? ((line) => console.log(line));
  const exec = options.exec ?? defaultExec;
  const dshHome = env.DSH_HOME?.trim() || join(homedir(), '.dsh');
  const webDir = join(dshHome, 'profiles', 'web');
  const wbDir = join(dshHome, 'profiles', 'workbench');
  const baseline = options.baselinePath ?? join(repoDir, '.verify', 'web-profile.sha256');
  let failed = false;
  const ok = (message) => log(`  ✅ ${message}`);
  const bad = (message) => {
    log(`  ❌ ${message}`);
    failed = true;
  };
  const info = (message) => log(`  · ${message}`);

  if (args.includes('--record')) {
    const lines = baselineLinesOf(webDir);
    mkdirSync(dirname(baseline), { recursive: true });
    writeFileSync(baseline, lines.length === 0 ? '' : `${lines.join('\n')}\n`);
    log(`已记录 web profile 基线 → ${baseline}`);
    log('之后任何时刻跑 node scripts/verify.mjs 都能证明 web 是否被动过。');
    return { ok: true };
  }

  log('=== ⓪ 代码接线自检（不依赖 dsh 运行时）===');
  const selfcheck = exec('pnpm', ['--filter', '@dsh-workbench/core', '--silent', 'run', 'selfcheck'], {
    cwd: repoDir,
  });
  if (selfcheck.exitCode === 0) ok('接线自检（packages/core 的 selfcheck）全部通过');
  else bad('接线自检有失败项，单独运行看明细：pnpm --filter @dsh-workbench/core run selfcheck');

  log('=== ① web profile 是否被动过 ===');
  if (!existsSync(baseline)) {
    info('还没有基线；先跑一次 node scripts/verify.mjs --record（越早越好）');
  } else {
    const now = baselineLinesOf(webDir).join('\n');
    const recorded = readFileSync(baseline, 'utf8').replace(/\n$/, '');
    if (now === recorded) {
      ok('web 的 package.json 与 cordis.patch.yml 与基线完全一致');
    } else {
      bad('web profile 发生了变化：');
      for (const line of changesOf(recorded, now)) log(`      ${line}`);
      info('先说清楚责任：工作台对 web 的 profile **只有读路径**（设置 → 「配置同步」读的是它的');
      info('cordis.patch.yml；写路径指的全是工作台自己那份，见 ADR-0044）；写 web 的只有 dsh 自己的');
      info('Settings 页。所以这条红通常等于「用户自己改过 web 的设置」，不是工作台动的手。');
      info('确认改动是你自己做的、内容正常之后，重记基线并**把旧的那份留档**（本仓已经有这个约定）：');
      info('  cp .verify/web-profile.sha256 .verify/web-profile.sha256.pre-<改了什么>');
      info('  node scripts/verify.mjs --record');
    }
  }

  log('=== ② 组合树：工作台行在位 · 出厂左栏被禁用 · 没有叠层回来 ===');
  if (!existsSync(join(wbDir, 'package.json'))) {
    bad("profile 'workbench' 不存在，先跑 packages/core/scripts/seed-profile.sh");
  } else {
    const webDump = normalizedDumpOf(exec('dsh', ['web', '--dump-config'], { cwd: repoDir }).stdout);
    const rawWbDump = exec('dsh', ['workbench', '--dump-config'], { cwd: repoDir }).stdout;
    const wbDump = normalizedDumpOf(rawWbDump);
    info('web vs workbench 组合树差异（仅供参考）：');
    for (const line of changesOf(webDump, wbDump)) log(`      ${line}`);
    if (rawWbDump.includes('id: workbench')) ok('工作台插件行已进入 workbench 组合树');
    else bad('工作台插件行不在组合树里 —— 检查 cordis.patch.yml / dsh.profile.bundles');
    if (sidebarDisabledOf(rawWbDump)) ok('出厂 ui-sidebar 已在 workbench 组合树中被禁用');
    else bad('ui-sidebar 未被禁用 —— 左栏会和出厂 SidebarRoot 抢 sidebar 槽');
    const launcher = join(repoDir, 'packages/core/bin/dsh-workbench');
    const launcherText = existsSync(launcher) ? readFileSync(launcher, 'utf8') : '';
    if (launcherText.includes('WEB_PATCH')) {
      bad('启动器又在叠 web 的 patch —— 那一层盖住的行在 :3081 改不动（ADR-0044）');
    } else {
      ok('启动器只叠工作台自己那层（sandbox 可写根），没有 web 设置的叠层');
    }
    const wbPatch = join(wbDir, 'cordis.patch.yml');
    if (existsSync(wbPatch) && !readFileSync(wbPatch, 'utf8').includes('id: llm-')) {
      info('工作台自己那层还没有模型供应商行 —— 起工作台后去 设置 → 「配置同步」从 web 拉一次');
    }
  }

  log('=== ③ 会话 / 项目 / 附件是否跟 web 共用数据根 ===');
  for (const name of DATA_ROOTS) {
    const full = join(dshHome, name);
    if (existsSync(full) && statSync(full).isDirectory()) {
      ok(`${full} （${readdirSync(full).length} 个顶层条目）`);
    } else {
      info(`${full} 尚未创建`);
    }
  }

  log('=== ④ 工作台 profile 不再隔离数据、可写根在位 ===');
  const wbPatch = join(wbDir, 'cordis.patch.yml');
  if (!existsSync(wbPatch)) {
    for (const id of DATA_ROOT_IDS) ok(`${id} 不在工作台 profile 里`);
    bad(`可写根那一行不在 ${wbPatch} 中`);
  } else {
    const text = readFileSync(wbPatch, 'utf8');
    const state = inspectionOf(text);
    if (state.broken) {
      bad(`工作台 profile 的 ${state.reason}`);
      bad(`可写根那一行不在 ${wbPatch} 中`);
    } else {
      const present = new Set([...state.ours, ...state.custom].map((block) => block.id));
      for (const id of DATA_ROOT_IDS) {
        if (present.has(id)) bad(`${id} 还在 ${wbPatch} 里 —— 删掉它（下次启动会把数据并回 ${dshHome}）`);
        else ok(`${id} 不在工作台 profile 里`);
      }
      if (patchIdsOf(text).includes('sandbox-policy')) ok('可写根（sandbox-policy）在位');
      else bad(`可写根那一行不在 ${wbPatch} 中`);
    }
  }

  log('=== ⑤ 隔离行没有漏进任何 profile ===');
  let leak = 0;
  const profilesDir = join(dshHome, 'profiles');
  const profileDirs =
    existsSync(profilesDir) && statSync(profilesDir).isDirectory()
      ? readdirSync(profilesDir, { withFileTypes: true }).filter((entry) => entry.isDirectory())
      : [];
  for (const entry of profileDirs) {
    const patchPath = join(profilesDir, entry.name, 'cordis.patch.yml');
    if (!existsSync(patchPath)) continue;
    const state = inspectionOf(readFileSync(patchPath, 'utf8'));
    if (state.broken) {
      bad(`profile '${entry.name}' 的 ${state.reason}`);
      leak = 1;
      continue;
    }
    const ids = [...new Set([...state.ours, ...state.custom].map((block) => block.id))];
    if (ids.length > 0) {
      bad(
        `profile '${entry.name}' 的会话根被覆盖了（${ids.join(' / ')}） —— 删掉那三行（session-persistence-jsonl / storage-json / attachment-local）`,
      );
      leak = 1;
    }
  }
  if (leak === 0) ok('所有 profile 都没有会话根覆盖');

  log('');
  log(failed ? '存在失败项，见上方 ❌。' : '全部通过。');
  return { ok: !failed };
}

const entry = process.argv[1] === undefined ? '' : resolve(process.argv[1]);
if (entry === fileURLToPath(import.meta.url)) {
  const result = runVerify({ args: process.argv.slice(2) });
  process.exit(result.ok ? 0 : 1);
}
