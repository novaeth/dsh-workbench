import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const shards = Number(process.env.WB_E2E_SHARDS ?? '3');

if (!Number.isInteger(shards) || shards < 1) {
  console.error(`WB_E2E_SHARDS 要是正整数，收到：${process.env.WB_E2E_SHARDS ?? ''}`);
  process.exit(2);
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
  const cli = path.join(root, 'node_modules', '@playwright', 'test', 'cli.js');
  const config = path.join(root, 'tests', 'e2e', 'playwright.config.ts');
  const argv = [cli, 'test', '--config', config, ...args, ...(grep === undefined ? [] : ['--grep', grep]), '--list', '--reporter=json'];
  const result = spawnSync(process.execPath, argv, { cwd: root, env: process.env, encoding: 'utf8' });
  if (result.status !== 0) {
    console.error(result.stderr.slice(-2000));
    throw new Error('列不出用例：先跑一次 \'pnpm e2e:scenes\' 让 tests/e2e/.runtime 里有场景清单');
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

function planOf(buckets) {
  const loads = Array.from({ length: shards }, () => 0);
  const plans = Array.from({ length: shards }, () => []);
  for (const [key, titles] of buckets) {
    let target = 0;
    for (let index = 1; index < shards; index += 1) {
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

const argv = process.argv.slice(2).filter((arg) => arg !== '--');
const { grep, rest } = splitGrep(argv);
const titles = listTests(rest, grep);
const plans = planOf(bucketsOf(titles)).filter((one) => one.plan.length > 0);

console.log(`[e2e] ${String(titles.length)} 条用例分到 ${String(plans.length)} 个分片：` + plans.map((one) => `${String(one.ordinal)}/${String(shards)}=${String(one.load)}`).join(' · '));

const children = plans.map(({ ordinal, plan }) => {
  const env = {
    ...process.env,
    WB_E2E_RUNTIME_DIR: path.join(root, 'tests', 'e2e', '.runtime', `shard-${String(ordinal)}`),
    WB_E2E_REPORTS_DIR: path.join(root, 'tests', 'e2e', 'reports', `shard-${String(ordinal)}`),
  };
  return spawn(
    process.execPath,
    [path.join(root, 'tests', 'e2e', 'scripts', 'run.mjs'), ...rest, '--grep', grepOf(plan)],
    { cwd: root, env, stdio: 'inherit' },
  );
});

const codes = await Promise.all(
  children.map(
    (child) =>
      new Promise((resolve) => {
        child.on('exit', (code) => resolve(code ?? 1));
        child.on('error', () => resolve(1));
      }),
  ),
);

const failed = codes.filter((code) => code !== 0).length;
if (failed > 0) {
  console.error(`[e2e] ${String(failed)}/${String(plans.length)} 个分片失败`);
  process.exit(1);
}
