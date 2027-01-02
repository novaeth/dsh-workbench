import { describe, expect, it } from 'vitest';
import { binNeedOf, libNeedOf } from '@dsh-workbench/shared/testing';
import { releaseBinNeedOf, releaseBinNeedsOf } from '../market-transaction/market-release-bin';

const RELEASE = {
  kind: 'release',
  repo: 'cli/cli',
  version: '2.106.0',
  assets: { 'darwin-arm64': 'gh_${version}_macOS_arm64.zip' },
  bin: 'bin/gh',
} as const;

const NPM = { kind: 'npm', package: 'opencli-workflow' } as const;

describe('releaseBinNeedOf / releaseBinNeedsOf（发布型 bin need 判定）', () => {
  it('按名字命中的发布型 bin 才算；npm 型、非 bin 与别的名字都不算', () => {
    const gh = binNeedOf('gh', { install: RELEASE });
    const npmBin = binNeedOf('gh', { install: NPM });
    const other = binNeedOf('fd', { install: RELEASE });

    expect(releaseBinNeedOf([npmBin, other, gh], 'gh')).toBe(gh);
    expect(releaseBinNeedOf([npmBin, other], 'gh')).toBeUndefined();
    expect(releaseBinNeedOf([libNeedOf('gh'), gh], 'gh')).toBe(gh);
    expect(releaseBinNeedOf(undefined, 'gh')).toBeUndefined();
  });

  it('只收发布型 bin need 的集合', () => {
    const gh = binNeedOf('gh', { install: RELEASE });
    const fd = binNeedOf('fd', { install: RELEASE });
    const npmBin = binNeedOf('cli', { install: NPM });
    const bare = binNeedOf('bare');

    expect(releaseBinNeedsOf([gh, npmBin, libNeedOf('shared'), bare, fd])).toEqual([gh, fd]);
    expect(releaseBinNeedsOf(undefined)).toEqual([]);
  });
});
