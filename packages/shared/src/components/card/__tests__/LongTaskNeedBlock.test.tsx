import { beforeEach, describe, expect, it, vi } from 'vitest';

const rt = vi.hoisted(() => ({
  slots: [] as unknown[],
  cursor: 0,
}));

vi.mock('../../../lib/react.js', () => ({
  h: (type: unknown, props: unknown, ...children: unknown[]) => {
    const next: Record<string, unknown> = { ...((props as Record<string, unknown> | null) ?? {}) };
    if (children.length === 1) next['children'] = children[0];
    else if (children.length > 1) next['children'] = children;
    return { type, props: next };
  },
  useState: (initial: unknown): [unknown, (next: unknown) => void] => {
    const index = rt.cursor++;
    if (!(index in rt.slots)) {
      rt.slots[index] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
    }
    const set = (next: unknown): void => {
      rt.slots[index] =
        typeof next === 'function' ? (next as (current: unknown) => unknown)(rt.slots[index]) : next;
    };
    return [rt.slots[index], set];
  },
}));

vi.mock('../long-task/LongTaskInterventionActions.js', () => ({
  LongTaskInterventionActions: () => null,
}));

import {
  LongTaskNeedBlock,
  type LongTaskNeedBlockProps,
} from '../long-task/LongTaskNeedBlock.js';
import type { LongTaskRowIntervention } from '../long-task/LongTaskInterventionActions.js';
import styles from '../long-task/LongTaskNeedBlock.module.css';

interface AnyElement {
  readonly type: unknown;
  readonly props: Record<string, unknown>;
  readonly children: unknown[];
}

interface Rendered {
  readonly type: unknown;
  readonly props: Record<string, unknown>;
  readonly children: unknown[];
}

function asElement(value: unknown): AnyElement {
  if (Array.isArray(value)) return asElement(value[0]);
  const element = value as { type: unknown; props?: Record<string, unknown>; children?: unknown[] };
  const children = element.children ?? element.props?.['children'];
  const list = children === undefined ? [] : Array.isArray(children) ? (children as unknown[]) : [children];
  return { type: element.type, props: element.props ?? {}, children: list };
}

function flatten(value: unknown): AnyElement[] {
  if (value === null || value === undefined || typeof value !== 'object') return [];
  if (Array.isArray(value)) return value.flatMap(flatten);
  if (!('type' in value)) return [];
  const element = asElement(value);
  return [element, ...element.children.flatMap(flatten)];
}

function render(props: LongTaskNeedBlockProps): Rendered {
  rt.cursor = 0;
  return LongTaskNeedBlock(props) as unknown as Rendered;
}

function textOf(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(textOf).join('');
  if (value === null || value === undefined || typeof value !== 'object') return '';
  const element = asElement(value);
  return textOf(element.children);
}

function inputOf(root: Rendered, label: string): AnyElement {
  const field = flatten(root).find(
    (node) => node.type === 'label' && textOf(node.children).startsWith(label),
  );
  const input = field === undefined ? undefined : flatten(field).find((node) => node.type === 'input');
  if (input === undefined) throw new Error(`没有字段 ${label}`);
  return input;
}

const FIELDS = [
  { key: 'token', label: '一次性令牌', required: true },
  { key: 'password', label: '口令', kind: 'secret' as const, required: true },
];

beforeEach(() => {
  rt.slots = [];
  rt.cursor = 0;
});

