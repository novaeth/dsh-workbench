import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { zh, type Translate } from '@dsh-workbench/shared';
import { AddModuleDialog } from '../add/AddModuleDialog';
import { AddModuleForm } from '../add/AddModuleForm';
import type { AddModuleState } from '../add/use-add-module';

const t = ((key: string, params?: Readonly<Record<string, string>>) => {
  let text = (zh as Record<string, string>)[key] ?? key;
  for (const [name, value] of Object.entries(params ?? {})) text = text.replace('{' + name + '}', value);
  return text;
}) as unknown as Translate;

const holder = vi.hoisted(() => ({
  state: undefined as unknown as AddModuleState,
  options: undefined as unknown,
}));

vi.mock('../add/use-add-module', () => ({
  useAddModule: (options: unknown) => {
    holder.options = options;
    return holder.state;
  },
}));

vi.mock('../add/use-add-task', () => ({ useAddTask: () => null }));

interface ComponentElement {
  readonly type: (props: Record<string, unknown>) => unknown;
  readonly props: Record<string, unknown>;
}

function invoke(node: unknown): unknown {
  const element = node as unknown as ComponentElement;
  return element.type(element.props);
}

function texts(node: unknown, out: string[] = []): string[] {
  if (node === null || node === undefined || typeof node === 'boolean') return out;
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node));
    return out;
  }
  if (Array.isArray(node)) {
    for (const item of node) texts(item, out);
    return out;
  }
  const props = (node as { props?: { children?: unknown } }).props;
  if (props !== undefined) texts(props.children, out);
  return out;
}

interface ScreenButton {
  readonly label: string;
  readonly disabled: boolean;
  readonly onClick: (() => void) | undefined;
}

function buttonsOf(node: unknown, out: ScreenButton[] = []): ScreenButton[] {
  if (node === null || node === undefined || typeof node === 'boolean') return out;
  if (typeof node === 'string' || typeof node === 'number') return out;
  if (Array.isArray(node)) {
    for (const item of node) buttonsOf(item, out);
    return out;
  }
  const props = (node as { props?: Record<string, unknown> }).props;
  if (props === undefined) return out;
  const onClick = props['onClick'];
  if (typeof onClick === 'function') {
    out.push({
      label: texts(props['children']).join('|'),
      disabled: props['disabled'] === true,
      onClick: onClick as () => void,
    });
  }
  if (props['children'] !== undefined) {
    buttonsOf(props['children'], out);
    return out;
  }
  const type = (node as { type?: unknown }).type;
  if (typeof type === 'function') {
    buttonsOf((type as (input: Record<string, unknown>) => unknown)(props), out);
  }
  return out;
}

const frozen = (): void => undefined;

function stateOf(over: Partial<AddModuleState>): AddModuleState {
  return {
    spec: '@dsh-workbench/module-hello',
    choice: { kind: 'default', value: '' },
    custom: '',
    registryOpen: false,
    guideOpen: false,
    phase: 'idle',
    choices: [],
    problem: null,
    preview: null,
    outcome: null,
    failure: null,
    installFailure: null,
    requestId: null,
    removing: false,
    cancelling: false,
    retryingDeps: false,
    failureBuilds: [],
    builds: [],
    setSpec: frozen,
    setChoice: frozen,
    setCustom: frozen,
    toggleRegistry: frozen,
    closeRegistry: frozen,
    toggleGuide: frozen,
    check: frozen,
    edit: frozen,
    install: frozen,
    cancelInstall: frozen,
    retryDeps: frozen,
    removeIt: frozen,
    ...over,
  };
}

function footerOf(state: AddModuleState): ScreenButton[] {
  holder.state = state;
  const content = invoke(AddModuleDialog({ t, open: true, onClose: () => undefined, onInstalled: () => undefined }));
  const modal = invoke(content);
  const props = (modal as unknown as { props: { footer?: unknown } }).props;
  return buttonsOf(props.footer);
}

describe('添加模块：识别超时之后那一屏（原本永久「正在检查…」）', () => {
  it('★ 超时文案出现在正文里', () => {
    const state = stateOf({ phase: 'idle', failure: zh['panels.market.add.inspectTimeout'] });
    const body = renderToStaticMarkup(h(AddModuleForm, { t, state }));

    expect(body).toContain(zh['panels.market.add.inspectTimeout']);
  });

  it('★ 失败后主按钮变成可点的「重试」，点了就重新检查', () => {
    const check = vi.fn();
    const buttons = footerOf(stateOf({ phase: 'idle', failure: zh['panels.market.add.inspectTimeout'], check }));
    const retry = buttons.find((one) => one.label === zh['panels.market.add.retry']);

    expect(retry).toBeDefined();
    expect(retry?.disabled).toBe(false);
    retry?.onClick?.();
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('★ 超时与网络失败文案都由浮层传进 hook（不靠 hook 自己编字）', () => {
    footerOf(stateOf({ phase: 'idle', failure: null }));

    const options = holder.options as {
      inspectTimeoutText?: string;
      inspectFailedText?: string;
    };
    expect(options.inspectTimeoutText).toBe(zh['panels.market.add.inspectTimeout']);
    expect(options.inspectFailedText).toBe(zh['panels.market.checkFailed']);
  });

  it('没有失败时主按钮照旧是「安装」，不多出「重试」', () => {
    const labels = footerOf(stateOf({ phase: 'idle', failure: null })).map((one) => one.label);

    expect(labels).toContain(zh['panels.market.add.run']);
    expect(labels).not.toContain(zh['panels.market.add.retry']);
  });
});
