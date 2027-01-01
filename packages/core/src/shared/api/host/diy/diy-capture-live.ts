import { existsSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import type { BrowserBridgePort, BrowserBridgeResult } from '@dsh-workbench/shared/host-internal/adapters';
import type { BrowserCaptureRow } from '@dsh-workbench/shared/host-internal/data';
import { asRecord } from '@dsh-workbench/shared/host-internal/guards';
import { systemTimers, appendTextFile, writeTextFile } from '@dsh-workbench/shared/host-internal/runtime';
import { productWrite } from '@dsh-workbench/shared/host-internal/seam';
import { createLifetime } from '@dsh-workbench/shared/host';

export const LIVE_POLL_MS = 3000;
export const LIVE_ARM_MS = 2000;
export const LIVE_SNAP_TIMEOUT_MS = 15000;
export const LIVE_TAIL_LINES = 20000;
export const LIVE_KEY_LINES = 20;

export const STATIC_URL_PATTERN = `^(data:)|(\\.(js|css|png|jpe?g|gif|svg|woff2?|ico|map|webp|mp4)(\\?|$))`;

const STATIC_URL = new RegExp(STATIC_URL_PATTERN, 'i');

export type CaptureRowReader = (text: string) => readonly BrowserCaptureRow[];

interface LiveCapture {
  readonly file: string;
  readonly bridge: BrowserBridgePort;
  readonly session: string;
  readonly rows: CaptureRowReader | undefined;
  timer: unknown | undefined;
  stopped: boolean;
}

export interface LiveCaptureInput {
  readonly bridge: BrowserBridgePort;
  readonly session: string;
  readonly file: string;
  readonly rows?: CaptureRowReader | undefined;
}

export interface LiveCaptures {
  start(input: LiveCaptureInput): Promise<boolean>;
  stop(file: string): boolean;
  has(file: string): boolean;
  stopAll(): number;
}

export function stopLiveCapture(live: LiveCaptures, file: string): boolean {
  return live.stop(file);
}

export function liveCaptureOf(live: LiveCaptures, file: string): boolean {
  return live.has(file);
}

export function createLiveCaptures(): LiveCaptures {
  const live = new Map<string, LiveCapture>();
  const lifetime = createLifetime();
  lifetime.onDispose(() => {
    for (const file of [...live.keys()]) stop(file);
  });

  function scheduleTick(entry: LiveCapture): void {
    entry.timer = systemTimers.setTimeout(() => {
      void runTick(entry);
    }, LIVE_POLL_MS);
    systemTimers.unref?.(entry.timer);
  }

  async function runTick(entry: LiveCapture): Promise<void> {
    if (entry.stopped) return;
    try {
      await captureTickOnce(
        entry.bridge,
        entry.session,
        entry.file,
        LIVE_SNAP_TIMEOUT_MS,
        entry.rows,
      );
    } catch {
      entry.timer = undefined;
    }
    if (entry.stopped) return;
    scheduleTick(entry);
  }

  function stop(file: string): boolean {
    const entry = live.get(file);
    for (const suffix of ['.pid', '.reaper', '.round']) rmSync(`${file}${suffix}`, { force: true });
    if (entry !== undefined) {
      entry.stopped = true;
      if (entry.timer !== undefined) systemTimers.clearTimeout(entry.timer);
      live.delete(file);
    }
    return entry !== undefined || existsSync(`${file}.last`) || existsSync(`${file}.first`);
  }

  return {
    async start(input: LiveCaptureInput): Promise<boolean> {
      if (lifetime.disposed) throw new Error('工作台录制状态已卸载，不能再开始捕获');
      const { bridge, session, file } = input;
      stop(file);
      writeTextFile(file, '');
      for (const suffix of ['.first', '.last', '.round', '.pid', '.reaper']) rmSync(`${file}${suffix}`, { force: true });
      try {
        const arm = await networkStepOf(bridge, session, 'network-watch', LIVE_ARM_MS);
        if (!arm.timedOut && arm.exitCode !== 0) return false;
        if (lifetime.disposed) return false;
        const text = input.rows === undefined ? arm.stdout.trim() : normalizedOf(input.rows, arm.stdout).trim();
        if (text !== '') appendTextFile(file, `${text}\n`);
      } catch {
        return false;
      }
      const entry: LiveCapture = { file, bridge, session, rows: input.rows, timer: undefined, stopped: false };
      live.set(file, entry);
      scheduleTick(entry);
      return true;
    },
    stop,
    has: (file) => live.has(file),
    stopAll(): number {
      const count = live.size;
      lifetime.dispose();
      return count;
    },
  };
}

function networkStepOf(
  bridge: BrowserBridgePort,
  session: string,
  kind: 'network-watch' | 'network-read',
  timeoutMs: number,
): Promise<BrowserBridgeResult> {
  return bridge.run({ op: { kind }, session, window: 'background', timeoutMs, intent: productWrite() });
}

function parsedRecord(text: string): Record<string, unknown> | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  return asRecord(parsed);
}

