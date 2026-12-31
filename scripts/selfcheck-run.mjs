import { availableParallelism } from 'node:os';
import { createInterface } from 'node:readline';
import { execa } from 'execa';
import { fileURLToPath } from 'node:url';
import { sweepProbes } from './selfcheck-sweep.mjs';
import { reportAndExit } from './selfcheck-report.mjs';

export function planChecks(checks) {
  const providedBy = new Map();
  checks.forEach((check, index) => {
    for (const field of check.provides ?? []) {
      const owners = providedBy.get(field) ?? [];
      owners.push(index);
      providedBy.set(field, owners);
    }
  });

  const usable = new Set(checks.keys());
  const missingOf = new Map();
  let changed = true;
  while (changed) {
    changed = false;
    const available = new Set();
    for (const index of usable) {
      for (const field of checks[index].provides ?? []) available.add(field);
    }
    for (const index of [...usable]) {
      const own = new Set(checks[index].provides ?? []);
      const missing = (checks[index].needs ?? []).filter((field) => !own.has(field) && !available.has(field));
      if (missing.length > 0) {
        usable.delete(index);
        missingOf.set(index, missing);
        changed = true;
      }
    }
  }

  const indegree = new Map([...usable].map((index) => [index, 0]));
  const edges = new Map([...usable].map((index) => [index, new Set()]));
  for (const index of usable) {
    const own = new Set(checks[index].provides ?? []);
    for (const field of new Set(checks[index].needs ?? [])) {
      if (own.has(field)) continue;
      for (const provider of providedBy.get(field) ?? []) {
        if (!usable.has(provider) || provider === index) continue;
        if (!edges.get(provider).has(index)) {
          edges.get(provider).add(index);
          indegree.set(index, indegree.get(index) + 1);
        }
      }
    }
  }

  const ordered = [];
  const done = new Set();
  while (ordered.length < usable.size) {
    let next = -1;
    for (const index of [...usable].sort((a, b) => a - b)) {
      if (!done.has(index) && indegree.get(index) === 0) {
        next = index;
        break;
      }
    }
    if (next === -1) {
      for (const index of [...usable].sort((a, b) => a - b)) {
        if (!done.has(index)) ordered.push(checks[index]);
      }
      break;
    }
    done.add(next);
    ordered.push(checks[next]);
    for (const target of edges.get(next)) indegree.set(target, indegree.get(target) - 1);
  }

  const blocked = [...missingOf.entries()]
    .sort(([left], [right]) => left - right)
    .map(([index, missing]) => ({ check: checks[index], missing }));
  return { ordered, blocked };
}

const ITEM = 'WB_SELFCHECK_ITEM';

function valueOf(args, flag) {
  const at = args.indexOf(flag);
  if (at === -1) return undefined;
  const next = args[at + 1];
  return next === undefined || next.startsWith('--') ? '' : next;
}

function parseArgs(args) {
  const onlyRaw = valueOf(args, '--only');
  const only = onlyRaw === undefined ? undefined : new RegExp(onlyRaw, 'u');
  const wanted = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--tag') wanted.push(args[index + 1] ?? '');
    else if (arg.startsWith('--tag=')) wanted.push(arg.slice('--tag='.length));
  }
  const tags = wanted
    .flatMap((one) => one.split(','))
    .map((one) => one.trim())
    .filter((one) => one !== '');
  return { onlyRaw, only, tags, timing: args.includes('--timing'), shardAt: valueOf(args, '--shard'), shardsAt: valueOf(args, '--shards') };
}

function selectedOf(checks, only, tags) {
  return checks.filter((check) => {
    if (only !== undefined && !only.test(check.title)) return false;
    if (tags.length === 0) return true;
    const own = Array.isArray(check.tags) ? check.tags : [];
    return tags.some((tag) => own.includes(tag));
  });
}

function itemOf(line) {
  try {
    return { ok: true, item: JSON.parse(line.slice(ITEM.length + 1)) };
  } catch (error) {
    return { ok: false, error };
  }
}

async function executeChecks(checks, ctx, mode) {
  const results = [];
  const report = (name, passed, detail = '') => {
    results.push({ name, passed, detail });
    if (mode.emitItem) {
      process.stdout.write(ITEM + ' ' + JSON.stringify({ type: 'result', name, passed, detail }) + '\n');
      return;
    }
    console.log((passed ? '✅' : '❌') + ' ' + name + (detail ? ' — ' + detail : ''));
  };
  const emit = (item) => {
    if (mode.emitItem) process.stdout.write(ITEM + ' ' + JSON.stringify(item) + '\n');
  };
  const plan = planChecks(checks);
  for (const { check, missing } of plan.blocked) {
    report(check.title, false, '缺前置：' + missing.join('、'));
    emit({ type: 'done' });
  }
  const ran = [];
  try {
    for (const check of plan.ordered) {
      ran.push(check);
      const started = performance.now();
      try {
        const out = check.run(ctx, report);
        if (out !== undefined && typeof out.then === 'function') await out;
      } catch (error) {
        report(
          check.title ?? '未命名判据',
          false,
          '这条判据自己抛了（别的判据继续跑）：' + (error instanceof Error ? error.message : String(error)),
        );
      }
      if (mode.timing) {
        const ms = Math.round(performance.now() - started);
        const name = check.title ?? '';
        if (mode.emitItem) emit({ type: 'timing', name, ms });
        else console.log('  · ' + ms + 'ms  ' + name);
      }
      emit({ type: 'done' });
    }
  } finally {
    for (const check of ran.reverse()) {
      if (typeof check.teardown !== 'function') continue;
      try {
        const out = check.teardown(ctx);
        if (out !== undefined && typeof out.then === 'function') await out;
      } catch (error) {
        report(
          `${check.title} · 拆桩`,
          false,
          '拆桩时自己抛了：' + (error instanceof Error ? error.message : String(error)),
        );
      }
    }
  }
  return results;
}

