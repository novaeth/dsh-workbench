import { describe, expect, it } from 'vitest';
import { binNeedOf } from '@dsh-workbench/shared/testing';
import type { UnitManifest } from '@dsh-workbench/shared/host-internal/base';
import { updateDependency, type DependencyUpdateInput } from '../market-transaction/market-dependency-update';
import { releaseBinOf } from '../market-transaction/market-needs-run';
import { marketRuntimeOf } from '../../__tests__/market-runtime-fixture';

const GH = binNeedOf('gh', {
  install: {
    kind: 'release',
    repo: 'cli/cli',
    version: '2.106.0',
    assets: { 'darwin-arm64': 'gh_${version}_macOS_arm64.zip' },
    bin: 'bin/gh',
  },
});

const MANIFEST: UnitManifest = {
  id: 'coding',
  titleKey: 'coding.title',
  card: { order: 10 },
  tools: [],
  host: { inject: [] },
  needs: [GH],
};

type LegacyUpdatePatch = Partial<DependencyUpdateInput> & {
  readonly buildApproval?: { readonly dirs: readonly string[] };
  readonly installRelease?: ((need: { readonly name: string }, version?: string) => Promise<string>) | undefined;
  readonly logger?: { info?: (line: string) => void } | undefined;
};

function inputOf(patch: LegacyUpdatePatch = {}) {
  const installed: string[] = [];
  const reprobed: string[] = [];
  const resolved: string[] = [];
  const { buildApproval, installRelease, logger, ...inputPatch } = patch;
  const defaultInstall = async (need: { readonly name: string }, version?: string) => {
    installed.push(version === undefined ? need.name : `${need.name}@${version}`);
    return '/w/bin/gh';
  };
  const input: DependencyUpdateInput = {
    id: 'bin:gh',
    options: undefined,
    catalog: () => [MANIFEST],
    requireDependency: (id) => {
      resolved.push(id);
      return { id, declarers: [MANIFEST] } as never;
    },
    capabilityOf: async () => ({ unit: 'coding', status: 'ok' as const, needs: [] }),
    snapshot: async () => [],
    reprobe: async () => {
      reprobed.push('probe');
    },
    ...inputPatch,
  };
  const runtime = marketRuntimeOf({
    buildApproval: buildApproval ?? { dirs: [] },
    ...(Object.hasOwn(patch, 'installRelease')
      ? { installRelease: installRelease ?? undefined }
      : { installRelease: defaultInstall }),
    logger,
  });
  return { input, runtime, installed, reprobed, resolved };
}

describe('releaseBinOf：从依赖 id 找回那条发布产物声明', () => {
  it('★ 只在 bin:<名字> 且声明了 release 时才认', () => {
    expect(releaseBinOf([MANIFEST], 'bin:gh')?.need.name).toBe('gh');
    expect(releaseBinOf([MANIFEST], 'bin:gh')?.unit).toBe('coding');
    expect(releaseBinOf([MANIFEST], 'bin:gitops')).toBeUndefined();
    expect(releaseBinOf([MANIFEST], 'lib:opencli-workflow')).toBeUndefined();
  });

  it('声明的是 command → 不认（那种不该由我们装）', () => {
    const commandOnly: UnitManifest = {
      ...MANIFEST,
      id: 'plain',
      needs: [binNeedOf('gh', { scope: 'machine', install: { kind: 'command', line: 'brew install gh' } })],
    };

    expect(releaseBinOf([commandOnly], 'bin:gh')).toBeUndefined();
  });
});

describe('updateDependency：旧了的那份命令怎么更新', () => {
  it('★ 走发布产物安装器重装，然后重探一次', async () => {
    const { input, runtime, installed, reprobed, resolved } = inputOf();

    await updateDependency(input, runtime);

    expect(installed).toEqual(['gh']);
    expect(reprobed).toEqual(['probe']);
    expect(resolved).toEqual([]);
  });

  it('★ 源上有更新的版本 → 按那一版装，不是照声明重装一遍', async () => {
    const { input, runtime, installed } = inputOf({
      capabilityOf: async () => ({
        unit: 'coding',
        status: 'outdated' as const,
        needs: [
          {
            id: 'bin:gh',
            kind: 'bin' as const,
            name: 'gh',
            status: 'outdated' as const,
            detail: '装的 2.106.0，源上最新 2.107.0',
            installed: '2.106.0',
            latest: '2.107.0',
          },
        ],
      }),
    });

    await updateDependency(input, runtime);

    expect(installed).toEqual(['gh@2.107.0']);
  });

  it('★ 没人接上安装器 → 说明白，不去跑一条不存在的命令', async () => {
    const { input, runtime } = inputOf({ installRelease: undefined });

    await expect(updateDependency(input, runtime)).rejects.toThrow('没有接上二进制安装');
  });

  it('★ 不是发布产物 → 照旧走依赖目标（不抢 lib 的那条路）', async () => {
    const { input, runtime, resolved } = inputOf({ id: 'lib:opencli-workflow' });

    await updateDependency(input, runtime);

    expect(resolved).toEqual(['lib:opencli-workflow']);
  });
});
