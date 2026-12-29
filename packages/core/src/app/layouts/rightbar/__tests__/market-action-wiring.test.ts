import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

describe('市场动作状态跟着客户端走：结算不在页面里', () => {
  it('★ 客户端入口创建运行时，随客户端生命周期清理', () => {
    const client = readFileSync(new URL('../../units/slots.ts', HERE), 'utf8');

    expect(client).toContain('startMarketActionRuntime');
    expect(client).toContain('startMarketActionRuntime(ctx.locale.bind(LOCALE_NS))');
  });

  it('★ 运行时按 requestId 对账：查宿主、听市场事实修订、写回在途事实', () => {
    const runtime = read('market-state/market-action-runtime.ts');

    expect(runtime).toContain('fetchMarketAction');
    expect(runtime).toContain('subscribeFactRevision');
    expect(runtime).toContain('setMarketPending');
    expect(runtime).toContain("state === 'unknown'");
    expect(runtime).toContain('fetchMarketJournal');
    expect(runtime).toContain('adoptableAddOf');
    expect(runtime).toContain('adoptableActionsOf');
    expect(runtime).toContain('add.adopt');
    expect(read('market-state/market-action-text.ts')).toContain('toastTextOf');
    expect(runtime).toContain('actionToastOf');
    expect(runtime).toContain('addTaskTextsOf');
  });

  it('★ 页面不再自己结算：没有页面结算 hook，也没有终态时间戳比较', () => {
    expect(read('market-sections/MarketView.tsx')).not.toContain('useMarketToast');
    expect(read('market-state/market-settle-hold.ts')).not.toContain('usePendingSettled');
    expect(read('market-rows/market-pending-rows.ts')).toContain('requestIds');
  });

  it('★ 提示由运行时的队列播出，页面卸载期间落定的提示留在队列里', () => {
    const toast = read('hooks/use-market-toast.ts');

    expect(toast).toContain('subscribeMarketToasts');
    expect(toast).toContain('marketActionRuntime()?.reconcile()');
  });

  it('★ 动作登记带 requestId；批量带组内每个 requestId', () => {
    const act = read('market-state/market-act.ts');

    expect(act).toContain('runtime?.begin');
    expect(act).toContain('requestIds');
    expect(act).toContain("outcome.origin === 'transport'");
  });
});
