import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { satisfiesVersionRequirement } from '@dsh-workbench/shared/host-internal/runtime';
import {
  bundlesGateOf,
  floorOf,
  jsonFieldOf,
  jsonJoinedOf,
  versionGateOf,
} from '../launcher-guard.mjs';

const GUARD = fileURLToPath(new URL('../launcher-guard.mjs', import.meta.url));
const temps = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const tempManifest = (value) => {
  const dir = mkdtempSync(join(tmpdir(), 'launcher-guard-'));
  temps.push(dir);
  const path = join(dir, 'package.json');
  writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value));
  return path;
};

describe('launcher-guard · version-gate', () => {
  it('★ semver 序：rc < 正式、0.11 > 0.9、带预发布序号', () => {
    expect(versionGateOf('>=0.2.1-alpha.4', '0.2.1-alpha.4')).toBe(0);
    expect(versionGateOf('>=0.2.1-alpha.4', '0.2.1-alpha.3')).toBe(1);
    expect(versionGateOf('>=0.2.1-alpha.4', '0.2.1-alpha.10')).toBe(0);
    expect(versionGateOf('>=0.2.1-alpha.4', '0.2.1')).toBe(0);
    expect(versionGateOf('>=0.2.1', '0.2.1-alpha.4')).toBe(1);
    expect(versionGateOf('>=0.9.0', '0.11.0')).toBe(0);
    expect(versionGateOf('>=0.11.0', '0.9.9')).toBe(1);
    expect(versionGateOf('>=0.2.1-alpha', '0.2.1-beta')).toBe(0);
    expect(versionGateOf('>=0.2.1-beta.2', '0.2.1-beta')).toBe(1);
    expect(versionGateOf('>=0.2.1-alpha.2', '0.2.1-alpha.2.1')).toBe(0);
  });

  it('认不出的下限或版本不拦', () => {
    expect(versionGateOf('', '0.2.1')).toBe(0);
    expect(versionGateOf('^0.2.1', '0.2.0')).toBe(0);
    expect(versionGateOf('>=0.2.1', 'dev')).toBe(0);
    expect(versionGateOf('>=0.2.1', 'v0.2.2')).toBe(0);
  });
});

describe('launcher-guard · floor / json / bundles-gate', () => {
  it('floor 只读 engines.dsh 的字符串，读不了给原因', () => {
    expect(floorOf(tempManifest({ engines: { dsh: '>=0.2.1-alpha.4' } }))).toEqual({ ok: true, floor: '>=0.2.1-alpha.4' });
    expect(floorOf(tempManifest({ engines: { dsh: 1 } }))).toEqual({ ok: true, floor: '' });
    expect(floorOf(tempManifest({}))).toEqual({ ok: true, floor: '' });
    expect(floorOf(tempManifest('not json')).ok).toBe(false);
  });

  it('json-field / json-join：字段缺失给空串，数组用顿号拼', () => {
    const raw = JSON.stringify({ mismatchCount: 2, mismatchSample: ['a', 'b'], none: null });
    expect(jsonFieldOf(raw, 'mismatchCount')).toEqual({ ok: true, text: '2' });
    expect(jsonFieldOf(raw, 'missing')).toEqual({ ok: true, text: '' });
    expect(jsonJoinedOf(raw, 'mismatchSample')).toEqual({ ok: true, text: 'a、b' });
    expect(jsonJoinedOf(raw, 'none')).toEqual({ ok: true, text: '' });
    expect(jsonJoinedOf('{bad', 'x').ok).toBe(false);
  });

  it('bundles-gate：选中 0、没选中 1、清单读不了 2 且带原诊断', () => {
    const selected = tempManifest({ dsh: { profile: { bundles: ['@dsh-workbench/core'] } } });
    expect(bundlesGateOf(selected, '@dsh-workbench/core')).toEqual({ exitCode: 0 });
    const missing = tempManifest({ dsh: { profile: { bundles: [] } } });
    expect(bundlesGateOf(missing, '@dsh-workbench/core')).toEqual({ exitCode: 1 });
    const broken = tempManifest('{');
    const result = bundlesGateOf(broken, '@dsh-workbench/core');
    expect(result.exitCode).toBe(2);
    expect(result.message).toContain('读不了 profile 清单');
  });
});

describe('launcher-guard · CLI', () => {
  it('子命令退出码与输出可被启动器直接消费', () => {
    const manifest = tempManifest({ engines: { dsh: '>=0.2.1-alpha.4' } });
    const floor = spawnSync(process.execPath, [GUARD, 'floor', manifest], { encoding: 'utf8' });
    expect(floor.status).toBe(0);
    expect(floor.stdout).toBe('>=0.2.1-alpha.4');
    expect(spawnSync(process.execPath, [GUARD, 'version-gate', '>=0.2.1', '0.2.0']).status).toBe(1);
    expect(spawnSync(process.execPath, [GUARD, 'version-gate', '>=0.2.1', '0.2.1']).status).toBe(0);
    expect(spawnSync(process.execPath, [GUARD, 'bundles-gate', manifest, '@dsh-workbench/core']).status).toBe(1);
    expect(spawnSync(process.execPath, [GUARD, 'nope']).status).toBe(2);
  });
});

describe('launcher-guard · 与 shared 的版本下限对拍表', () => {
  const FLOORS = ['>=0.2.1-alpha.4', '>=0.2.1', '>=0.9.0', '>=0.11.0', '>=0.2.1-beta.2', '>=0.2.1-alpha.2'];
  const VERSIONS = [
    '0.2.1-alpha.4',
    '0.2.1-alpha.3',
    '0.2.1-alpha.10',
    '0.2.1',
    '0.2.1-beta',
    '0.2.1-beta.2',
    '0.2.1-alpha.2.1',
    '0.2.2-alpha',
    '0.2.0',
    '0.11.0',
    '0.9.9',
    '0.2.2-rc.1+build.5',
    'v0.2.2',
    '1.0.0',
  ];

  it('同一批「下限 × 版本」两边裁决一致：启动器拦 ⇔ runtime 档 unsatisfied', () => {
    for (const floor of FLOORS) {
      for (const version of VERSIONS) {
        const verdict = satisfiesVersionRequirement(floor, version, 'runtime');
        expect(verdict, `${version} ${floor}`).not.toBe('malformed');
        expect(versionGateOf(floor, version), `${version} ${floor}`).toBe(verdict === 'unsatisfied' ? 1 : 0);
      }
    }
  });

  it('版本认不出：启动器放行，shared runtime 判 malformed', () => {
    expect(versionGateOf('>=0.2.1', 'dev')).toBe(0);
    expect(satisfiesVersionRequirement('>=0.2.1', 'dev', 'runtime')).toBe('malformed');
  });
});
