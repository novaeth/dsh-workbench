import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dictionaries } from '@dsh-workbench/shared';

const read = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8');

const header = read('../market/market-header.tsx');
const toolbar = read('../discover/discover-toolbar.tsx');
const discover = read('../discover/DiscoverPanel.tsx');
const body = read('../../rightbar/market-detail/market-body.tsx');
const zh = dictionaries.zh as Record<string, string>;

describe('读取失败的标记只挂在动作旁边', () => {
  it('★ 市场页两个视图各自把短标记放在刷新钮旁边', () => {
    expect(header).toContain('StaleMark');
    expect(header).toContain("t('panels.market.checkFailedShort')");
    expect(toolbar).toContain('StaleMark');
    expect(toolbar).toContain("t('panels.refreshFailed')");
  });

  it('★ 内容区不再单独占一行解释「下面是旧数据」', () => {
    expect(body).not.toContain('panels.staleNote');
    expect(discover).not.toContain('panels.discover.stale');
    expect(zh['panels.staleNote']).toBeUndefined();
    expect(zh['panels.discover.stale']).toBeUndefined();
    expect(zh['panels.refreshFailedTip']).toBeUndefined();
  });

  it('★ 检查不再有客户端超时分支：失败只由宿主结果与读取标记表达', () => {
    expect(header).not.toContain('checkTimedOut');
  });
});
