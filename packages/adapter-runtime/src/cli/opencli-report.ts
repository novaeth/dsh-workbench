import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import {
  OPENCLI_PIN,
  OPENCLI_PIN_ENV,
  OPENCLI_SUPPORTED_RANGE,
  checkVersionRange,
  runtimePinOf,
} from '@dsh-workbench/shared/host';
import { toolchainOpencliDir } from '../foundation/paths.js';
import { channelAdapterSiteDir } from '../data/channel-plugin.js';
import { jsonAt as jsonOf, textOf } from './json-file.js';

export interface OpencliVersionReport {
  readonly pin: string;
  readonly range: string;
  readonly cli?: string;
  readonly channel?: string;
  readonly peer: string;
  readonly compatible: boolean;
}

const CHANNEL_SOURCE = new URL('../../channel/opencli-plugin.json', import.meta.url);

export function opencliChannelDir(): string {
  return channelAdapterSiteDir();
}

export function opencliPeerRange(): string {
  return textOf(jsonOf(fileURLToPath(CHANNEL_SOURCE))?.['opencli']) ?? '';
}

export function opencliVersionReport(): OpencliVersionReport {
  const pin = runtimePinOf(OPENCLI_PIN, OPENCLI_PIN_ENV);
  const cli = textOf(jsonOf(join(toolchainOpencliDir(), 'package.json'))?.['version']);
  const channel = textOf(jsonOf(join(opencliChannelDir(), 'opencli-plugin.json'))?.['version']);
  const peer = opencliPeerRange();
  return {
    pin,
    range: OPENCLI_SUPPORTED_RANGE,
    ...(cli === undefined ? {} : { cli }),
    ...(channel === undefined ? {} : { channel }),
    peer,
    compatible:
      checkVersionRange(OPENCLI_SUPPORTED_RANGE, cli ?? pin) !== 'unsatisfied' &&
      checkVersionRange(peer, cli ?? pin) !== 'unsatisfied',
  };
}

export function opencliHandshakeOk(report: OpencliVersionReport): boolean {
  return report.compatible && report.cli !== undefined;
}

export function opencliHandshakeNote(report: OpencliVersionReport):
  | { readonly zh: string; readonly en: string }
  | undefined {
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

export function opencliHandshakeText(report: OpencliVersionReport): string {
  if (report.cli === undefined) return `隔离运行时里还没有 ${report.pin}`;
  if (checkVersionRange(report.range, report.cli) === 'unsatisfied') return `已装 ${report.cli}，这段认 ${report.range}`;
  if (!report.compatible) return `通道插件只接受 ${report.peer}，当前版本固定 ${report.pin}`;
  return `${report.cli} · 通道插件 ${report.channel ?? '未装'}`;
}
