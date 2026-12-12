import which from 'which';

export function pnpmOnPath(): boolean {
  return which.sync('pnpm', { nothrow: true }) !== null;
}
