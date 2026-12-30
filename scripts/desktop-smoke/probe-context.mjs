import fs from 'node:fs';
import { join } from 'node:path';

import { FIXTURE } from './fixture.mjs';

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

export let port = '9222';
export let shot = 'desktop-smoke.png';
export let expectWorkbench = false;
export let installViaUi = false;
export let verifyOnly = false;
export let selfUpdateFlow = false;
export let addPluginFlagged = false;
export let addPluginSpec = '';
export let expectDiyDefault = false;
export let disableWorkbenchFlow = false;
export let expectOfficialBoot = false;
export let allowHttpPage = false;
export let workbenchSpec = '@dsh-workbench/core';
export let marketSource = FIXTURE.market;
export let moduleName = FIXTURE.module;
export let expectedRunningVersion = '';
export let deadlineAt = Date.now() + 720_000;
export let outDir = process.cwd();
export let prefix = 'desktop-smoke';
export let probeLogFile = '';
export let dshHomeDir = '';
export let profilePath = '';
export let extraPlugin = '';
export let chromeBinary = '';
export let chromeExtension = '';
export let runnerTemp = '';
export let opencliBin = '';
export let nodeBin = '';
export let envPath = '';

export const probeState = { activeCdp: null, browserState: 'pending', extensionConnected: false };

export let startedAt = Date.now();
export let milestones = {};

export function configureProbe(config) {
  ({
    envPath,
    nodeBin,
    opencliBin,
    runnerTemp,
    chromeExtension,
    chromeBinary,
    extraPlugin,
    profilePath,
    dshHomeDir,
    probeLogFile,
    prefix,
    outDir,
    deadlineAt,
    expectedRunningVersion,
    moduleName,
    marketSource,
    workbenchSpec,
    allowHttpPage,
    expectOfficialBoot,
    disableWorkbenchFlow,
    expectDiyDefault,
    addPluginSpec,
    addPluginFlagged,
    selfUpdateFlow,
    verifyOnly,
    installViaUi,
    expectWorkbench,
    shot,
    port,
  } = config);
  startedAt = Date.now();
  milestones = {};
  probeState.activeCdp = null;
  probeState.browserState = 'pending';
  probeState.extensionConnected = false;
}

export function outPath(name) {
  return join(outDir, name);
}

export const elapsed = () => `${((Date.now() - startedAt) / 1000).toFixed(1)}s`;

const append = (file, text) => {
  try {
    fs.appendFileSync(file, text);
  } catch (error) {
    process.stderr.write(`日志写不进去（${file}）：${String(error?.message ?? error)}\n`);
    return;
  }
};

export const log = (message) => {
  const line = `[${elapsed()}] ${message}`;
  process.stdout.write(`${line}\n`);
  append(probeLogFile, `${line}\n`);
};

export function mark(name) {
  milestones[name] = elapsed();
  log(`MILESTONE ${name} @ ${milestones[name]}`);
}

export function writeText(file, text) {
  const target = outPath(file);
  fs.writeFileSync(target, text);
  log(`WROTE ${target} (${text.length} bytes)`);
}

export function summary(outcome, extra = {}) {
  log(`SMOKE_SUMMARY ${JSON.stringify({ outcome, elapsed: elapsed(), milestones, ...extra })}`);
}

export const sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export function remaining(label, budgetMs) {
  const left = Math.min(deadlineAt - Date.now(), budgetMs);
  if (left <= 0) throw new Error(`${label}: 超过整轮预算（${elapsed()}）`);
  return left;
}

export function readTail(file, length) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    return text.replaceAll('\n', ' | ').slice(-length);
  } catch (error) {
    log(`读不到 ${file} 的尾部：${String(error?.message ?? error)}`);
    return '';
  }
}

export function tailBody(body, length = 240) {
  return body.replaceAll('\n', ' | ').slice(-length);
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
