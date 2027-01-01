import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ModulePort } from '@dsh-workbench/shared/host-internal/adapters';
import type { InstalledModule, SelfUpdateRequest } from '@dsh-workbench/shared/host-internal/adapters';
import { swapExternally } from '../market-transaction/market-update-bundle';

const PKG = '@a/mod';

function rig(input: {
  readonly after: InstalledModule;
  readonly state?: string;
  readonly throws?: boolean;
}) {
  const dir = mkdtempSync(join(tmpdir(), 'wb-swap-'));
  const marker = join(dir, 'self-update.json');
  const supply = {
    startSelfUpdate: () => {
      if (input.throws === true) throw new Error('spawn 失败');
      if (input.state !== undefined) {
        writeFileSync(marker, JSON.stringify({ pkg: PKG, state: input.state, version: '0.1.1' }));
      }
      return { started: true, paths: { dir, planFile: '', marker, log: '', versionsDir: '' }, forward: '' };
    },
  } as unknown as Pick<ModulePort, 'startSelfUpdate'>;
  return { dir, marker, supply };
}

const base = {
  dshHome: '/tmp/home',
  profile: 'workbench',
  pollMs: 1,
  waitMs: 200,
};

describe('swapExternally：进程内换不掉时，从外部进程换一份', () => {
  it('★ 外部换成了 → 回盘上那一份（调用方据此回 restart-required）', async () => {
    const { supply } = rig({ after: { kind: 'module', pkg: PKG, unit: 'mod', version: '0.1.1' }, state: 'ok' });
    const installed = (): InstalledModule => ({ kind: 'module', pkg: PKG, unit: 'mod', version: '0.1.1' });
    const after = await swapExternally({ ...base, supply, installed }, { pkg: PKG, from: '0.1.0', to: '0.1.1', pinned: true });
    expect(after).toMatchObject({ kind: 'module', version: '0.1.1' });
  });

  it('★ 盘上还是旧的（或读不到）→ 不给成功，调用方回落成失败 + 命令', async () => {
    const { supply } = rig({ after: { kind: 'unknown', pkg: PKG }, state: 'failed' });
    const installed = (): InstalledModule => ({ kind: 'unknown', pkg: PKG });
    const after = await swapExternally({ ...base, supply, installed }, { pkg: PKG, from: '0.1.0', to: '0.1.1', pinned: true });
    expect(after).toBeUndefined();
  });

  it('★ 外部那一步起不来（spawn 抛错）→ 吃掉错误，回 undefined', async () => {
    const { supply } = rig({ after: { kind: 'module', pkg: PKG, unit: 'mod', version: '0.1.1' }, throws: true });
    const installed = (): InstalledModule => ({ kind: 'module', pkg: PKG, unit: 'mod', version: '0.1.1' });
    const after = await swapExternally({ ...base, supply, installed }, { pkg: PKG, from: '0.1.0', to: '0.1.1', pinned: true });
    expect(after).toBeUndefined();
  });

  it('★ 请求带 registry → 原样传给外部换版', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wb-swap-'));
    const marker = join(dir, 'self-update.json');
    let seen: SelfUpdateRequest | undefined;
    const supply = {
      startSelfUpdate: (request: SelfUpdateRequest) => {
        seen = request;
        writeFileSync(marker, JSON.stringify({ pkg: PKG, state: 'ok', version: '0.1.1' }));
        return { started: true, paths: { dir, planFile: '', marker, log: '', versionsDir: '' }, forward: '' };
      },
    } as unknown as Pick<ModulePort, 'startSelfUpdate'>;
    const installed = (): InstalledModule => ({ kind: 'module', pkg: PKG, unit: 'mod', version: '0.1.1' });

    await swapExternally(
      { ...base, supply, installed },
      { pkg: PKG, from: '0.1.0', to: '0.1.1', pinned: true, registry: 'https://mine.example/' },
    );

    expect(seen?.registry).toBe('https://mine.example/');
  });

  it('★ 请求带安装集 → 原样传给外部换版；没带就不补', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wb-swap-'));
    const marker = join(dir, 'self-update.json');
    const seen: SelfUpdateRequest[] = [];
    const supply = {
      startSelfUpdate: (request: SelfUpdateRequest) => {
        seen.push(request);
        writeFileSync(marker, JSON.stringify({ pkg: PKG, state: 'ok', version: '0.1.1' }));
        return { started: true, paths: { dir, planFile: '', marker, log: '', versionsDir: '' }, forward: '' };
      },
    } as unknown as Pick<ModulePort, 'startSelfUpdate'>;
    const installed = (): InstalledModule => ({ kind: 'module', pkg: PKG, unit: 'mod', version: '0.1.1' });

    await swapExternally(
      { ...base, supply, installed },
      { pkg: PKG, from: '0.1.0', to: '0.1.1', pinned: true, packages: [PKG, '@dsh-workbench/shared'] },
    );
    await swapExternally({ ...base, supply, installed }, { pkg: PKG, from: '0.1.0', to: '0.1.1', pinned: true });

    expect(seen[0]?.packages).toEqual([PKG, '@dsh-workbench/shared']);
    expect(seen[1]).not.toHaveProperty('packages');
  });

  it('★ 标记还没落盘 → 按间隔再看，等到了就回盘上那一份', async () => {
    const { marker, supply } = rig({ after: { kind: 'module', pkg: PKG, unit: 'mod', version: '0.1.1' } });
    const installed = (): InstalledModule => ({ kind: 'module', pkg: PKG, unit: 'mod', version: '0.1.1' });
    setTimeout(() => {
      writeFileSync(marker, JSON.stringify({ pkg: PKG, state: 'ok', version: '0.1.1' }));
    }, 5);

    const after = await swapExternally({ ...base, supply, installed }, { pkg: PKG, from: '0.1.0', to: '0.1.1', pinned: true });

    expect(after).toMatchObject({ kind: 'module', version: '0.1.1' });
  });

  it('★ 外部执行器报的错 → 转成警告，成功判定不变', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wb-swap-'));
    const marker = join(dir, 'self-update.json');
    const warned: string[] = [];
    const supply = {
      startSelfUpdate: (_request: SelfUpdateRequest, onError: (message: string) => void) => {
        onError('下载失败');
        writeFileSync(marker, JSON.stringify({ pkg: PKG, state: 'ok', version: '0.1.1' }));
        return { started: true, paths: { dir, planFile: '', marker, log: '', versionsDir: '' }, forward: '' };
      },
    } as unknown as Pick<ModulePort, 'startSelfUpdate'>;
    const installed = (): InstalledModule => ({ kind: 'module', pkg: PKG, unit: 'mod', version: '0.1.1' });

    const after = await swapExternally(
      { ...base, supply, installed, logger: { warn: (line) => warned.push(line) } },
      { pkg: PKG, from: '0.1.0', to: '0.1.1', pinned: true },
    );

    expect(after).toMatchObject({ kind: 'module', version: '0.1.1' });
    expect(warned.join(' ')).toContain('下载失败');
  });
});
