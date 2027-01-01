import { describe, expect, it } from 'vitest';
import { readPatchDocument } from '@dsh-workbench/shared/host-internal/plugin';
import { CONFIG_SYNC_RESOURCE, CONFIG_SYNC_ROUTE } from '@dsh-workbench/shared/contract/protocol/config-sync';

describe('配置同步的契约', () => {
  it('读走 GET 的标准路由表，写走面板自己的 actions 通道', () => {
    expect(CONFIG_SYNC_ROUTE).toBe('config-sync');
    expect(CONFIG_SYNC_RESOURCE).toBe('configSync');
  });

  it('配置同步行的 patch 文档模型从 shared/host 入口可用', () => {
    const read = readPatchDocument("- id: 'web'\n  config:\n    searchProvider: exa\n");
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.document.blocks().map((block) => block.key)).toEqual(['id:web']);
  });
});
