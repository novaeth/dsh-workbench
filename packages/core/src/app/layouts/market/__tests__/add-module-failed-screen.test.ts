import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { zh, type Translate } from '@dsh-workbench/shared';
import { AddModuleDialog } from '../add/AddModuleDialog';
import { AddModuleTaskModal } from '../add/AddModuleTaskView';
import type { MarketAddTask } from '../../rightbar/market-state/market-add-task';
import { mockOf, stateOfMock, taskOfMock } from './add-module-states';
import type { AddModuleState } from '../add/use-add-module';

const t = ((key: string, params?: Readonly<Record<string, string>>) => {
  let text = (zh as Record<string, string>)[key] ?? key;
  for (const [name, value] of Object.entries(params ?? {})) text = text.replace(`{${name}}`, value);
  return text;
}) as unknown as Translate;

const holder = vi.hoisted(() => ({
  state: undefined as unknown as AddModuleState,
  task: null as MarketAddTask | null,
}));
const toastSpy = vi.hoisted(() => vi.fn());

vi.mock('../../rightbar/market-state/market-action-runtime', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../rightbar/market-state/market-action-runtime')>();
  return { ...actual, pushMarketToast: toastSpy };
});

vi.mock('../add/use-add-module', () => ({
  useAddModule: () => holder.state,
}));

vi.mock('../add/use-add-task', () => ({
  useAddTask: () => holder.task,
  useAddTaskModule: () => ({ clear: () => undefined }),
}));

vi.mock('../../rightbar/hooks/use-market-snapshot', () => ({
  useMarketJournal: () => ({ phase: 'loading' }),
}));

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
  if (props !== undefined && props.children !== undefined) {
    texts(props.children, out);
    return out;
  }
  const type = (node as { type?: unknown }).type;
  if (typeof type === 'function') {
    texts((type as (input: unknown) => unknown)(props ?? {}), out);
  }
  return out;
}

interface ScreenButton {
  readonly label: string;
  readonly disabled?: boolean;
  readonly onClick: (() => void) | undefined;
}

function buttonsOf(node: unknown, out: ScreenButton[] = []): ScreenButton[] {
  if (
    node === null ||
    node === undefined ||
    typeof node === 'boolean' ||
    typeof node === 'string' ||
    typeof node === 'number'
  ) {
    return out;
  }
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
    buttonsOf((type as (input: unknown) => unknown)(props), out);
  }
  return out;
}

function stateOf(id: string): AddModuleState {
  return stateOfMock({ choices: [] } as unknown as AddModuleState, mockOf(id));
}

function screenOf(
  id: string,
  onClose: () => void,
  over: Partial<AddModuleState> = {},
): { body: string; buttons: ScreenButton[] } {
  const mock = mockOf(id);
  holder.state = { ...stateOfMock({ choices: [] } as unknown as AddModuleState, mock), ...over };
  holder.task = taskOfMock(mock);
  const content = invoke(AddModuleDialog({ t, open: true, onClose, onInstalled: () => undefined }));
  const modal = invoke(content);
  const props = (modal as unknown as { props: { children?: unknown; footer?: unknown } }).props;
  return { body: texts(props.children).join('|'), buttons: buttonsOf(props.footer) };
}

function taskModalBody(input: {
  readonly task: MarketAddTask;
  readonly state: AddModuleState;
}): string {
  const modal = invoke(
    AddModuleTaskModal({ t, task: input.task, state: input.state, onClear: () => undefined, onClose: () => undefined }),
  ) as unknown as { props: { readonly children?: unknown } };
  return texts(modal.props.children).join('|');
}

