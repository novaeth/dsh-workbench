import { describe, expect, it } from 'vitest';
import { binNeedOf } from '@dsh-workbench/shared/testing';
import { createFakeShell } from '@dsh-workbench/shared/testing';
import { createSeam } from '@dsh-workbench/shared/host-internal/seam';
import { createProbeInstanceState } from '../../index.js';

const PKG = 'opencli-plugin-demo';
const REGISTRY = 'https://npm.example.com/team/repo';

function releaseNeed() {
  return binNeedOf('gh', {
    install: {
      kind: 'release',
      repo: 'cli/cli',
      version: '2.106.0',
      assets: { 'darwin-arm64': 'gh_${version}_macOS_arm64.zip' },
      bin: 'bin/gh',
    },
  });
}

describe('探针实例状态：每个适配器集合一份', () => {
  it('桥事实各自记，互不可见', () => {
    const first = createProbeInstanceState();
    const second = createProbeInstanceState();

    first.rememberBridgeFacts({ connected: true, extension: '1.2.3' });

    expect(first.lastBridgeFacts()).toEqual({ connected: true, extension: '1.2.3' });
    expect(second.lastBridgeFacts()).toBeUndefined();
    first.rememberBridgeFacts(undefined);
    expect(first.lastBridgeFacts()).toEqual({ connected: true, extension: '1.2.3' });
  });

  it('release bin 缓存各自记，一个实例问到的不喂给另一个', async () => {
    const first = createProbeInstanceState();
    const second = createProbeInstanceState();
    let firstHits = 0;
    let secondHits = 0;
    const firstFetch = (async () => {
      firstHits += 1;
      return new Response(JSON.stringify({ tag_name: 'v2.107.0' }), { status: 200 });
    }) as typeof fetch;
    const secondFetch = (async () => {
      secondHits += 1;
      return new Response(JSON.stringify({ tag_name: 'v2.107.0' }), { status: 200 });
    }) as typeof fetch;

    await first.releaseBins.releaseLatestOf({ needs: [releaseNeed()], fetchImpl: firstFetch, env: {}, now: () => 1_000, ttlMs: 60_000 });
    await first.releaseBins.releaseLatestOf({ needs: [releaseNeed()], fetchImpl: firstFetch, env: {}, now: () => 1_500, ttlMs: 60_000 });
    await second.releaseBins.releaseLatestOf({ needs: [releaseNeed()], fetchImpl: secondFetch, env: {}, now: () => 1_500, ttlMs: 60_000 });

    expect(firstHits).toBe(1);
    expect(secondHits).toBe(1);
  });

  it('release 版本缓存各自记，一个实例问过的不算另一个', async () => {
    const first = createProbeInstanceState();
    const second = createProbeInstanceState();
    const fake = createFakeShell((call) =>
      call.command.includes('npm view') ? { stdout: '1.0.40\n' } : { stdout: '' },
    );
    const seam = createSeam({ shell: fake.shell, runtimeRoot: '/tmp/wb-seam-test' });

    await first.release.latestVersion({ seam, name: PKG, registry: REGISTRY });
    const asked = fake.calls.length;
    await first.release.latestVersion({ seam, name: PKG, registry: REGISTRY });
    expect(fake.calls).toHaveLength(asked);
    await second.release.latestVersion({ seam, name: PKG, registry: REGISTRY });
    expect(fake.calls.length).toBeGreaterThan(asked);
  });
});
