import { homedir } from 'node:os';
import { join } from 'node:path';

export interface NpmrcEntry {
  readonly key: string;
  readonly value: string;
}

export function npmrcEntries(text: string): readonly NpmrcEntry[] {
  const rows: NpmrcEntry[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#') || line.startsWith(';')) continue;
    const at = line.indexOf('=');
    if (at <= 0) continue;
    const value = line.slice(at + 1).trim();
    if (value === '') continue;
    rows.push({ key: line.slice(0, at).trim(), value });
  }
  return rows;
}

export function npmrcValueOf(
  value: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const trimmed = value.trim();
  const quote = trimmed.at(0);
  const unquoted =
    trimmed.length >= 2 && (quote === '"' || quote === "'") && trimmed.at(-1) === quote
      ? trimmed.slice(1, -1).trim()
      : trimmed;
  return unquoted.replace(/\$\{([^}]+)\}/g, (whole: string, name: string) => env[name] ?? whole);
}

export function npmrcHasAuth(text: string): boolean {
  return npmrcEntries(text).some(
    (entry) =>
      /(?:^|:)(?:_authToken|_auth|username|_password)$/i.test(entry.key) || entry.key.toLowerCase() === 'always-auth',
  );
}

export function npmrcRegistryOf(
  text: string,
  packageName: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const scope =
    packageName.startsWith('@') && packageName.includes('/')
      ? packageName.slice(0, packageName.indexOf('/'))
      : '';
  let general = '';
  for (const entry of npmrcEntries(text)) {
    const value = npmrcValueOf(entry.value, env);
    if (value === '') continue;
    if (scope !== '' && entry.key === `${scope}:registry`) return value;
    if (entry.key === 'registry') general = value;
  }
  return general;
}

export function npmrcUserConfigPath(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const upper = env['NPM_CONFIG_USERCONFIG']?.trim() ?? '';
  const lower = env['npm_config_userconfig']?.trim() ?? '';
  if (upper !== '') return upper;
  if (lower !== '') return lower;
  return join(homedir(), '.npmrc');
}
