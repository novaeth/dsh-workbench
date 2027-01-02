import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CORE_CLIENT_ENV } from '@dsh-workbench/shared/contract/conventions';

export { CORE_CLIENT_ENV };

export function shellClientEnvOf(moduleUrl: string): Readonly<Record<string, string>> {
  const file = fileURLToPath(new URL('../../client.js', moduleUrl));
  return existsSync(file) ? { [CORE_CLIENT_ENV]: file } : {};
}
