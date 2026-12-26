import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import {
  OPENCLI_PIN,
  OPENCLI_PIN_ENV,
  OPENCLI_SUPPORTED_RANGE,
  checkVersionRange,
  cmdNameOf,
  runtimeLayoutOf,
  runtimePinOf,
} from '@dsh-workbench/shared/host';
import { OPENCLI_NPM_PACKAGE, OPENCLI_RUNTIME_ID, isolatedRoot } from '../foundation/paths.js';
import { channelAdapterSiteDir } from '../data/channel-plugin.js';
import { jsonAt, textOf } from './json-file.js';

export type OpencliSource = 'env' | 'isolated' | 'path';

export interface HostContextLike {
  get<T = unknown>(name: string): T | undefined;
}

export interface OpencliResolution {
  readonly command: string;
  readonly source: OpencliSource;
  readonly isolated: string | null;
}

export const OPENCLI_PATH_FALLBACK = 'opencli';

const CHANNEL_SOURCE = new URL('../../channel/opencli-plugin.json', import.meta.url);

const NO_CONTEXT: HostContextLike = { get: () => undefined };

function binName(platform?: NodeJS.Platform): string {
  return cmdNameOf('opencli', platform);
}

export function isolatedOpencliPathOf(_ctx: HostContextLike = NO_CONTEXT): string | null {
  return join(runtimeLayoutOf(OPENCLI_RUNTIME_ID).root, 'bin', binName());
}

export function opencliCommandOf(ctx: HostContextLike = NO_CONTEXT): OpencliResolution {
  const isolated = isolatedOpencliPathOf(ctx);
  const fromEnv = process.env.DSH_WORKBENCH_OPENCLI;
  if (fromEnv !== undefined && fromEnv !== '') return { command: fromEnv, source: 'env', isolated };
  if (isolated !== null && existsSync(isolated)) return { command: isolated, source: 'isolated', isolated };
  return { command: OPENCLI_PATH_FALLBACK, source: 'path', isolated };
}

export function toolchainDir(): string {
  return join(isolatedRoot(), 'toolchain');
}

export function opencliPackageDir(projectDir: string): string {
  return join(projectDir, 'node_modules', ...OPENCLI_NPM_PACKAGE.split('/'));
}

function packageVersionOf(file: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (typeof parsed !== 'object' || parsed === null) return undefined;
    const version = (parsed as Record<string, unknown>)['version'];
    return typeof version === 'string' && version.trim() !== '' ? version.trim() : undefined;
  } catch {
    return undefined;
  }
}

