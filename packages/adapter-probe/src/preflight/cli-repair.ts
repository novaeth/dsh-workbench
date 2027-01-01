import type { PreflightGuidance, PreflightStepStatus } from '@dsh-workbench/shared/host-internal/supply';
import type { OpencliVersionVerdict } from '../self-update/version/version-probe.js';
import { classifyFailure, type PreflightFailure } from './preflight-failure.js';

export type CliRepairGuidance = Exclude<PreflightGuidance, 'retry'>;

export type CliRepairPhase = 'checking' | 'installing';

export interface CliRepairStepPatch {
  readonly status: Exclude<PreflightStepStatus, 'pending'>;
  readonly detail?: string | undefined;
  readonly task?: 'check' | 'install' | 'update' | undefined;
  readonly command?: string | undefined;
}

export interface CliRepairEmit {
  phase(phase: CliRepairPhase): void;
  step(patch: CliRepairStepPatch): void;
  log(line: string): void;
}

export interface CliRepairInput {
  readonly probe: () => Promise<OpencliVersionVerdict>;
  readonly install: () => Promise<{ ok: boolean; detail: string }>;
  readonly npmMissing: boolean;
  readonly installCommand: string;
  readonly emit: CliRepairEmit;
}

export interface CliRepairFailure {
  readonly error: string;
  readonly failure: PreflightFailure;
  readonly guidance: CliRepairGuidance;
}

export interface CliRepairResult {
  readonly version: OpencliVersionVerdict;
  readonly keptOld: boolean;
  readonly failure?: CliRepairFailure | undefined;
}

export async function cliRepairOf(input: CliRepairInput): Promise<CliRepairResult> {
  const { probe, install, npmMissing, installCommand, emit } = input;
  let version = await probe();
  if (version.stalled) {
    emit.step({ status: 'failed', detail: version.detail });
    return { version, keptOld: false, failure: { error: version.detail, failure: 'host', guidance: 'host' } };
  }
  const behind = version.behind === true;
  const replacing = version.installedVersion !== undefined || behind;
  if (!version.ok && !version.missing && !behind) {
    emit.step({ status: 'failed', detail: version.detail });
    return {
      version,
      keptOld: false,
      failure: { error: version.detail, failure: classifyFailure(version.detail), guidance: 'shell' },
    };
  }
  let keptOld = false;
  const keepOld = (detail: string, command?: string): void => {
    keptOld = true;
    emit.phase('checking');
    emit.log(`> 先按现有的版本用：${detail}`);
    emit.step({
      status: 'warn',
      detail: `升级没成：${detail}`,
      ...(command === undefined ? {} : { command }),
    });
  };
  if (!version.ok) {
    emit.log(`> 体检为何要装：${version.detail}`);
    if (npmMissing && installCommand.trim().startsWith('npm ')) {
      const detail = '没有 npm：装不了 opencli（只影响 opencli 安装）';
      if (!behind) {
        emit.step({ status: 'failed', detail });
        return { version, keptOld, failure: { error: detail, failure: 'missing', guidance: 'install' } };
      }
      keepOld(detail);
    } else {
      emit.phase('installing');
      emit.step({ status: 'running', task: replacing ? 'update' : 'install', command: installCommand });
      const installed = await install();
      if (!installed.ok) {
        if (!behind) {
          emit.step({
            status: 'failed',
            detail: installed.detail,
            command: installCommand,
          });
          return {
            version,
            keptOld,
            failure: {
              error: installed.detail,
              failure: classifyFailure(installed.detail),
              guidance: 'install',
            },
          };
        }
        keepOld(installed.detail, installCommand);
      } else {
        emit.phase('checking');
        emit.step({ status: 'running', task: 'check' });
        version = await probe();
        if (version.stalled) {
          emit.step({ status: 'failed', detail: version.detail });
          return {
            version,
            keptOld,
            failure: { error: version.detail, failure: 'host', guidance: 'host' },
          };
        }
        if (!version.ok) {
          if (!behind) {
            emit.step({ status: 'failed', detail: version.detail, command: installCommand });
            return {
              version,
              keptOld,
              failure: {
                error: version.detail,
                failure: classifyFailure(version.detail),
                guidance: 'path',
              },
            };
          }
          keepOld(version.detail, installCommand);
        }
      }
    }
  }
  if (!keptOld) emit.step({ status: 'ok', detail: version.detail });
  return { version, keptOld };
}
