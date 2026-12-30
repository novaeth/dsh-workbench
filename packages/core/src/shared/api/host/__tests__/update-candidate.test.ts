import { describe, expect, it, vi } from 'vitest';
import type { BundleManager, SupplyPort } from '@dsh-workbench/shared/host-internal/adapters';
import type { BundleVersionList } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import {
  updateCandidateOf,
  type UpdateCandidateAsk,
  type UpdateCandidatePolicy,
  type UpdateCandidateSeen,
} from '../release/update-candidate';

const SEAM = {
  run: async () => ({ exitCode: 1, timedOut: false, aborted: false, stdout: '', stderr: '' }),
} as unknown as Seam;

function newer(left: string, right: string): boolean {
  const a = left.split('.').map((part) => Number.parseInt(part, 10));
  const b = right.split('.').map((part) => Number.parseInt(part, 10));
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const one = a[index] ?? 0;
    const other = b[index] ?? 0;
    if (one !== other) return one > other;
  }
  return false;
}

function listedOf(versions: readonly string[]): BundleVersionList {
  return {
    status: 'listed',
    installed: '1.0.0',
    registry: 'https://registry.example/',
    attempts: [],
    omitted: 0,
    versions: versions.map((version) => ({ version, tags: [], prerelease: false, bundle: true })),
  };
}

interface HarnessOptions {
  readonly probed?: string | undefined;
  readonly hasListVersions?: boolean;
  readonly listVersions?: ((name: string, registry?: string | null) => Promise<BundleVersionList | null>) | undefined;
}

function harnessOf(options: HarnessOptions = {}) {
  const latestVersion = vi.fn(async (_input: unknown) => options.probed);
  const isNewerVersion = vi.fn(newer);
  const listVersions = vi.fn(options.listVersions ?? (async () => null));
  const manager = options.hasListVersions === false ? {} : { listVersions };
  const supply = {
    env: { latestVersion },
    modules: { isNewerVersion },
  } as unknown as Pick<SupplyPort, 'env' | 'modules'>;
  return {
    supply,
    latestVersion,
    isNewerVersion,
    listVersions,
    manager: manager as unknown as BundleManager,
  };
}

function askOf(harness: ReturnType<typeof harnessOf>, overrides: Partial<UpdateCandidateAsk> = {}): UpdateCandidateAsk {
  return {
    pkg: '@a/mod',
    installed: '1.0.0',
    registry: 'https://registry.example/',
    seam: SEAM,
    force: false,
    prereleaseChannels: [],
    check: true,
    probe: true,
    list: true,
    manager: harness.manager,
    ...overrides,
  };
}

function policyOf(overrides: Partial<UpdateCandidatePolicy> = {}) {
  const latestOf = vi.fn(async (seen: UpdateCandidateSeen) =>
    overrides.latestOf === undefined ? undefined : await overrides.latestOf(seen),
  );
  const blockedOf = vi.fn(async (latest: string, seen: UpdateCandidateSeen) =>
    overrides.blockedOf === undefined ? undefined : await overrides.blockedOf(latest, seen),
  );
  const policy: UpdateCandidatePolicy = { latestOf, blockedOf };
  return { policy, latestOf, blockedOf };
}

