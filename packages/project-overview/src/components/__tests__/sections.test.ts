import { describe, expect, it, vi } from 'vitest';

vi.mock('@dsh-workbench/core/client', () => ({
  kit: {
    components: {
      Field: () => null,
      Note: () => null,
      Row: () => null,
      Rows: () => null,
      SelectField: () => null,
      TextField: () => null,
    },
    lib: {
      relativeTimeAgo: () => '刚刚',
    },
  },
}));

vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Button: () => null,
}));

import { NotesSection } from '../NotesSection';
import { PrefsSection } from '../PrefsSection';

function elementPropsOf(value: unknown, out: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (Array.isArray(value)) {
    for (const one of value) elementPropsOf(one, out);
    return out;
  }
  if (value === null || typeof value !== 'object') return out;
  const record = value as Record<string, unknown>;
  if ('type' in record && record['props'] !== null && typeof record['props'] === 'object') {
    const props = record['props'] as Record<string, unknown>;
    out.push(props);
    elementPropsOf(props['children'], out);
  }
  return out;
}

const t = (key: string): string => key;

describe('PrefsSection', () => {
  it('把下拉选项的变化换回数字并交给上层', () => {
    const onChange = vi.fn();
    const tree = PrefsSection({ path: '/p', t, limit: 5, busy: false, failed: null, onChange });
    const select = elementPropsOf(tree).find((props) => typeof props['onChange'] === 'function' && 'options' in props);
    (select?.['onChange'] as (value: string) => void)('20');
    expect(onChange).toHaveBeenCalledWith(20);
    expect((select?.['options'] as readonly { value: string }[]).map((one) => one.value)).toContain('5');
  });

  it('当前值不在预设档位里时补进选项并按数值排好', () => {
    const tree = PrefsSection({ path: '', t, limit: 7, busy: true, failed: '写偏好失败', onChange: () => {} });
    const select = elementPropsOf(tree).find((props) => 'options' in props);
    const values = (select?.['options'] as readonly { value: string }[]).map((one) => Number(one.value));
    expect(values).toContain(7);
    expect(values).toEqual([...values].sort((a, b) => a - b));
    expect(select?.['disabled']).toBe(true);
  });
});

describe('NotesSection', () => {
  it('输入与保存按钮各接回自己的回调', () => {
    const onDraft = vi.fn();
    const send = vi.fn(async () => ({ ok: true }));
    const tree = NotesSection({
      path: '/p',
      className: 'block',
      lineClassName: 'line',
      t,
      notes: [],
      draft: '待保存',
      onDraft,
      write: { busy: false, failed: null, send },
    });
    const fields = elementPropsOf(tree);
    const input = fields.find((props) => props['value'] === '待保存');
    (input?.['onChange'] as (event: { target: { value: string } }) => void)({ target: { value: '改过了' } });
    expect(onDraft).toHaveBeenCalledWith('改过了');
    const button = fields.find((props) => props['variant'] === 'ghost' && typeof props['onClick'] === 'function');
    (button?.['onClick'] as () => void)();
    expect(send).toHaveBeenCalledWith('待保存');
  });

  it('有笔记时逐条列出，失败文案也画出来', () => {
    const tree = NotesSection({
      path: '/p',
      className: 'block',
      lineClassName: 'line',
      t,
      notes: [{ id: 'n1', text: '第一条', at: '2026-01-02T03:04:05.000Z' }],
      draft: '',
      onDraft: () => {},
      write: { busy: true, failed: '没写成', send: async () => ({ ok: false }) },
    });
    const fields = elementPropsOf(tree);
    expect(fields.some((props) => props['label'] === '第一条')).toBe(true);
    expect(fields.some((props) => props['children'] === '没写成')).toBe(true);
  });
});
