import { nowIso } from '@dsh-workbench/shared/host-internal/runtime';
import type { SelfUpdateSteps } from './self-update-steps.js';

export interface SignalRecoveryMarker {
  readonly kind: 'committed';
  readonly version: string;
  readonly at: string;
}

export interface SignalRecoveryDeps {
  readonly recoverJournal: (plan: SelfUpdateSteps) => ReturnType<typeof import('@dsh-workbench/shared/host-internal/supply').recoverUpdateJournal>;
  readonly writeMarker: (plan: SelfUpdateSteps, marker: SignalRecoveryMarker) => void;
  readonly report: (line: string) => void;
  readonly now?: () => string;
}

export function signalRecoveryOf(plan: SelfUpdateSteps, signal: string, deps: SignalRecoveryDeps): void {
  const recovered = deps.recoverJournal(plan);
  if (recovered.kind === 'none') {
    deps.report(`收到 ${signal}，没有换版日志要处理`);
    return;
  }
  if (recovered.kind === 'cleared') {
    deps.report(
      recovered.dirty === true
        ? `收到 ${signal}，换版已经提交（日志下次再清）`
        : `收到 ${signal}，换版已经提交，日志清掉了`,
    );
    try {
      deps.writeMarker(plan, {
        kind: 'committed',
        version: recovered.to,
        at: deps.now === undefined ? nowIso() : deps.now(),
      });
    } catch (error) {
      deps.report(`状态文件没写成：${String(error)}`);
    }
    return;
  }
  if (recovered.kind === 'restored') {
    deps.report(`收到 ${signal}，已经回到 ${recovered.from}`);
    return;
  }
  deps.report(`收到 ${signal}，现场没能自动恢复：${recovered.detail}`);
  deps.report(`救法：${plan.rescue}`);
}
