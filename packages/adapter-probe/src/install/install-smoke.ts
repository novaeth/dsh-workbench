import { quoteShellArgFor } from '@dsh-workbench/shared/host-internal/platform';
import { runtimePinOf } from '@dsh-workbench/shared/host-internal/runtime';
import {
  OPENCLI_PIN,
  OPENCLI_PIN_ENV,
  OPENCLI_SUPPORTED_RANGE,
  opencliUsableOf,
  opencliVersionOf,
} from '@dsh-workbench/adapter-runtime';

export interface InstallSmokeRun {
  readonly ok: boolean;
  readonly detail: string;
}

export interface InstallSmokeInput {
  readonly command: string;
  readonly dir: string;
  readonly run: (commandLine: string) => Promise<InstallSmokeRun>;
  readonly pin?: string | undefined;
  readonly platform?: NodeJS.Platform | undefined;
}

export function versionCommandLine(command: string, platform?: NodeJS.Platform): string {
  return `${quoteShellArgFor(command, platform)} --version`;
}

export async function smokeInstalledCli(input: InstallSmokeInput): Promise<InstallSmokeRun> {
  const pin = input.pin ?? runtimePinOf(OPENCLI_PIN, OPENCLI_PIN_ENV);
  const line = versionCommandLine(input.command, input.platform);
  const result = await input.run(line);
  const text = result.detail.trim();
  if (!result.ok) {
    return {
      ok: false,
      detail: `装到了 ${input.dir}，但 ${line} 没跑通：${text === '' ? '（没有输出）' : text}`,
    };
  }
  const version = opencliVersionOf(text);
  if (!opencliUsableOf({ version, pin, range: OPENCLI_SUPPORTED_RANGE })) {
    return {
      ok: false,
      detail: `装到了 ${input.dir}，但 ${line} 回的是 ${version ?? text}，要 ${pin}`,
    };
  }
  return { ok: true, detail: text };
}
