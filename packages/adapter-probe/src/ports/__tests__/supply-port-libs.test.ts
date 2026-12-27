import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSupplyPort } from '../supply-port.js';

const roots: string[] = [];

function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-port-libs-'));
  roots.push(dir);
  return dir;
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('beforeLibInstall', () => {
  it('★ 干净机器上 libs 还不存在 → 跑 pnpm add --dir 之前先把它建出来（真机 ENOENT）', () => {
    const root = tempRoot();
    vi.stubEnv('DSH_WORKBENCH_HOME', root);
    const port = createSupplyPort();

    expect(existsSync(join(root, 'opencli', 'libs'))).toBe(false);

    port.modules.beforeLibInstall();

    expect(existsSync(join(root, 'opencli', 'libs'))).toBe(true);
  });
});
