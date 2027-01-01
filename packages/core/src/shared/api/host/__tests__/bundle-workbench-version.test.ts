import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SupplyPort } from '@dsh-workbench/shared/host-internal/adapters';
import { PLUGIN_ID } from '@dsh-workbench/shared/host-internal/plugin';
import { isNewerVersion } from '@dsh-workbench/shared/host-internal/runtime';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import { brokenWorkbench, workbenchVersion } from '../release/bundle-workbench-version';

describe('工作台版本兜底', () => {
  it('读不到 profile 包时给出可恢复的坏行', () => {
    const supply = { recoveryCommand: () => 'dsh plugin install' } as never;
    const row = brokenWorkbench(supply, '/tmp/profile', '1.0.0');

    expect(row).toMatchObject({ broken: true, installed: '', spec: '1.0.0', rescue: 'dsh plugin install' });
  });
});

describe('工作台新版探测的并发', () => {
  it('★ 发布完整性探测与兼容性判断同时进行，不互相等', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-self-concurrency-'));
    const anchor = path.join(dir, 'package.json');
    fs.writeFileSync(anchor, JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.4.0' }), 'utf8');
    const events: string[] = [];
    let releaseDone!: (value: { packages: readonly string[]; missing: readonly string[]; unconfirmed: readonly string[] }) => void;
    let manifestDone!: (value: Readonly<Record<string, unknown>> | undefined) => void;
    const supply = {
      modules: {
        installedRoster: () => ({
          packageOf: () => ({
            profilePackage: { pkg: PLUGIN_ID, version: '1.0.0', registry: 'https://r.example/' },
          }),
        }),
        isNewerVersion,
      },
      env: {
        latestVersion: async () => '1.1.0',
        missingReleaseParts: () => {
          events.push('release');
          return new Promise((resolve) => {
            releaseDone = resolve;
          });
        },
        versionManifestOf: () => {
          events.push('manifest');
          return new Promise((resolve) => {
            manifestDone = resolve;
          });
        },
      },
    } as unknown as SupplyPort;
    const pending = workbenchVersion(supply, {
      dir: '/p',
      installAnchor: anchor,
      seam: {} as Seam,
      fallback: undefined,
      force: true,
      check: true,
      prereleaseChannels: [],
      holdLog: new Map(),
    });
    for (let turn = 0; turn < 20 && events.length < 2; turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    expect(events.sort()).toEqual(['manifest', 'release']);
    releaseDone({ packages: [PLUGIN_ID], missing: [], unconfirmed: [] });
    manifestDone(undefined);
    const version = await pending;

    expect(version).toMatchObject({ pkg: PLUGIN_ID, installed: '1.0.0', latest: '1.1.0' });
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
