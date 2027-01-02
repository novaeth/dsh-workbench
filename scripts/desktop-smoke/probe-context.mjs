import { systemTimers } from '../../packages/shared/src/lib/timers.ts';
import fs from 'node:fs';
import { join } from 'node:path';

export * from './probe-selectors.mjs';

export const CDP_WAIT_MS = 180_000;
export const PAGE_WAIT_MS = 120_000;
export const INSTALL_WAIT_MS = 360_000;
export const GATE_WAIT_MS = 360_000;
export const READY_WAIT_MS = 450_000;
export const MARKET_WAIT_MS = 300_000;
export const BRIDGE_WAIT_MS = 600_000;
export const BRIDGE_RETRY_MS = 15_000;
export const MODULE_WAIT_MS = 90_000;
export const UPDATE_ROW_WAIT_MS = 180_000;
export const POLL_MS = 2000;

export function tailBody(body, length = 240) {
  return body.replaceAll('\n', ' | ').slice(-length);
}

export function sleep(ms) {
  return new Promise((resolve) => {
    systemTimers.setTimeout(resolve, ms);
  });
}

export function stepStates(snapshot) {
  const steps = snapshot?.steps;
  if (!Array.isArray(steps)) return 'none';
  return steps.map((item) => `${item.id}:${item.status}${item.action === undefined ? '' : `(${item.action})`}`).join(' ');
}

export function stepStatusOf(snapshot, id) {
  const steps = snapshot?.steps;
  if (!Array.isArray(steps)) return '';
  return String(steps.find((item) => item.id === id)?.status ?? '');
}

export function createProbeContext(config) {
  const probe = {
    ...config,
    startedAt: Date.now(),
    milestones: {},
    state: { activeCdp: null, browserState: 'pending', extensionConnected: false },
  };

  const elapsed = () => `${((Date.now() - probe.startedAt) / 1000).toFixed(1)}s`;
  const outPath = (name) => join(probe.outDir, name);
  const append = (file, text) => {
    try {
      fs.appendFileSync(file, text);
    } catch (error) {
      process.stderr.write(`日志写不进去（${file}）：${String(error?.message ?? error)}\n`);
      return;
    }
  };
  const log = (message) => {
    const line = `[${elapsed()}] ${message}`;
    process.stdout.write(`${line}\n`);
    append(probe.probeLogFile, `${line}\n`);
  };
  const mark = (name) => {
    probe.milestones[name] = elapsed();
    log(`MILESTONE ${name} @ ${probe.milestones[name]}`);
  };
  const writeText = (file, text) => {
    const target = outPath(file);
    fs.writeFileSync(target, text);
    log(`WROTE ${target} (${text.length} bytes)`);
  };
  const summary = (outcome, extra = {}) => {
    log(`SMOKE_SUMMARY ${JSON.stringify({ outcome, elapsed: elapsed(), milestones: probe.milestones, ...extra })}`);
  };
  const remaining = (label, budgetMs) => {
    const left = Math.min(probe.deadlineAt - Date.now(), budgetMs);
    if (left <= 0) throw new Error(`${label}: 超过整轮预算（${elapsed()}）`);
    return left;
  };
  const readTail = (file, length) => {
    try {
      const text = fs.readFileSync(file, 'utf8');
      return text.replaceAll('\n', ' | ').slice(-length);
    } catch (error) {
      log(`读不到 ${file} 的尾部：${String(error?.message ?? error)}`);
      return '';
    }
  };

  Object.assign(probe, {
    elapsed,
    outPath,
    log,
    mark,
    writeText,
    summary,
    remaining,
    readTail,
    stepStates: (snapshot) => stepStates(snapshot),
    stepStatusOf: (snapshot, id) => stepStatusOf(snapshot, id),
  });
  return probe;
}
