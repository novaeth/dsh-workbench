import { installFailureFactsOf, recoveryOf } from '../runtime/install-attempt.js';

const TRANSIENT_ATTEMPTS = 3;

const TRANSIENT_WAIT_MS = 5000;

const LOG_PREFIX = '[dsh-workbench] ';

const MISMATCH = '首次安装失败（下载缓存与现有 node_modules 不一致）';

const UNRESOLVED = '首次安装完成后仍无法读取';

const SETTLED = '安装完成';

const UNRESOLVED_AGAIN = '仍无法读取';

const FAILED_AGAIN = '重新安装仍然失败';

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export interface InstallAttempt {
  readonly ok: boolean;
  readonly detail: string;
}

export interface InstallRetryDeps {
  readonly run: (command: string) => Promise<InstallAttempt>;
  readonly resolves: () => boolean;
  readonly drop: () => void;
  readonly log?: ((message: string) => void) | undefined;
  readonly mismatch?: ((attempt: InstallAttempt) => boolean) | undefined;
  readonly describe?: (() => string) | undefined;
  readonly waitMs?: number | undefined;
}

export interface InstallRetryResult {
  readonly ok: boolean;
  readonly detail: string;
  readonly reinstalled: boolean;
}

export interface InstallRetryWording {
  readonly what: string;
  readonly dropLabel: string;
}

function rawOf(detail: string): string {
  const text = detail.trim();
  return text === '' ? '（没有输出）' : text;
}

function outcomeOf(attempt: InstallAttempt, resolved: boolean): string {
  if (!attempt.ok) return FAILED_AGAIN;
  return resolved ? SETTLED : UNRESOLVED_AGAIN;
}

export async function installWithRetry(
  deps: InstallRetryDeps,
  command: string,
  wording: InstallRetryWording,
): Promise<InstallRetryResult> {
  const mismatchOf =
    deps.mismatch ??
    ((attempt: InstallAttempt) =>
      !attempt.ok &&
      recoveryOf(installFailureFactsOf(attempt.detail), 'transient-retry') === 'clear-store');
  const retryOf = (attempt: InstallAttempt): boolean =>
    !attempt.ok && recoveryOf(installFailureFactsOf(attempt.detail), 'transient-retry') === 'retry';
  let first = await deps.run(command);
  for (let tries = 1; tries < TRANSIENT_ATTEMPTS && retryOf(first); tries += 1) {
    deps.log?.(
      `${LOG_PREFIX}${wording.what} 临时抓不到（第 ${String(tries)} 次）：源上可能还没铺开，${String((TRANSIENT_WAIT_MS * tries) / 1000)} 秒后重试`,
    );
    await wait((deps.waitMs ?? TRANSIENT_WAIT_MS) * tries);
    first = await deps.run(command);
  }
  const storeMismatch = mismatchOf(first);
  const unresolved = first.ok && !deps.resolves();
  if (!storeMismatch && !unresolved) return { ok: first.ok, detail: first.detail, reinstalled: false };

  const seen = deps.describe?.() ?? '';
  const why = storeMismatch ? MISMATCH : seen === '' ? UNRESOLVED : `${UNRESOLVED}（现场：${seen}）`;
  deps.log?.(`${LOG_PREFIX}${wording.what} 安装重来一遍：${why}`);
  deps.drop();

  const second = await deps.run(command);
  const settled = second.ok && deps.resolves();
  const outcome = outcomeOf(second, settled);
  return {
    ok: settled,
    detail: `${wording.what} 装了两遍：${why}，清掉 ${wording.dropLabel} 重装后${outcome}。原始输出：第一遍 ${rawOf(first.detail)}；第二遍 ${rawOf(second.detail)}`,
    reinstalled: true,
  };
}
