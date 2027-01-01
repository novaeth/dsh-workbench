import type { DataError, DataRequest, DataResult, LibRunner } from '@dsh-workbench/shared';
import { rawText } from '@dsh-workbench/shared/host-internal/guards';

export type OpencliRead = (
  request: DataRequest,
) => Promise<DataResult<unknown>>;

export interface OpencliRunnerOptions {
  readonly timeoutMs?: number;
}

const AUTH_REQUIRED_EXIT_CODE = 77;

function failedOf(args: readonly string[], error: DataError | undefined): Error {
  const head = `Command failed: opencli ${args.join(' ')}`;
  const auth = error?.pageCode === 'auth-required';
  const helpUrl = rawText(error?.helpUrl);
  const detail = rawText(error?.detail);
  const hint = rawText(error?.hint);
  const failed = new Error(
    [
      head,
      ...(auth
        ? ['code: AUTH_REQUIRED', `message: ${rawText(error?.message)}`]
        : [rawText(error?.message) || 'opencli 这条命令未成功']),
      ...(detail === '' ? [] : [detail]),
      ...(hint === '' ? [] : [hint]),
      ...(auth && helpUrl !== ''
        ? [`help: Please open Chrome or Chromium and log in to ${helpUrl}`]
        : []),
    ].join('\n'),
  );
  if (auth) (failed as Error & { code?: number }).code = AUTH_REQUIRED_EXIT_CODE;
  return failed;
}

export function opencliRunnerOf(
  read: OpencliRead,
  options: OpencliRunnerOptions = {},
): LibRunner {
  return async (args) => {
    const result = await read({
      kind: 'command',
      adapter: 'opencli',
      argv: [...args],
      ...(options.timeoutMs === undefined
        ? {}
        : { timeoutMs: options.timeoutMs }),
    });
    if (result.ok) return { stdout: JSON.stringify(result.data) };
    throw failedOf(args, result.error);
  };
}
