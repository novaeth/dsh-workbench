import { describe, expect, it } from 'vitest';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import { WORKBENCH_SETTINGS_SERVICE, DEFAULT_WORKBENCH_SETTINGS } from '../workbench/workbench-settings';
import { prereleaseChannelsOf } from '../workbench/prerelease-channels';

describe('预发布通道实时读取', () => {
  it('每次调用都读设置服务，不缓存快照', () => {
    let channels: readonly string[] = ['rc'];
    const store = {
      read: () => ({ ...DEFAULT_WORKBENCH_SETTINGS, prereleaseChannels: channels }),
      apply: () => {
        throw new Error('这里不该写入');
      },
      watch: () => () => {},
    };
    const ctx = {
      get: (key: string) => (key === WORKBENCH_SETTINGS_SERVICE ? store : undefined),
    } as unknown as DshHostContext;
    const read = prereleaseChannelsOf(ctx);

    expect(read()).toEqual(['rc']);
    channels = ['beta', 'rc'];
    expect(read()).toEqual(['beta', 'rc']);
  });

  it('没有设置服务时回退为空通道', () => {
    const ctx = { get: () => undefined } as unknown as DshHostContext;
    expect(prereleaseChannelsOf(ctx)()).toEqual([]);
  });
});
