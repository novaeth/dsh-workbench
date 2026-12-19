import { describe, expect, it, vi } from 'vitest';

interface SetupValues {
  readonly [key: string]: unknown;
}

interface SetupContext {
  readonly values: SetupValues;
  readonly busy: boolean;
  readonly setValues: (next: SetupValues) => void;
}

interface SetupStep {
  readonly id: string;
  readonly title: string;
  readonly render: (ctx: SetupContext) => { readonly props: Record<string, unknown> };
  readonly submit: (values: SetupValues) => Promise<{ readonly ok: boolean; readonly message?: string }>;
}

interface SetupOptions {
  readonly steps: readonly SetupStep[];
  readonly read: () => Promise<{ readonly configured?: boolean; readonly values?: { readonly name?: string } }>;
  readonly onReady: () => void;
}

interface SetupShellProps {
  readonly setup: unknown;
  readonly labels: Record<string, string>;
  readonly renderHome: () => null;
}

interface GetResponse {
  readonly ok: boolean;
  readonly configured?: boolean;
  readonly values?: { readonly name?: string };
  readonly error?: { readonly message: string };
}

interface PostResponse {
  readonly ok: boolean;
  readonly error?: { readonly message: string };
}

const shell = vi.hoisted(() => ({
  setup: undefined as SetupOptions | undefined,
  getResponse: undefined as GetResponse | undefined,
  postResponse: undefined as PostResponse | undefined,
  reads: [] as string[],
  posts: [] as Array<{ readonly route: string; readonly body: unknown }>,
}));

vi.mock('@dsh-workbench/core/client', () => ({
  kit: {
    hooks: {
      useUnitSetup: (options: SetupOptions) => {
        shell.setup = options;
        return { phase: 'ready' };
      },
    },
    components: {
      SetupShell: () => null,
      TextField: () => null,
    },
    api: {
      apiGet: async (route: string) => {
        shell.reads.push(route);
        return shell.getResponse;
      },
      apiPost: async (route: string, body: unknown) => {
        shell.posts.push({ route, body });
        return shell.postResponse;
      },
    },
  },
}));

import { SetupFlow } from '../SetupFlow';

describe('SetupFlow：步骤渲染 / 读取 / 提交', () => {
  it('挂上 SetupShell 并透传标签，onReady 调 onDone', () => {
    const onDone = vi.fn();
    const element = SetupFlow({ t: (key) => key, path: '/tmp/project-overview', onDone });
    const props = element.props as SetupShellProps;
    expect(props.labels['back']).toBe('project-overview.setup.back');
    expect(props.labels['failed']).toBe('project-overview.setup.failed');
    expect(typeof props.renderHome()).toBe('object');
    expect(props.renderHome()).toBeNull();
    expect(shell.setup).toBeDefined();
    shell.setup?.onReady();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('步骤渲染输入框并回写输入值', () => {
    const element = SetupFlow({ t: (key) => key, path: '/tmp/project-overview', onDone: () => {} });
    expect(element).toBeDefined();
    const step = shell.setup?.steps[0];
    expect(step?.id).toBe('name');
    expect(step?.title).toBe('project-overview.setup.title');

    const setValues = vi.fn();
    const empty = step?.render({ values: {}, busy: false, setValues });
    expect(empty?.props['value']).toBe('');
    expect(empty?.props['disabled']).toBe(false);
    const onChange = empty?.props['onChange'] as (event: { readonly target: { readonly value: string } }) => void;
    onChange({ target: { value: 'demo' } });
    expect(setValues).toHaveBeenCalledWith({ name: 'demo' });

    const filled = step?.render({ values: { name: 'ready' }, busy: true, setValues });
    expect(filled?.props['value']).toBe('ready');
    expect(filled?.props['disabled']).toBe(true);
  });

  it('提交成功与失败两种返回', async () => {
    SetupFlow({ t: (key) => key, path: '/tmp/project-overview', onDone: () => {} });
    const step = shell.setup?.steps[0];

    shell.postResponse = { ok: true };
    await expect(step?.submit({ name: 'demo' })).resolves.toEqual({ ok: true });
    expect(shell.posts[0]).toEqual({ route: 'project-overview/setup', body: { path: '/tmp/project-overview', name: 'demo' } });

    shell.postResponse = { ok: false, error: { message: '写不进去' } };
    await expect(step?.submit({})).resolves.toEqual({ ok: false, message: '写不进去' });
    expect(shell.posts[1]?.body).toEqual({ path: '/tmp/project-overview', name: '' });
  });

  it('读取失败与成功都归一成配置值', async () => {
    SetupFlow({ t: (key) => key, path: '/tmp/project-overview', onDone: () => {} });

    shell.getResponse = { ok: false };
    await expect(shell.setup?.read()).resolves.toEqual({ configured: false, values: {} });
    expect(shell.reads[0]).toBe('project-overview/setup');

    shell.getResponse = { ok: true, configured: true, values: { name: 'demo' } };
    await expect(shell.setup?.read()).resolves.toEqual({ configured: true, values: { name: 'demo' } });

    shell.getResponse = { ok: true };
    await expect(shell.setup?.read()).resolves.toEqual({ configured: false, values: { name: '' } });
  });
});