function withoutStatic(record: Record<string, unknown>): string {
  const entries = Array.isArray(record['entries']) ? (record['entries'] as unknown[]) : [];
  const inside = entries.filter((one) => !STATIC_URL.test(String(asRecord(one)?.['url'] ?? '')));
  return inside.length === 0 ? '' : JSON.stringify({ ...record, entries: inside });
}

export function filterStaticLines(raw: string): string {
  const document = parsedRecord(raw.trim());
  if (document !== undefined && Array.isArray(document['entries'])) return withoutStatic(document);
  const kept: string[] = [];
  for (const line of raw.split('\n')) {
    const text = line.trim();
    if (text === '') continue;
    const record = parsedRecord(text);
    if (record === undefined || !Array.isArray(record['entries'])) {
      kept.push(text);
      continue;
    }
    const compact = withoutStatic(record);
    if (compact !== '') kept.push(compact);
  }
  return kept.join('\n');
}

export async function captureTickOnce(
  bridge: BrowserBridgePort,
  session: string,
  file: string,
  timeoutMs = LIVE_SNAP_TIMEOUT_MS,
  rows?: CaptureRowReader,
): Promise<string> {
  const step = await networkStepOf(bridge, session, 'network-read', timeoutMs);
  const round = step.exitCode === 0 ? 'ok' : 'fail';
  writeTextFile(`${file}.first`, round);
  const text = rows === undefined ? filterStaticLines(step.stdout) : normalizedOf(rows, step.stdout);
  if (text !== '') appendTextFile(file, `${text}\n`);
  return round;
}

function normalizedOf(rows: CaptureRowReader, raw: string): string {
  try {
    return rows(raw)
      .map((one) => JSON.stringify(one))
      .join('\n');
  } catch {
    return filterStaticLines(raw);
  }
}

function readText(file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

export function appendCaptureLine(file: string, line: string): boolean {
  if (line === '') return false;
  try {
    appendTextFile(file, `${line}\n`);
    return true;
  } catch {
    return false;
  }
}

export function readCaptureLines(file: string): number {
  return (readText(file).match(/\n/g) ?? []).length;
}

export function readCaptureRound(file: string): string {
  const text = readText(`${file}.first`).trim();
  return text === 'ok' || text === 'fail' ? text : '';
}

export function readCaptureText(file: string): { readonly text: string; readonly truncated: boolean } {
  const text = readText(file);
  if (text === '') return { text: '', truncated: false };
  const lines = text.split('\n');
  if (text.endsWith('\n')) lines.pop();
  const kept = lines.slice(-LIVE_TAIL_LINES);
  return { text: kept.length === 0 ? '' : `${kept.join('\n')}\n`, truncated: lines.length > LIVE_TAIL_LINES };
}

export function readCaptureLinesWithKey(file: string, key: string): string {
  const text = readText(file);
  if (text === '') return '';
  const compact = `"key":"${key}"`;
  const spaced = `"key": "${key}"`;
  const out: string[] = [];
  for (const line of text.split('\n')) {
    if (out.length >= LIVE_KEY_LINES) break;
    if (line.includes(compact) || line.includes(spaced)) out.push(line);
  }
  return out.length === 0 ? '' : `${out.join('\n')}\n`;
}

export function keepCaptureFile(file: string): boolean {
  const last = `${file}.last`;
  try {
    renameSync(file, last);
    return statSync(last).size > 0;
  } catch {
    return false;
  }
}