function versionFromCommand(command: string): string | undefined {
  if (!isAbsolute(command)) return undefined;
  let file: string;
  try {
    file = realpathSync(command);
  } catch {
    return undefined;
  }
  let dir = dirname(file);
  for (let depth = 0; depth < 8; depth += 1) {
    const manifest = jsonAt(join(dir, 'package.json'));
    if (manifest?.['name'] === OPENCLI_NPM_PACKAGE) return textOf(manifest['version']);
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

function pathVersionOf(): string | undefined {
  const pathValue = process.env['PATH'] ?? process.env['Path'] ?? '';
  const name = binName();
  for (const dir of pathValue.split(delimiter)) {
    if (dir === '') continue;
    const candidate = join(dir, name);
    if (!existsSync(candidate)) continue;
    const version = versionFromCommand(candidate);
    if (version !== undefined) return version;
  }
  return undefined;
}

export function opencliPin(): string {
  return runtimePinOf(OPENCLI_PIN, OPENCLI_PIN_ENV);
}

export interface ToolchainInstallState {
  readonly dir: string;
  readonly version?: string;
  readonly entry: boolean;
  readonly pin: string;
  readonly range: string;
  readonly ready: boolean;
  readonly atPin: boolean;
  readonly detail: string;
}

export function toolchainInstallStateOf(projectDir: string): ToolchainInstallState {
  const pin = opencliPin();
  const range = OPENCLI_SUPPORTED_RANGE;
  const dir = opencliPackageDir(projectDir);
  if (!existsSync(join(dir, 'package.json'))) {
    return { dir: projectDir, entry: false, pin, range, ready: false, atPin: false, detail: '隔离副本不在' };
  }
  const version = packageVersionOf(join(dir, 'package.json'));
  const entry = existsSync(join(dir, 'dist', 'src', 'main.js'));
  const carried = version === undefined ? {} : { version };
  if (!entry) {
    return { dir: projectDir, ...carried, entry: false, pin, range, ready: false, atPin: false, detail: '隔离副本缺 dist/src/main.js' };
  }
  if (version === undefined || checkVersionRange(range, version) === 'unsatisfied') {
    return {
      dir: projectDir,
      ...carried,
      entry: true,
      pin,
      range,
      ready: false,
      atPin: false,
      detail: `隔离副本是 ${version ?? '读不到的版本'}，这段认 ${range}`,
    };
  }
  const atPin = version === pin;
  return { dir: projectDir, version, entry: true, pin, range, ready: true, atPin, detail: version };
}

export function opencliReadinessAt(projectDir: string): { readonly ready: boolean; readonly detail: string } {
  const state = toolchainInstallStateOf(projectDir);
  return { ready: state.ready, detail: state.detail };
}

export function opencliReadiness(): { readonly ready: boolean; readonly detail: string } {
  return opencliReadinessAt(toolchainDir());
}

export function isOpencliReadyAt(projectDir: string): boolean {
  return toolchainInstallStateOf(projectDir).ready;
}

export function installedOpencliVersion(): string | undefined {
  return toolchainInstallStateOf(toolchainDir()).version;
}

export function isOpencliReady(): boolean {
  return isOpencliReadyAt(toolchainDir());
}

export function isOpencliAtPinAt(projectDir: string): boolean {
  return toolchainInstallStateOf(projectDir).atPin;
}

export function isOpencliAtPin(): boolean {
  return isOpencliAtPinAt(toolchainDir());
}

export interface OpencliVersionReport {
  readonly pin: string;
  readonly range: string;
  readonly cli?: string;
  readonly channel?: string;
  readonly peer: string;
  readonly compatible: boolean;
}

export function opencliChannelDir(): string {
  return channelAdapterSiteDir();
}

export function opencliPeerRange(): string {
  return textOf(jsonAt(fileURLToPath(CHANNEL_SOURCE))?.['opencli']) ?? '';
}

export function opencliHandshakeOkOf(report: OpencliVersionReport): boolean {
  return report.compatible && report.cli !== undefined;
}

export function opencliHandshakeNoteOf(
  report: OpencliVersionReport,
): { readonly zh: string; readonly en: string } | undefined {
  if (report.cli === undefined) {
    return {
      zh: `运行环境里还没有 ${report.pin} —— 重启一次 dsh；还不行就重装工作台`,
      en: `the runtime does not have ${report.pin} yet — restart dsh; if it persists, reinstall the workbench`,
    };
  }
  if (checkVersionRange(report.range, report.cli) === 'unsatisfied') {
    return {
      zh: `装的是 ${report.cli}，这段只认 ${report.range} —— 重启一次 dsh；还不行就重装工作台`,
      en: `installed ${report.cli} but this build accepts ${report.range} — restart dsh; if it persists, reinstall the workbench`,
    };
  }
  if (!report.compatible) {
    return {
      zh: `插件只认 ${report.peer}，这个版本用的是 ${report.pin} —— 换兼容的插件，或重装工作台`,
      en: `the plugin only accepts ${report.peer} but this build uses ${report.pin} — switch to a compatible plugin, or reinstall the workbench`,
    };
  }
  return undefined;
}

export function opencliHandshakeTextOf(report: OpencliVersionReport): string {
  if (report.cli === undefined) return `隔离运行时里还没有 ${report.pin}`;
  if (checkVersionRange(report.range, report.cli) === 'unsatisfied') return `已装 ${report.cli}，这段认 ${report.range}`;
  if (!report.compatible) return `通道插件只接受 ${report.peer}，当前版本固定 ${report.pin}`;
  return `${report.cli} · 通道插件 ${report.channel ?? '未装'}`;
}

export interface OpencliHandshakeStatus {
  readonly ok: boolean;
  readonly text: string;
  readonly note?: { readonly zh: string; readonly en: string };
}

export interface OpencliRuntimeStatus {
  readonly command: string;
  readonly source: OpencliSource;
  readonly isolated: string | null;
  readonly copy: ToolchainInstallState;
  readonly report: OpencliVersionReport;
  readonly handshake: OpencliHandshakeStatus;
}

export function opencliRuntimeOf(ctx: HostContextLike = NO_CONTEXT): OpencliRuntimeStatus {
  const resolution = opencliCommandOf(ctx);
  const copy = toolchainInstallStateOf(toolchainDir());
  const copyVersion =
    copy.version !== undefined &&
    (copy.ready || checkVersionRange(OPENCLI_SUPPORTED_RANGE, copy.version) === 'unsatisfied')
      ? copy.version
      : undefined;
  const cli =
    resolution.source === 'env'
      ? versionFromCommand(resolution.command)
      : resolution.source === 'isolated'
        ? copyVersion
        : pathVersionOf();
  const pin = opencliPin();
  const range = OPENCLI_SUPPORTED_RANGE;
  const channel = textOf(jsonAt(join(opencliChannelDir(), 'opencli-plugin.json'))?.['version']);
  const peer = opencliPeerRange();
  const report: OpencliVersionReport = {
    pin,
    range,
    ...(cli === undefined ? {} : { cli }),
    ...(channel === undefined ? {} : { channel }),
    peer,
    compatible:
      checkVersionRange(range, cli ?? pin) !== 'unsatisfied' &&
      checkVersionRange(peer, cli ?? pin) !== 'unsatisfied',
  };
  const note = opencliHandshakeNoteOf(report);
  return {
    command: resolution.command,
    source: resolution.source,
    isolated: resolution.isolated,
    copy,
    report,
    handshake: {
      ok: opencliHandshakeOkOf(report),
      text: opencliHandshakeTextOf(report),
      ...(note === undefined ? {} : { note }),
    },
  };
}