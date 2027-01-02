import { quoteShellArg } from '../../platform/ops/shell-text.js';

export function cacheFlagOf(cacheDir: string | undefined): string {
  return cacheDir === undefined ? '' : ` --cache ${quoteShellArg(cacheDir)}`;
}
