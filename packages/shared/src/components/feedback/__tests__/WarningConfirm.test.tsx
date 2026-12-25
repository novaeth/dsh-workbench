import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { WarningConfirm } from '../WarningConfirm.js';

vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Modal: function ModalStub() {
    return null;
  },
  Button: function ButtonStub() {
    return null;
  },
}));

interface AnyElement {
  readonly type: unknown;
  readonly props: Record<string, unknown>;
}

describe('WarningConfirm（免勾选警示确认弹窗）', () => {
  it('★ 走 Modal tone="warning"，只有正文和取消/确认两颗按钮，确认不勾选直接触发 onConfirm', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    const root = WarningConfirm({
      open: true,
      title: '卸载「示例模块」？',
      description: '卸载后会从这台机器移除。',
      cancelLabel: '取消',
      confirmLabel: '卸载',
      onCancel,
      onConfirm,
    }) as unknown as AnyElement;

    expect(root.type).toBe(Modal);
    expect(root.props['open']).toBe(true);
    expect(root.props['className']).toBe('wb-warningConfirmDialog');
    expect(root.props['title']).toBe('卸载「示例模块」？');
    expect(root.props['tone']).toBe('warning');
    expect(root.props['closeLabel']).toBe('取消');

    const body = root.props['children'] as AnyElement;
    expect(body.type).toBe('p');
    expect(body.props['children']).toBe('卸载后会从这台机器移除。');

    const footer = root.props['footer'] as AnyElement[];
    expect(footer).toHaveLength(2);
    expect(footer[0]?.type).toBe(Button);
    expect(footer[0]?.props['children']).toBe('取消');
    expect(footer[1]?.type).toBe(Button);
    expect(footer[1]?.props['children']).toBe('卸载');
    expect(footer[1]?.props['disabled']).toBe(false);

    (footer[1]?.props['onClick'] as () => void)();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();

    (footer[0]?.props['onClick'] as () => void)();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(root.props['onClose']).toBe(onCancel);
  });

  it('★ disabled 只禁用确认按钮；closeLabel 与 description 可省', () => {
    const root = WarningConfirm({
      open: true,
      title: '确认？',
      cancelLabel: '取消',
      confirmLabel: '继续',
      closeLabel: '关闭',
      disabled: true,
      onCancel: () => undefined,
      onConfirm: () => undefined,
    }) as unknown as AnyElement;

    expect(root.props['closeLabel']).toBe('关闭');
    expect(root.props['children']).toBeNull();
    const footer = root.props['footer'] as AnyElement[];
    expect(footer[0]?.props['disabled']).toBeUndefined();
    expect(footer[1]?.props['disabled']).toBe(true);
  });

  it('★ 弹窗比默认 380 宽一点：用 440 上限并收在视口内', () => {
    const css = readFileSync(new URL('../WarningConfirm.css', import.meta.url), 'utf8');
    expect(css).toContain('.wb-warningConfirmDialog {');
    expect(css).toContain('width: min(var(--wb-len-440), 100%);');
  });
});
