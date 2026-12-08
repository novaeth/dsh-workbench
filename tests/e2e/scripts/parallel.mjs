import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const runScript = path.join(root, 'tests', 'e2e', 'scripts', 'run.mjs');
const cli = path.join(root, 'node_modules', '@playwright', 'test', 'cli.js');
const config = path.join(root, 'tests', 'e2e', 'playwright.config.ts');

function runtimeDir() {
  const value = process.env.WB_E2E_RUNTIME_DIR?.trim() ?? '';
  return value === '' ? path.join(root, 'tests', 'e2e', '.runtime') : path.resolve(root, value);
}

function reportsDir(ordinal) {
  const value = process.env.WB_E2E_REPORTS_DIR?.trim() ?? '';
  const base = value === '' ? path.join(root, 'tests', 'e2e', 'reports') : path.resolve(root, value);
  return path.join(base, `shard-${String(ordinal)}`);
}

function splitGrep(argv) {
  const rest = [];
  let grep;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--grep') {
      grep = argv[index + 1] ?? '';
      index += 1;
      continue;
    }
    if (arg.startsWith('--grep=')) {
      grep = arg.slice('--grep='.length);
      continue;
    }
    rest.push(arg);
  }
  return { grep, rest };
}

function listTests(args, grep) {
  const argv = [cli, 'test', '--config', config, ...args, ...(grep === undefined ? [] : ['--grep', grep]), '--list', '--reporter=json'];
  const result = spawnSync(process.execPath, argv, { cwd: root, env: process.env, encoding: 'utf8' });
  if (result.status !== 0) {
    console.error(result.stderr.slice(-2000));
    throw new Error('列不出用例：先跑一次 pnpm e2e:scenes 让 tests/e2e/.runtime 里有场景清单');
  }
  const parsed = JSON.parse(result.stdout);
  const titles = [];
  const walk = (suites) => {
    for (const suite of suites ?? []) {
      for (const spec of suite.specs ?? []) titles.push(spec.title);
      walk(suite.suites);
    }
  };
  walk(parsed.suites);
  return titles;
}

function bucketsOf(titles) {
  const buckets = new Map();
  for (const title of titles) {
    const key = title.includes(' / ') ? `group:${title.split(' / ')[0]}` : `test:${title}`;
    const list = buckets.get(key) ?? [];
    list.push(title);
    buckets.set(key, list);
  }
  return [...buckets.entries()].sort((left, right) => right[1].length - left[1].length);
}

function planOf(buckets, count) {
  const loads = Array.from({ length: count }, () => 0);
  const plans = Array.from({ length: count }, () => []);
  for (const [key, titles] of buckets) {
    let target = 0;
    for (let index = 1; index < count; index += 1) {
      if (loads[index] < loads[target]) target = index;
    }
    loads[target] += titles.length;
    plans[target].push([key, titles]);
  }
  return plans.map((plan, index) => ({ ordinal: index + 1, load: loads[index], plan }));
}

function escapeRe(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function grepOf(plan) {
  return plan
    .flatMap(([, titles]) => titles.map((title) => `${escapeRe(title)}$`))
    .join('|');
}

function seedCatalog() {
  const result = spawnSync(
    process.execPath,
    [runScript, '--project=scenes', '--grep', '独立验收'],
    { cwd: root, env: { ...process.env, WB_E2E_REUSE_HOME: '1' }, stdio: 'inherit' },
  );
  if (result.status !== 0) throw new Error('准备场景清单失败');
}

function waitFor(child) {
  return new Promise((resolve) => {
    child.on('exit', (code) => resolve(code ?? 1));
    child.on('error', () => resolve(1));
  });
}

const onlyShard = process.env.WB_E2E_SHARD?.trim() ?? '';
const shardMatch = /^(\d+)\/(\d+)$/u.exec(onlyShard);

if (onlyShard !== '' && shardMatch === null) {
  console.error(`WB_E2E_SHARD 要写 i/n，收到：${onlyShard}`);
  process.exit(2);
}

const count = shardMatch === null ? Number(process.env.WB_E2E_SHARDS ?? '3') : Number(shardMatch[2]);
const ordinal = shardMatch === null ? 0 : Number(shardMatch[1]);

if (shardMatch === null && (!Number.isInteger(count) || count < 1)) {
  console.error(`WB_E2E_SHARDS 要是正整数，收到：${process.env.WB_E2E_SHARDS ?? ''}`);
  process.exit(2);
}

if (shardMatch !== null && (ordinal < 1 || ordinal > count)) {
  console.error(`WB_E2E_SHARD 的 i 要在 1..${String(count)}，收到：${onlyShard}`);
  process.exit(2);
}

const argv = process.argv.slice(2).filter((arg) => arg !== '--');
const { grep, rest } = splitGrep(argv);

if (shardMatch !== null && !existsSync(path.join(runtimeDir(), 'scenes.json'))) seedCatalog();

const titles = listTests(rest, grep);
const plans = planOf(bucketsOf(titles), count).filter((one) => one.plan.length > 0);

if (shardMatch !== null) {
  const chosen = plans.find((one) => one.ordinal === ordinal);
  if (chosen === undefined) {
    console.error(`[e2e] 分片 ${onlyShard} 分不到用例`);
    process.exit(1);
  }
  const child = spawn(process.execPath, [runScript, ...rest, '--grep', grepOf(chosen.plan)], {
    cwd: root,
    env: { ...process.env, WB_E2E_REUSE_HOME: '1' },
    stdio: 'inherit',
  });
  process.exit(await waitFor(child));
}

console.log(`[e2e] ${String(titles.length)} 条用例分到 ${String(plans.length)} 个分片：` + plans.map((one) => `${String(one.ordinal)}/${String(count)}=${String(one.load)}`).join(' · '));

const children = plans.map(({ ordinal: index, plan }) => {
  const env = {
    ...process.env,
    WB_E2E_RUNTIME_DIR: path.join(runtimeDir(), `shard-${String(index)}`),
    WB_E2E_REPORTS_DIR: reportsDir(index),
  };
  return spawn(process.execPath, [runScript, ...rest, '--grep', grepOf(plan)], { cwd: root, env, stdio: 'inherit' });
});

const codes = await Promise.all(children.map(waitFor));
const failed = codes.filter((code) => code !== 0).length;
if (failed > 0) {
  console.error(`[e2e] ${String(failed)}/${String(plans.length)} 个分片失败`);
  process.exit(1);
}