function autoShards() {
  return Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)));
}

function splitShard(value) {
  const found = /^(\d+)\/(\d+)$/.exec(value);
  if (found === null) {
    console.error('✖ --shard 要写成 <第几片>/<共几片>，例如 --shard 0/4');
    process.exit(2);
  }
  return { index: Number(found[1]), total: Number(found[2]) };
}

function shardChecks(checks, total, index) {
  return checks.filter((_, at) => at % total === index);
}

function runShard(options) {
  const { selfPath, index, total, filterArgs, timing, expected } = options;
  return new Promise((resolve) => {
    const results = [];
    let done = 0;
    const child = execa(
      process.execPath,
      [selfPath, '--shard', index + '/' + total, ...filterArgs, ...(timing ? ['--timing'] : [])],
      { cwd: process.cwd(), env: process.env, stdin: 'ignore', reject: false, buffer: false },
    );
    const rl = createInterface({ input: child.stdout });
    rl.on('line', (line) => {
      if (!line.startsWith(ITEM + ' ')) {
        process.stdout.write(line + '\n');
        return;
      }
      const parsed = itemOf(line);
      if (!parsed.ok) {
        console.error('✖ 分片 ' + (index + 1) + '/' + total + ' 的输出无法解析：' + String(parsed.error));
        return;
      }
      const item = parsed.item;
      if (item.type === 'timing') {
        if (timing) console.log('  · ' + item.ms + 'ms  ' + item.name);
        return;
      }
      if (item.type === 'done') {
        done += 1;
        return;
      }
      results.push({ name: item.name, passed: item.passed, detail: item.detail });
      console.log((item.passed ? '✅' : '❌') + ' ' + item.name + (item.detail ? ' — ' + item.detail : ''));
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    void child.then((result) => {
      if (stderr !== '') process.stderr.write(stderr);
      if (done < expected) {
        results.push({
          name: '分片 ' + (index + 1) + '/' + total + ' 中断',
          passed: false,
          detail: '退出码 ' + String(result.exitCode ?? result.signal) + '；这一片还剩 ' + (expected - done) + ' 条没跑',
        });
      }
      resolve(results);
    });
  });
}

async function shardedMain(options) {
  const { selfPath, total, selected, ctxOf, timing, filterArgs } = options;
  sweepProbes();
  const shardable = selected.filter((check) => check.shardExcluded !== true);
  const excluded = selected.filter((check) => check.shardExcluded === true);
  const results = (
    await Promise.all(
      Array.from({ length: total }, (_, index) =>
        runShard({
          selfPath,
          index,
          total,
          filterArgs,
          timing,
          expected: shardChecks(shardable, total, index).length,
        }),
      ),
    )
  ).flat();
  results.push(...(await executeChecks(excluded, ctxOf(), { emitItem: false, timing })));
  reportAndExit(results);
}

export async function runSelfcheck(options) {
  const { modules, ctx, args = process.argv.slice(2), self } = options;
  const selfPath = fileURLToPath(self);
  const ctxOf = typeof ctx === 'function' ? ctx : () => ctx;
  const parsed = parseArgs(args);
  const flat = modules.flatMap((module) => module.checks ?? []);
  const selected = selectedOf(flat, parsed.only, parsed.tags);
  if (selected.length === 0) {
    console.error(
      `✖ 没有判据匹配筛选条件（--only ${parsed.only === undefined ? '无' : String(parsed.only)} / --tag ${parsed.tags.join(',') || '无'}）`,
    );
    process.exit(2);
  }
  const filterArgs = [];
  if (parsed.onlyRaw !== undefined) filterArgs.push('--only', parsed.onlyRaw);
  if (parsed.tags.length > 0) filterArgs.push('--tag', parsed.tags.join(','));

  if (parsed.shardAt !== undefined) {
    const { index, total } = splitShard(parsed.shardAt);
    if (total < 1 || index >= total) {
      console.error('✖ --shard ' + parsed.shardAt + ' 越界：共 ' + total + ' 片时序号是 0..' + (total - 1));
      process.exit(2);
    }
    const shardable = selected.filter((check) => check.shardExcluded !== true);
    const results = await executeChecks(shardChecks(shardable, total, index), ctxOf(), {
      emitItem: true,
      timing: parsed.timing,
    });
    process.exitCode = results.every((one) => one.passed) ? 0 : 1;
    return;
  }

  if (parsed.shardsAt !== undefined) {
    const total = parsed.shardsAt === '' ? autoShards() : Number(parsed.shardsAt);
    if (!Number.isInteger(total) || total < 1 || total > 16) {
      console.error('✖ --shards 要是 1..16 的整数（收到 ' + String(parsed.shardsAt) + '）');
      process.exit(2);
    }
    if (total > 1) {
      await shardedMain({
        selfPath,
        total,
        selected,
        ctxOf,
        timing: parsed.timing,
        filterArgs,
      });
      return;
    }
  }

  sweepProbes();
  reportAndExit(await executeChecks(selected, ctxOf(), { emitItem: false, timing: parsed.timing }));
}
