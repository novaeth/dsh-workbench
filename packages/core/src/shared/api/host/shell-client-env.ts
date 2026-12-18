import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const CORE_CLIENT_ENV = 'DSH_WB_CORE_CLIENT';

export function shellClientEnvOf(moduleUrl: string): Readonly<Record<string, string>> {
  const file = fileURLToPath(new URL('../../client.js', moduleUrl));
  return existsSync(file) ? { [CORE_CLIENT_ENV]: file } : {};
}
