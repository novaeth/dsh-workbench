import { describe, expect, it } from 'vitest';
import type { WorkbenchPage } from '../model/diy-browser/diy-browser';
import { pageGateOf } from '../model/diy-browser/diy-page-gate';

const blank: WorkbenchPage = {
  ok: false,
  url: 'about:blank',
  title: '',
  where: '',
  board: '',
  open: null,
  shown: false,
};

const base = {
  options: {},
  pageDebug: false,
  bridge: true,
  held: null,
  sessionId: 's1',
  unit: 'demo',
  pool: ['demo'],
  title: '',
};

describe('Desktop 里 DIY 页面工具的说明', () => {
  it('★ 说清是 Electron 窗口不是 Chrome 标签，并给一条能照做的下一步', () => {
    const result = pageGateOf({
      ...base,
      options: { requirePact: false },
      handshake: { ok: false, bound: false, page: blank, reason: '' },
    });

    expect(result.verdict).toBe('refuse');
    if (result.verdict !== 'refuse') throw new Error('expected refuse');
    expect(result.code).toBe('desktop');
    expect(result.text).toContain('dsh-app://app/');
    expect(result.text).toContain('Chrome');
    expect(result.text).toContain('about:blank');
    expect(result.text).toContain('页面调试');
    expect(result.text).toContain('read=<地址>');
    expect(result.text).toContain('_record_*');
    expect(result.text).toContain('diy_status');
  });

  it('没有绑到页时也不硬编一个 URL', () => {
    const result = pageGateOf(base);

    expect(result.verdict).toBe('refuse');
    if (result.verdict !== 'refuse') throw new Error('expected refuse');
    expect(result.code).toBe('desktop');
    expect(result.text).not.toContain('现在绑到的是');
    expect(result.text).toContain('没有可绑定的目标');
  });
});
