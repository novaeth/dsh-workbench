import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SelfUpdateRequest } from '@dsh-workbench/shared/host-internal/adapters';
import { selfUpdateStartOf } from '../self-update-start.js';

const ROOT = mkdtempSync(join(tmpdir(), 'dsh-wb-self-update-start-'));
const CORE = '@dsh-workbench/core';

function requestOf(over: Partial<SelfUpdateRequest> = {}): SelfUpdateRequest {
  const dshHome = mkdtempSync(join(ROOT, 'home-'));
  return {
    dshHome,
    profile: 'workbench',
    pkg: CORE,
    from: '1.2.3-beta.2',
    to: '1.2.3-beta.3',
    pinned: true,
    ...over,
  };
}

function pathsOf(dshHome: string): SelfUpdatePaths {
  const dir = join(dshHome, 'workbench');
  return {
    dir,
    planFile: join(dir, 'self-update-plan.json'),
    marker: join(dir, 'self-update.json'),
    log: join(dir, 'self-update.log'),
    versionsDir: join(dir, 'versions'),
  };
}

const DESKTOP_PROC = {
  execPath: '/app/Electron',
  argv: ['/app/Electron', '/app/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/index.js'],
  versions: { electron: '44.7.0' },
};

describe('selfUpdateStartOf：起始状态只有一份', () => {
  it('路径、版本与安装集从请求与现场推出来', () => {
    const request = requestOf({ to: '' });
    const paths = pathsOf(request.dshHome);
    const start = selfUpdateStartOf(request, paths, { at: '2026-11-10T12:00:00.000Z' });

    expect(start.paths).toBe(paths);
    expect(start.profileDir).toBe(join(request.dshHome, 'profiles', 'workbench'));
    expect(start.version).toBe('1.2.3-beta.2');
    expect(start.packages).toContain(CORE);
    expect(start.markerPath).toBe(paths.marker);
    expect(start.logPath).toBe(paths.log);
    expect(start.marker).toMatchObject({ state: 'running', from: '1.2.3-beta.2', at: '2026-11-10T12:00:00.000Z' });
  });

  it('迁移现场 → marker 带 migration，救法命令按 profile 的 CLI 拼', () => {
    const request = requestOf({ profile: 'desktop', packages: [CORE] });
    const profileDir = join(request.dshHome, 'profiles', 'desktop');
    const real = join(profileDir, 'node_modules', CORE);
    mkdirSync(real, { recursive: true });
    writeFileSync(join(real, 'package.json'), JSON.stringify({ name: CORE, version: '1.2.3-beta.2' }));
    const paths = pathsOf(request.dshHome);
    const start = selfUpdateStartOf(request, paths, {
      proc: DESKTOP_PROC,
      exists: () => true,
      at: '2026-11-10T12:00:00.000Z',
    });

    expect(start.migration).toBe(true);
    expect(start.marker).toMatchObject({ state: 'running', migration: true });
    expect(start.rescue).toContain("'--expose-internals'");
    expect(start.rescue).toContain('plugin --profile desktop add @dsh-workbench/core@1.2.3-beta.3');
  });

  it('没有迁移现场 → marker 不带 migration，救法退回 dsh', () => {
    const request = requestOf({ packages: [CORE] });
    const paths = pathsOf(request.dshHome);
    const start = selfUpdateStartOf(request, paths, { at: '2026-11-10T12:00:00.000Z' });

    expect(start.migration).toBe(false);
    expect(start.marker).not.toHaveProperty('migration');
    expect(start.rescue).toBe('dsh plugin --profile workbench add @dsh-workbench/core@1.2.3-beta.3');
  });
});