describe('长任务干预块', () => {
  it('★ 行变体紧凑并强调首动作；卡片变体不强调，根与提交脚带阶段锚点', () => {
    const onSubmit = vi.fn();
    const intervention: LongTaskRowIntervention = {
      title: '需要你登录发布台',
      hint: '登录后点「我已处理」',
      actions: [{ key: 'a', label: '打开登录页', kind: 'open-url', primary: true, onPress: () => undefined }],
      fields: FIELDS,
      submit: { label: '交回执', onSubmit },
      failed: '上次没送出去',
    };
    const row = render({ intervention });
    expect(row.type).toBe('section');
    expect(row.props['className']).toBe(`${styles.block} ${styles.row}`);
    expect(row.props['aria-label']).toBe('需要你登录发布台');
    expect(textOf(row)).toContain('需要你登录发布台');
    expect(textOf(row)).toContain('登录后点「我已处理」');
    expect(textOf(row)).toContain('上次没送出去');
    const actions = flatten(row).find((node) => Array.isArray(node.props['actions']));
    expect(actions?.props['emphasize']).toBe(true);
    expect(actions?.props['actions']).toHaveLength(1);

    const card = render({ intervention, variant: 'card', slotId: 'login', emptyHint: '兜底' });
    expect(card.props['className']).toBe(`${styles.block} ${styles.card}`);
    expect(card.props['data-need-slot']).toBe('login');
    const cardActions = flatten(card).find((node) => Array.isArray(node.props['actions']));
    expect(cardActions?.props['emphasize']).toBe(false);
    const foot = flatten(card).find((node) => node.props['data-need-submit'] === 'login');
    expect(foot).toBeDefined();
  });

  it('★★ 必填没填交不出去；填齐后按完整字段集提交，secret 用新口令密码框', () => {
    const onSubmit = vi.fn();
    const intervention: LongTaskRowIntervention = {
      title: '需要你登录发布台',
      fields: FIELDS,
      submit: { label: '交回执', onSubmit },
    };
    let root = render({ intervention });
    const form = flatten(root).find((node) => node.type === 'form');
    if (form === undefined) throw new Error('没有表单');
    const preventDefault = vi.fn();
    const submitHandler = form.props['onSubmit'] as (event: unknown) => void;
    submitHandler({ preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();

    const buttonOf = (tree: Rendered): AnyElement => {
      const button = flatten(tree).find((node) => node.props['type'] === 'submit');
      if (button === undefined) throw new Error('没有提交钮');
      return button;
    };
    expect(buttonOf(root).props).toMatchObject({
      size: 'sm',
      variant: 'primary',
      disabled: true,
    });

    const text = inputOf(root, '一次性令牌');
    expect(text.props).toMatchObject({
      type: 'text',
      autoComplete: 'off',
      spellCheck: false,
      'aria-required': true,
    });
    const secret = inputOf(root, '口令');
    expect(secret.props).toMatchObject({
      type: 'password',
      autoComplete: 'new-password',
      spellCheck: false,
      'aria-required': true,
    });

    (text.props['onChange'] as (event: unknown) => void)({ currentTarget: { value: 'tok-1' } });
    root = render({ intervention });
    expect(buttonOf(root).props['disabled']).toBe(true);

    const nextSecret = inputOf(root, '口令');
    (nextSecret.props['onChange'] as (event: unknown) => void)({
      currentTarget: { value: 'p@ss' },
    });
    root = render({ intervention });
    expect(buttonOf(root).props['disabled']).toBe(false);

    const nextForm = flatten(root).find((node) => node.type === 'form');
    if (nextForm === undefined) throw new Error('没有表单');
    (nextForm.props['onSubmit'] as (event: unknown) => void)({ preventDefault: () => undefined });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({ token: 'tok-1', password: 'p@ss' });
  });

  it('★ 提交中禁用且不提交；没有字段或没有 submit 就不画表单', () => {
    const onSubmit = vi.fn();
    let root = render({
      intervention: {
        title: '稍后重试',
        fields: [{ key: 'note', label: '备注' }],
        submit: { label: '交回执', busy: true, onSubmit },
      },
    });
    const form = flatten(root).find((node) => node.type === 'form');
    if (form === undefined) throw new Error('没有表单');
    (form.props['onSubmit'] as (event: unknown) => void)({ preventDefault: () => undefined });
    expect(onSubmit).not.toHaveBeenCalled();
    const button = flatten(root).find((node) => node.props['type'] === 'submit');
    expect(button?.props['disabled']).toBe(true);

    root = render({
      intervention: { title: '只是告知', fields: [{ key: 'note', label: '备注' }] },
    });
    expect(flatten(root).some((node) => node.type === 'form')).toBe(false);

    root = render({
      intervention: { title: '只是告知', submit: { label: '交回执', onSubmit } },
    });
    expect(flatten(root).some((node) => node.type === 'form')).toBe(false);
  });

  it('★★ 裸干预（只有标题）才补兜底句；有内容时不补，空的失败行不画', () => {
    const bare = render({
      intervention: { title: '确认是否继续' },
      emptyHint: '任务无法继续，请到会话里问问，或等它自己继续。',
    });
    const bareNode = flatten(bare).find((node) => node.props['data-need-bare'] !== undefined);
    expect(bareNode).toBeDefined();
    expect(textOf(bareNode)).toBe('任务无法继续，请到会话里问问，或等它自己继续。');

    const withHint = render({
      intervention: { title: '确认是否继续', hint: '登录后点「我已处理」' },
      emptyHint: '兜底不该出现',
    });
    expect(flatten(withHint).some((node) => node.props['data-need-bare'] !== undefined)).toBe(false);
    expect(textOf(withHint)).toContain('登录后点「我已处理」');
    expect(textOf(withHint)).not.toContain('兜底不该出现');

    const withActions = render({
      intervention: {
        title: '确认是否继续',
        actions: [{ key: 'a', label: '打开', kind: 'copy', onPress: () => undefined }],
      },
      emptyHint: '兜底不该出现',
    });
    expect(flatten(withActions).some((node) => node.props['data-need-bare'] !== undefined)).toBe(false);

    const emptyFailed = render({
      intervention: { title: '确认是否继续', failed: '' },
    });
    expect(flatten(emptyFailed).some((node) => textOf(node) === '')).toBeTruthy();
    expect(flatten(emptyFailed).filter((node) => node.type === 'p')).toHaveLength(1);
  });
});
