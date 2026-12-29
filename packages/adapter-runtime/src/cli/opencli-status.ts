import { existsSync, realpathSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { checkVersionRange, cmdNameOf, runtimeLayoutOf, runtimePinOf } from '@dsh-workbench/shared/host-internal';
import { OPENCLI_PIN, OPENCLI_PIN_ENV, OPENCLI_SUPPORTED_RANGE } from '../foundation/opencli-identity.js';
import { OPENCLI_NPM_PACKAGE, OPENCLI_RUNTIME_ID, isolatedRoot } from '../foundation/paths.js';
import { channelAdapterSiteDir } from '../data/channel-plugin.js';
import { jsonAt, textOf } from './json-file.js';
import { opencliVersionVerdictOf } from './opencli-version.js';

export type OpencliSource = 'env' | 'isolated' | 'path';

export interface HostContextLike {
  get<T = unknown>(name: string): T | undefined;
}

export interface OpencliResolution {
  readonly command: string;
  readonly source: OpencliSource;
  readonly isolated: string | null;
}

const OPENCLI_PATH_FALLBACK = 'opencli';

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
  const manifest = jsonAt(file);
  return manifest === undefined ? undefined : textOf(manifest['version']);
}

function versionFromCommand(command: string): string | undefined {
  if (!isAbsolute(command)) return undefined;
  if (statSync(command, { throwIfNoEntry: false }) === undefined) return undefined;
  const file = realpathSync(command);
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

function supportedVersionVerdictOf(input: Parameters<typeof opencliVersionVerdictOf>[0]) {
  const verdict = opencliVersionVerdictOf(input);
  if (verdict !== 'pin' || input.version === undefined) return verdict;
  return checkVersionRange(input.range, input.version) === 'unsatisfied' ? 'out-of-range' : verdict;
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
  const verdict = supportedVersionVerdictOf({ version, pin, range });
  if (version === undefined || verdict === 'out-of-range') {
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
  const atPin = verdict === 'pin';
  return { dir: projectDir, version, entry: true, pin, range, ready: true, atPin, detail: version };
}

export interface OpencliVersionReport {
  readonly pin: string;
  readonly range: string;
  readonly cli?: string;
  readonly channel?: string;
  readonly peer: string;
  readonly compatible: boolean;
}

function opencliChannelDir(): string {
  return channelAdapterSiteDir();
}

function opencliPeerRange(): string {
  return textOf(jsonAt(fileURLToPath(CHANNEL_SOURCE))?.['opencli']) ?? '';
}

function opencliHandshakeOkOf(report: OpencliVersionReport): boolean {
  return report.compatible && report.cli !== undefined;
}

function opencliHandshakeNoteOf(
  report: OpencliVersionReport,
): { readonly zh: string; readonly en: string } | undefined {
  if (report.cli === undefined) {
    return {
      zh: `运行环境里还没有 ${report.pin} —— 重启一次 dsh；还不行就重装工作台`,
      en: `the runtime does not have ${report.pin} yet — restart dsh; if it persists, reinstall the workbench`,
    };
  }
  if (supportedVersionVerdictOf({ version: report.cli, pin: report.pin, range: report.range }) === 'out-of-range') {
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

function opencliHandshakeTextOf(report: OpencliVersionReport): string {
  if (report.cli === undefined) return `隔离运行时里还没有 ${report.pin}`;
  if (supportedVersionVerdictOf({ version: report.cli, pin: report.pin, range: report.range }) === 'out-of-range') {
    return `已装 ${report.cli}，这段认 ${report.range}`;
  }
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
  const pin = opencliPin();
  const range = OPENCLI_SUPPORTED_RANGE;
  const copy = toolchainInstallStateOf(toolchainDir());
  const copyVersion =
    copy.version !== undefined &&
    (copy.ready ||
      supportedVersionVerdictOf({ version: copy.version, pin, range }) === 'out-of-range')
      ? copy.version
      : undefined;
  const cli =
    resolution.source === 'env'
      ? versionFromCommand(resolution.command)
      : resolution.source === 'isolated'
        ? copyVersion
        : pathVersionOf();
  const channel = textOf(jsonAt(join(opencliChannelDir(), 'opencli-plugin.json'))?.['version']);
  const peer = opencliPeerRange();
  const cliVersion = cli ?? pin;
  const report: OpencliVersionReport = {
    pin,
    range,
    ...(cli === undefined ? {} : { cli }),
    ...(channel === undefined ? {} : { channel }),
    peer,
    compatible:
      supportedVersionVerdictOf({ version: cliVersion, pin, range }) !== 'out-of-range' &&
      checkVersionRange(peer, cliVersion) !== 'unsatisfied',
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