describe('添加模块：宿主只回了一句话时那一屏（原本正文全空、只剩关闭）', () => {
  it('★ 失败原因画在正文里，失败的那条命令也一并给出来', () => {
    const task = taskOfMock(mockOf('failed-host'));
    const { body } = screenOf('failed-host', () => undefined);

    expect(body).toContain(zh['panels.market.add.failedTitle']);
    expect(body).toContain(task?.failure?.message ?? '');
    expect(body).toContain(zh['panels.market.add.details']);
    expect(body).toContain(task?.failure?.installFailure?.command ?? '');
  });

  it('★ 这一屏给得出下一步：更换安装源 / 重试 / 关闭 都接着真动作', () => {
    const edit = vi.fn();
    const install = vi.fn();
    const onClose = vi.fn();
    const { buttons } = screenOf('failed-host', onClose, { edit, install });
    const labels = buttons.map((one) => one.label);

    expect(labels).toContain(zh['panels.market.add.changeRegistry']);
    expect(labels).toContain(zh['panels.market.add.retry']);
    expect(labels).toContain(zh['panels.market.add.close']);

    const pick = (label: string): ScreenButton | undefined => buttons.find((one) => one.label === label);
    pick(zh['panels.market.add.changeRegistry'])?.onClick?.();
    pick(zh['panels.market.add.retry'])?.onClick?.();
    pick(zh['panels.market.add.close'])?.onClick?.();

    expect(edit).toHaveBeenCalledTimes(1);
    expect(install).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('宿主回了结构化失败（有 change）照旧走原来那一屏，不被新分支抢走', () => {
    const { body } = screenOf('failed-pnpm', () => undefined);

    expect(body).toContain(zh['panels.market.add.failedTitle']);
    expect(body).toContain(zh['panels.market.add.failureGeneric']);
    expect(body).toContain('ERR_PNPM_FETCH_404');
  });

  it('装成了的那一屏照旧说装好了，也不多出重试 / 更换安装源', () => {
    const { body, buttons } = screenOf('done-applied', () => undefined);
    const labels = buttons.map((one) => one.label);

    expect(body).toContain(zh['panels.market.add.tookEffect']);
    expect(labels).not.toContain(zh['panels.market.add.retry']);
    expect(labels).not.toContain(zh['panels.market.add.changeRegistry']);
  });
});

describe('添加模块：安装任务弹窗不显示输入引导语', () => {
  it('★ 安装任务弹窗没有输入提示，输入弹窗保留输入提示', () => {
    const task = taskOfMock(mockOf('installing')) as MarketAddTask;
    const taskDialog = invoke(
      AddModuleTaskModal({ t, task, state: stateOf('installing'), onClear: () => undefined, onClose: () => undefined }),
    ) as unknown as { props: Record<string, unknown> };
    expect(taskDialog.props['description']).toBeUndefined();

    holder.task = null;
    holder.state = stateOf('done-applied');
    const wizardModal = invoke(
      AddModuleDialog({ t, open: true, onClose: () => undefined, onInstalled: () => undefined }),
    );
    const wizardDialog = invoke(wizardModal) as unknown as { props: Record<string, unknown> };
    expect(wizardDialog.props['description']).toBe(
      zh['panels.market.add.description'].replace('{plugin}', '插件'),
    );
  });
});

describe('添加模块：安装中可以切到后台', () => {
  it('★ 点后台运行只关弹窗，不发取消；任务留给页头「后台任务」', () => {
    const onClose = vi.fn();
    const cancelInstall = vi.fn();
    toastSpy.mockClear();
    const task = {
      requestId: 'r1',
      spec: '@p/widgets',
      name: 'ArgoCD',
      phase: 'installing',
      since: 1,
      outcome: null,
      failure: null,
      actionFailure: null,
      late: null,
    } as unknown as MarketAddTask;
    const state = { cancelling: false, cancelInstall } as unknown as AddModuleState;
    const modal = invoke(AddModuleTaskModal({ t, task, state, onClear: () => undefined, onClose })) as unknown as {
      props: { readonly onClose: () => void; readonly footer?: unknown };
    };

    modal.props.onClose();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(toastSpy).toHaveBeenCalledWith(
      zh['panels.market.add.backgroundToast'].replace('{name}', 'ArgoCD'),
      'progress',
    );

    const close = buttonsOf(modal.props.footer).find(
      (one) => one.label === zh['panels.market.add.background'],
    );
    expect(close).toBeDefined();
    close?.onClick?.();
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(toastSpy).toHaveBeenCalledTimes(2);
    expect(cancelInstall).not.toHaveBeenCalled();
  });
});

describe('添加模块：失败屏的详情', () => {
  const idleState = { cancelling: false, cancelInstall: () => undefined } as unknown as AddModuleState;

  function bodyOf(task: MarketAddTask): string {
    return taskModalBody({ task, state: idleState });
  }

  it('★ 失败屏画的是「命令 + 原始输出」，不是只有命令', () => {
    const body = bodyOf({
      requestId: 'r2',
      spec: '@p/mod',
      phase: 'failed',
      since: 1,
      outcome: null,
      failure: {
        message: '操作失败：命令失败（退出码 1）。',
        installFailure: {
          kind: 'unknown',
          command: 'pnpm add @p/mod',
          exitCode: 1,
          output: 'ERR_PNPM_FETCH_401 GET https://r/x: Unauthorized',
          current: { uid: 0, gid: 0 },
          fix: { kind: 'handoff' },
        },
      },
      late: null,
    } as unknown as MarketAddTask);

    expect(body).toContain('pnpm add @p/mod');
    expect(body).toContain('ERR_PNPM_FETCH_401');
  });

  it('★ 没有结构化失败时，宿主的 detail 也画出来', () => {
    const body = bodyOf({
      requestId: 'r3',
      spec: '@p/mod',
      phase: 'failed',
      since: 1,
      outcome: null,
      failure: { message: '操作失败：一句话。', detail: '宿主原文：ERR_X 这一行只在 detail 里' },
      late: null,
    } as unknown as MarketAddTask);

    expect(body).toContain('宿主原文：ERR_X 这一行只在 detail 里');
  });
});

describe('添加模块：安装任务落定后不回到「正在检查」', () => {
  it('★ 取消安装的任务仍显示「已取消」结果屏', () => {
    const cancelled = stateOf('cancelled');
    holder.state = { ...cancelled, phase: 'inspecting', requestId: 'r-cancel' } as AddModuleState;
    holder.task = {
      requestId: 'r-cancel',
      spec: cancelled.spec,
      phase: 'settled',
      since: 1,
      outcome: taskOfMock(mockOf('cancelled'))?.outcome ?? null,
      failure: null,
      actionFailure: null,
      late: null,
    } as unknown as MarketAddTask;

    const content = invoke(
      AddModuleDialog({
        t,
        open: true,
        onClose: () => undefined,
        onInstalled: () => undefined,
        preset: { spec: cancelled.spec },
      }),
    );
    const modal = invoke(content);
    const props = (modal as unknown as { props: { children?: unknown } }).props;
    const body = texts(props.children).join('|');

    expect(body).toContain(zh['panels.market.add.cancelledTitle']);
    expect(body).not.toContain(zh['panels.market.add.checking']);
    holder.task = null;
  });
});

describe('添加模块：取消安装失败留在任务视图里', () => {
  const failure = zh['panels.market.failed'].replace('{reason}', 'cannot cancel');
  const task = {
    requestId: 'r-cancel',
    spec: '@p/widgets',
    phase: 'installing',
    since: 1,
    outcome: null,
    failure: null,
    actionFailure: { message: failure },
    late: null,
  } as unknown as MarketAddTask;

  it('★ 取消失败原因出现在安装中任务视图，任务仍停在安装中', () => {
    const state = { cancelling: false, cancelInstall: () => undefined } as unknown as AddModuleState;
    const modal = invoke(
      AddModuleTaskModal({ t, task, state, onClear: () => undefined, onClose: () => undefined }),
    ) as unknown as { readonly props: { readonly children?: unknown } };
    const body = renderToStaticMarkup(createElement('div', null, modal.props.children as ReactElement));

    expect(body).toContain(failure);
    expect(body).toContain(zh['panels.market.add.installingTitle']);
  });

  it('★ 取消失败后取消按钮可再次点击并接着重试', () => {
    const cancelInstall = vi.fn();
    const state = { cancelling: false, cancelInstall } as unknown as AddModuleState;
    const modal = invoke(
      AddModuleTaskModal({ t, task, state, onClear: () => undefined, onClose: () => undefined }),
    ) as unknown as { readonly props: { readonly footer?: unknown } };
    const cancel = buttonsOf(modal.props.footer).find(
      (one) => one.label === zh['panels.market.add.cancel'],
    );

    expect(cancel).toBeDefined();
    expect(cancel?.disabled).toBe(false);
    cancel?.onClick?.();
    expect(cancelInstall).toHaveBeenCalledWith('r-cancel');
  });
});

describe('添加模块：移除失败留在任务视图里', () => {
  it('★ 移除请求 reject 后，落定任务视图显示失败且移除按钮恢复可点', () => {
    const done = mockOf('not-a-module');
    const failure = zh['panels.market.failed'].replace('{reason}', 'remove failed');
    const state = { cancelling: false, removing: false, retryingDeps: false, removeIt: vi.fn() } as unknown as AddModuleState;
    const task = {
      requestId: 'r-remove',
      spec: done.spec,
      phase: 'settled',
      since: 1,
      outcome: done.outcome,
      failure: null,
      actionFailure: { message: failure },
      late: null,
    } as unknown as MarketAddTask;
    const modal = invoke(
      AddModuleTaskModal({ t, task, state, onClear: () => undefined, onClose: () => undefined }),
    ) as unknown as { readonly props: { readonly children?: unknown; readonly footer?: unknown } };
    const body = texts(modal.props.children).join('|');

    expect(body).toContain(failure);
    const remove = buttonsOf(modal.props.footer).find(
      (one) => one.label === zh['panels.market.add.remove'],
    );
    expect(remove).toBeDefined();
    expect(remove?.disabled).toBe(false);
  });
});
