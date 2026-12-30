import { readFileSync } from 'node:fs';
import type { DebugState } from '@dsh-workbench/shared/host-internal/diy';
import { describe, expect, it } from 'vitest';
import type { Translate } from '@dsh-workbench/shared';
import { zh } from '@dsh-workbench/shared';

import { debugFooterView } from '../footer/DebugFooterAction';
import { DEBUG_FOOTER_ID, DEBUG_FOOTER_ORDER } from '../footer/footer-actions';
import { DIY_DEBUG_FACT, DIY_DEBUG_ROUTE } from '@/shared/hooks/unit/use-diy-debug';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const FOOTER_CSS = read('footer/DebugFooterAction.module.css');
const SHELL_CSS = read('footer/FooterAction.module.css');

const t: Translate = (key, params) => {
  const template = (zh as Record<string, string>)[key] ?? key;
  return Object.entries(params ?? {}).reduce(
    (text, [name, value]) => text.replace(`{${name}}`, String(value)),
    template,
  );
};

const state = (over: Partial<DebugState> = {}): DebugState => {
  const now = Date.now();
  return {
    phase: 'debugging',
    sessionId: 's1',
    workspacePath: '/w/workbench/diy',
    title: '工坊',
    board: '/w/workbench/diy',
    unit: 'wallet',
    name: '钱包卡',
    startedAt: now,
    at: now,
    ...over,
  };
};

describe('底部那一格：一行状态 + 一句指引', () => {
  it('★★ 都在位上 ⇒ 状态词 + "别切走"', () => {
    const view = debugFooterView(state(), t, 'none');

    expect(view.stalled).toBe(false);
    expect(view.trouble).toBe('none');
    expect(view.label).toBe('「工坊」调试中');
    expect(view.title).toBe('正在调试「工坊」');
    expect(view.note).toBe('请勿切换工作区或操作面板');
  });

  it('★★ 你不在这一场调试那条工作区 ⇒ 那一行改说"异常"，指引是"切回去"', () => {
    const view = debugFooterView(state(), t, 'workspace');

    expect(view.trouble).toBe('workspace');
    expect(view.label).toBe('调试需要你确认（工坊）');
    expect(view.note).toBe('请切换回「工坊」页面');
  });

  it('★★ 人在那条工作区、可那块板没画在屏上 ⇒ 那一行改说"异常"，指引是"切面板"', () => {
    const view = debugFooterView(state(), t, 'panel');

    expect(view.trouble).toBe('panel');
    expect(view.label).toBe('调试需要你确认（工坊）');
    expect(view.note).toBe('请切换回工作台看板');
  });

  it('★★ 暂停时：屏在哪都不喊异常（切工作区 / 面板收起来都随你），只说"已暂停"', () => {
    const mine = debugFooterView(state({ phase: 'paused' }), t, 'none');
    const away = debugFooterView(state({ phase: 'paused' }), t, 'workspace');
    const panel = debugFooterView(state({ phase: 'paused' }), t, 'panel');

    for (const view of [mine, away, panel]) {
      expect(view.label).toBe('调试已暂停（工坊）');
      expect(view.note).toBe('已暂停');
      expect(view.trouble).toBe('none');
      expect(view.stalled).toBe(true);
    }
    const running = debugFooterView(state({ phase: 'debugging' }), t, 'panel');
    expect(running.label).toBe('调试需要你确认（工坊）');
    expect(running.note).toBe('请切换回工作台看板');
    expect(running.trouble).toBe('panel');
  });
});

describe('底部格子的登记常量', () => {
  it('★★ id 与 order 固定，不冒用 cordis-panel', () => {
    expect(DEBUG_FOOTER_ID).toBe('workbench-debug');
    expect(DEBUG_FOOTER_ID).not.toBe('cordis-panel');
    expect(DEBUG_FOOTER_ORDER).toBeGreaterThan(0);
  });
});

describe('读宿主那条只读路由', () => {
  it('★★ 路由与事实名各一处真相', () => {
    expect(DIY_DEBUG_ROUTE).toBe('panels/diy-debug');
    expect(DIY_DEBUG_FACT).toBe('diy-debug');
  });
});

describe('底部格子的样式口径', () => {
  it('★★ 三色一颗呼吸点：跑着蓝、暂停黄、挡路红', () => {
    expect(SHELL_CSS).toContain('--dsw-alias-state-business-primary');
    expect(SHELL_CSS).toContain(".toneLive [data-state='done']");
    expect(SHELL_CSS).not.toContain('--dsw-alias-state-success-primary');
    expect(SHELL_CSS).toContain('--dsw-alias-state-warn-primary');
    expect(SHELL_CSS).toContain('--dsw-alias-state-error-primary');
    expect(SHELL_CSS).toContain('@keyframes wb-footer-breathe');
    expect(SHELL_CSS).toContain('prefers-reduced-motion');
  });

  it('★★ 形状跟侧栏自己的行同款（.wb-panelRow：36 高、radius md）', () => {
    expect(SHELL_CSS).toContain('min-height: var(--wb-len-36)');
    expect(SHELL_CSS).toContain('border-radius: var(--dsw-radius-md)');
    expect(SHELL_CSS).toContain('margin: 0 var(--wb-len-2)');
    expect(SHELL_CSS).toContain('padding: var(--wb-len-7) var(--wb-len-8)');
  });

  it('★ 点与字挨近点；那一行放不下就省略号，不换行', () => {
    expect(SHELL_CSS).toContain('gap: var(--wb-len-4)');
    expect(SHELL_CSS).toContain('text-overflow: ellipsis');
    expect(SHELL_CSS).toContain('white-space: nowrap');
  });

  it('★ 折叠轨里退成一颗 36×36 的圆点（居中、无字）', () => {
    expect(SHELL_CSS).toContain('border-radius: 50%');
    expect(SHELL_CSS).toContain('width: var(--wb-len-36)');
  });

  it('★★ 只有「结束」上色（红）；悬停底色走交互色，不另画边框', () => {
    expect(FOOTER_CSS).toContain('.actStop:hover');
    expect(FOOTER_CSS).toContain('--dsw-alias-state-error-primary');
    expect(FOOTER_CSS).not.toContain('actPause');
    expect(FOOTER_CSS).not.toContain('actResume');
    expect(FOOTER_CSS).toContain('color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%');
    expect(SHELL_CSS).toContain('background: var(--dsw-alias-interactive-bg-hover);');
    expect(SHELL_CSS).not.toContain('border: 0.5px solid');
  });
});

describe('板头条：那一面已下线（只留左栏底部那一格）', () => {
  it('★★ 词条也一起清掉（别留半条）', () => {
    expect((zh as Record<string, string>)['debug.strip.active']).toBeUndefined();
    expect((zh as Record<string, string>)['debug.strip.note']).toBeUndefined();
    expect((zh as Record<string, string>)['debug.stripStalled']).toBeUndefined();
  });
});
