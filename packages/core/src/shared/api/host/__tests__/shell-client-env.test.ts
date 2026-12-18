import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { CORE_CLIENT_ENV, shellClientEnvOf } from '../workbench/shell-client-env';

const roots: string[] = [];

function rootOf(): string {
  const root = mkdtempSync(join(tmpdir(), 'wb-client-env-'));
  roots.push(root);
  writeFileSync(join(root, 'package.json'), '{"name":"@dsh-workbench/core","version":"1.0.0"}');
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('自动检查用的工作台 client.js', () => {
  it('产物在场时指向它：dist/host/index.js 上两级就是包根', () => {
    const root = rootOf();
    writeFileSync(join(root, 'client.js'), 'built\n');
    const moduleUrl = pathToFileURL(join(root, 'dist', 'host', 'index.js')).href;
    expect(shellClientEnvOf(moduleUrl)).toEqual({ [CORE_CLIENT_ENV]: join(root, 'client.js') });
  });

  it('产物不在场时不给这个环境变量，不编造路径', () => {
    const root = rootOf();
    const moduleUrl = pathToFileURL(join(root, 'dist', 'host', 'index.js')).href;
    expect(shellClientEnvOf(moduleUrl)).toEqual({});
  });
});
