import { looseRecordOrUndefined as asRecord, text as textOf } from '@dsh-workbench/shared/host-internal/guards';
export { asRecord, textOf };
import { opencliResultOf } from '../cli/opencli-wire.js';

export function urlOf(stdout: string): string {
  const lines = stdout
    .split('\n')
    .map((one) => one.trim())
    .filter((one) => one !== '');
  const first = (lines[0] ?? '').replace(/^url:\s*/i, '').trim();
  const bare = first.replace(/^["']+|["']+$/g, '');
  if (bare.startsWith('{')) {
    const parsed = asRecord(opencliResultOf(bare));
    const url = parsed === undefined ? '' : textOf(parsed['url']);
    if (url !== '') return url;
  }
  return bare;
}