describe('updateCandidateOf', () => {
  it.each<[string, Partial<UpdateCandidateAsk>]>([
    ['check=false', { check: false }],
    ['probe=false', { probe: false }],
    ['seam 缺', { seam: undefined }],
    ['registry 缺', { registry: undefined }],
  ])('%s 时不探 latestVersion，也不列版本', async (_name, overrides) => {
    const harness = harnessOf({ probed: '2.0.0' });
    const { policy, blockedOf } = policyOf();
    const result = await updateCandidateOf(harness.supply, askOf(harness, overrides), policy);

    expect(harness.latestVersion).not.toHaveBeenCalled();
    expect(harness.listVersions).not.toHaveBeenCalled();
    expect(result.seen).toEqual({
      probed: undefined,
      list: null,
      visible: [],
      newest: undefined,
      candidate: undefined,
    });
    expect(result.latest).toBeUndefined();
    expect(result.latestBlocked).toBeUndefined();
    expect(blockedOf).not.toHaveBeenCalled();
  });

  it('探源把 force 与预发布通道透传下去', async () => {
    const harness = harnessOf({ probed: '1.1.0' });
    await updateCandidateOf(harness.supply, askOf(harness, { force: true, prereleaseChannels: ['rc'] }), policyOf().policy);

    expect(harness.latestVersion).toHaveBeenCalledWith({
      seam: SEAM,
      name: '@a/mod',
      registry: 'https://registry.example/',
      force: true,
      prereleaseChannels: ['rc'],
    });
  });

  it('探到的新版比已装新且 manager 有 listVersions 才列版本', async () => {
    const harness = harnessOf({ probed: '1.1.0', listVersions: async () => listedOf(['1.1.0', '1.2.0']) });
    const result = await updateCandidateOf(harness.supply, askOf(harness), policyOf().policy);

    expect(harness.listVersions).toHaveBeenCalledWith('@a/mod', 'https://registry.example/');
    expect(result.seen.list?.status).toBe('listed');
    expect(result.seen.newest).toBe('1.2.0');
    expect(result.seen.candidate).toBe('1.2.0');
  });

  it('探到的新版不比已装新 → 不列版本', async () => {
    const harness = harnessOf({ probed: '1.0.0', listVersions: async () => listedOf(['1.2.0']) });
    const result = await updateCandidateOf(harness.supply, askOf(harness), policyOf().policy);

    expect(harness.listVersions).not.toHaveBeenCalled();
    expect(result.seen.list).toBeNull();
    expect(result.seen.newest).toBeUndefined();
    expect(result.seen.candidate).toBe('1.0.0');
  });

  it('manager 没有 listVersions 或 list=false → 不列版本', async () => {
    const noList = harnessOf({ probed: '1.1.0', hasListVersions: false });
    const first = await updateCandidateOf(noList.supply, askOf(noList), policyOf().policy);
    expect(first.seen.list).toBeNull();
    expect(first.seen.candidate).toBe('1.1.0');

    const off = harnessOf({ probed: '1.1.0', listVersions: async () => listedOf(['1.2.0']) });
    const second = await updateCandidateOf(off.supply, askOf(off, { list: false }), policyOf().policy);
    expect(off.listVersions).not.toHaveBeenCalled();
    expect(second.seen.list).toBeNull();
  });

  it('列版本被拒 → list 归 null，candidate 退回 probed', async () => {
    const harness = harnessOf({
      probed: '1.5.0',
      listVersions: async () => {
        throw new Error('registry down');
      },
    });
    const result = await updateCandidateOf(harness.supply, askOf(harness), policyOf().policy);

    expect(result.seen.list).toBeNull();
    expect(result.seen.visible).toEqual([]);
    expect(result.seen.newest).toBeUndefined();
    expect(result.seen.candidate).toBe('1.5.0');
  });

  it('visible 按预发布通道过滤，newest 取可见里最高的版本', async () => {
    const versions = ['1.1.0', '1.2.0', '1.3.0-rc.1'];
    const plain = harnessOf({ probed: '1.1.0', listVersions: async () => listedOf(versions) });
    const plainResult = await updateCandidateOf(plain.supply, askOf(plain), policyOf().policy);
    expect(plainResult.seen.visible.map((entry) => entry.version)).toEqual(['1.1.0', '1.2.0']);
    expect(plainResult.seen.newest).toBe('1.2.0');
    expect(plainResult.seen.candidate).toBe('1.2.0');

    const rc = harnessOf({ probed: '1.1.0', listVersions: async () => listedOf(versions) });
    const rcResult = await updateCandidateOf(rc.supply, askOf(rc, { prereleaseChannels: ['rc'] }), policyOf().policy);
    expect(rcResult.seen.visible.map((entry) => entry.version)).toEqual(versions);
    expect(rcResult.seen.newest).toBe('1.3.0-rc.1');
    expect(rcResult.seen.candidate).toBe('1.3.0-rc.1');
  });

  it('candidate 取 probed 与 newest 里较大的一个', async () => {
    const probeWins = harnessOf({ probed: '1.9.0', listVersions: async () => listedOf(['1.1.0', '1.2.0']) });
    const first = await updateCandidateOf(probeWins.supply, askOf(probeWins), policyOf().policy);
    expect(first.seen.candidate).toBe('1.9.0');

    const listWins = harnessOf({ probed: '1.1.0', listVersions: async () => listedOf(['1.2.0']) });
    const second = await updateCandidateOf(listWins.supply, askOf(listWins), policyOf().policy);
    expect(second.seen.candidate).toBe('1.2.0');

    const same = harnessOf({ probed: '1.2.0', listVersions: async () => listedOf(['1.2.0']) });
    const third = await updateCandidateOf(same.supply, askOf(same), policyOf().policy);
    expect(third.seen.candidate).toBe('1.2.0');
  });

  it('latestOf 拿到 seen 并与候选的 blockedOf 并行；回 undefined 时丢弃 blocked 结果', async () => {
    const harness = harnessOf({ probed: '1.1.0' });
    const { policy, latestOf, blockedOf } = policyOf({ latestOf: () => undefined });
    const result = await updateCandidateOf(harness.supply, askOf(harness), policy);

    expect(latestOf).toHaveBeenCalledTimes(1);
    expect(latestOf.mock.calls[0]?.[0]).toEqual(result.seen);
    expect(blockedOf).toHaveBeenCalledWith('1.1.0', result.seen);
    expect(result.latest).toBeUndefined();
    expect(result.latestBlocked).toBeUndefined();
  });

  it('没有候选时连 blockedOf 都不问', async () => {
    const harness = harnessOf({ probed: undefined });
    const { policy, latestOf, blockedOf } = policyOf({ latestOf: () => undefined });
    const result = await updateCandidateOf(harness.supply, askOf(harness), policy);

    expect(latestOf).toHaveBeenCalledTimes(1);
    expect(blockedOf).not.toHaveBeenCalled();
    expect(result.seen.candidate).toBeUndefined();
    expect(result.latestBlocked).toBeUndefined();
  });

  it('latestOf 回的不是候选版本时另问一次 blockedOf', async () => {
    const harness = harnessOf({ probed: '1.1.0' });
    const block = { kind: 'incompatible' as const, requirements: {}, runtimeVersion: '0.1.0' };
    const { policy, blockedOf } = policyOf({ latestOf: async () => '1.0.5', blockedOf: async () => block });
    const result = await updateCandidateOf(harness.supply, askOf(harness), policy);

    expect(blockedOf).toHaveBeenNthCalledWith(1, '1.1.0', result.seen);
    expect(blockedOf).toHaveBeenNthCalledWith(2, '1.0.5', result.seen);
    expect(result.latest).toBe('1.0.5');
    expect(result.latestBlocked).toBe(block);
  });

  it('blockedOf 拿到 (latest, seen)，结果原样作为 latestBlocked', async () => {
    const harness = harnessOf({ probed: '1.1.0' });
    const block = { kind: 'incompatible' as const, requirements: {}, runtimeVersion: '0.1.0' };
    const { policy, blockedOf } = policyOf({ latestOf: async () => '1.1.0', blockedOf: async () => block });
    const result = await updateCandidateOf(harness.supply, askOf(harness), policy);

    expect(blockedOf).toHaveBeenCalledWith('1.1.0', result.seen);
    expect(result.latest).toBe('1.1.0');
    expect(result.latestBlocked).toBe(block);
  });
});
