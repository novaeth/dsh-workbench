import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

describe('左栏那枚徽标：更新跑着的那一单元不许点亮（接线判据）', () => {
  it('★ 市场页发的就是行快照那同一个 id（不是照行状态另算一份）', () => {
    const view = read('rightbar/market-sections/MarketView.tsx');
    const scene = read('market/market/market-scene.ts');

    expect(scene).toContain('const busyId = heldIdOf(pending, steady.held);');
    expect(view).toContain('usePublishMarketBusy(busyId);');
    expect(read('rightbar/market-state/market-busy.ts')).toContain(
      'publishMarketBusy(id === null ? [] : [id]);',
    );
  });

  it('★ 入口徽标只读市场端点算出的 badge，不再另算一份', () => {
    const panel = read('market/panel.tsx');
    const scene = read('market/market/market-scene.ts');

    expect(scene).toContain('useMarketSnapshot(0)');
    expect(scene).toContain('useMarketProjection(');
    expect(panel).toContain('.badge');
    expect(panel).not.toContain('marketHintOf');
  });

  it('★ 发布方与读取方是同一份事实（各自造集合 = 会漂的第二份口径）', () => {
    const busy = read('rightbar/market-state/market-busy.ts');

    expect(busy).toContain('export function publishMarketBusy');
    expect(busy).toContain('export function useMarketBusy');
  });
});

describe('装的过程中 / 刚装完那一下：只读市场端点（接线判据）', () => {
  it('★ 装入口不再自己发「正在装 / 已经落地」：进度与落地都归宿主 journal', () => {
    const hook = read('market/add/use-add-module.ts');

    expect(hook).not.toContain('usePublishMarketInstalling(');
    expect(hook).not.toContain('publishMarketApplied(');
    expect(hook).toContain('dropConclusion(unit)');
  });

  it('★ 发现页不再自己装：只把规格交给添加模块对话框', () => {
    const discover = read('market/discover/use-discover.ts');

    expect(discover).toContain('onAddModule(');
    expect(discover).not.toContain("action: 'install-version'");
    expect(discover).not.toContain('usePublishMarketInstalling(');
  });

  it('★ 装模块一步到位：装完包接着装它声明的依赖（模块行路径回到 supplyAfter）', () => {
    const route = read('../../modules/panels/model/market-routes/market-route.ts');
    const dispatch = read('../../modules/panels/model/market-routes/market-dispatch.ts');

    expect(route).toContain('supply: await deps.supplyAfter(module, change)');
    expect(dispatch).not.toContain('await market.install(outcome.module.unit);');
  });

  it('★ 强探之后补一次：t=0 那拍模块还没加载起来，读数得再刷一次', () => {
    const reload = read('market/market/use-market-reload.ts');

    expect(reload).toContain('scheduleCapabilityReprobe()');
  });
});
