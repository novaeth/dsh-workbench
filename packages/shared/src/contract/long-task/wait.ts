import type { PresentationIntervention } from './presentation.js';

/** 一次等待怎么结束：探测为真、人按了「我已处理」、交了回执，或者到了截止。 */
export type HumanWaitResult =
  | {
      readonly resumed: 'probe' | 'user' | 'answer';
      readonly values?: Readonly<Record<string, string>> | undefined;
    }
  | { readonly expired: true };

/** 一次复查的结果：恢复了、能恢复但这次不恢复、还没好、出错、正在探测、超时、纯手动、旧节点。 */
export type HumanWaitProbeResult =
  | 'resumed'
  | 'ready'
  | 'no'
  | 'error'
  | 'checking'
  | 'timeout'
  | 'unavailable'
  | 'unknown';

/** 端口不可用的原因：没有桥、在 forEach 里、等待目标不是当前步骤或它的子路径。 */
export type HumanWaitUnavailableReason = 'no-bridge' | 'forEach' | 'unknown-step';

/** 一次等待的选项：探测、节奏与截止；时间来源由工作台注入，端口不收。 */
export interface HumanWaitOptions {
  readonly check?: ((signal: AbortSignal) => boolean | Promise<boolean>) | undefined;
  readonly everyMs?: number | ((n: number) => number) | undefined;
  readonly checkTimeoutMs?: number | undefined;
  readonly maxMs?: number | undefined;
  readonly onTimeout?: 'manual' | 'return' | 'fail' | undefined;
  readonly errorsBeforeManual?: number | undefined;
  readonly idleStopMs?: number | undefined;
  readonly answer?: ((values: Readonly<Record<string, string>>) => void) | undefined;
}

/** 等待端口：引擎按阶段下发；`bind` 只往当前步骤的子路径钻。 */
export interface HumanWaitPort {
  wait(intervention: PresentationIntervention, options: HumanWaitOptions): Promise<HumanWaitResult>;
  bind(stepId: string): HumanWaitPort;
}

/** 端口不可用：没有桥、在 forEach 里，或等待目标不在当前执行路径上。 */
export class HumanWaitUnavailableError extends Error {
  readonly reason: HumanWaitUnavailableReason;

  constructor(reason: HumanWaitUnavailableReason) {
    super(`人工等待不可用（${reason}）`);
    this.name = 'HumanWaitUnavailableError';
    this.reason = reason;
  }
}

/** 到了截止且 `onTimeout` 是 fail：`wait` 抛这个。 */
export class HumanWaitTimeoutError extends Error {
  constructor() {
    super('等待人工处理超时');
    this.name = 'HumanWaitTimeoutError';
  }
}

/** 在阶段或 flow 动作里等人：没有注入端口就抛 `no-bridge`，否则转给端口。 */
export async function waitForHuman(
  context: { readonly human?: HumanWaitPort | undefined },
  intervention: PresentationIntervention,
  options: HumanWaitOptions,
): Promise<HumanWaitResult> {
  const human = context.human;
  if (human === undefined) throw new HumanWaitUnavailableError('no-bridge');
  return human.wait(intervention, options);
}
