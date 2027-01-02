export type ShellWordKind = 'posix' | 'pwsh';

const SAFE_WORD = /^[A-Za-z0-9_@%+=:,./-]+$/;

export function quotedShellWordOf(value: unknown, kind: ShellWordKind = 'posix'): string {
  const text = String(value);
  if (kind === 'pwsh') return `'${text.replace(/'/g, "''")}'`;
  return `'${text.replace(/'/g, `'\\''`)}'`;
}

export function shellWordOf(value: unknown, kind: ShellWordKind = 'posix'): string {
  const text = String(value);
  return SAFE_WORD.test(text) ? text : quotedShellWordOf(text, kind);
}
