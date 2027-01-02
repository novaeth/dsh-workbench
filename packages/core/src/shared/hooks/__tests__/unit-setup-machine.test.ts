import { flushTicks } from '@dsh-workbench/shared/testing';
import { describe, expect, it, vi } from 'vitest';
import type { SetupSnapshot, SetupStep, SetupWriteResult } from '@dsh-workbench/shared';
import { createUnitSetupMachine } from '../unit/unit-setup-machine';
import type { UseUnitSetupOptions } from '../unit/use-unit-setup';
function step(id: string, extra: Partial<SetupStep> = {}): SetupStep {
  return { id, title: id, render: () => null, ...extra };
}

function snapshot(configured: boolean, values: Record<string, unknown> = {}): SetupSnapshot {
  return { configured, values };
}

function options(extra: Partial<UseUnitSetupOptions> = {}): UseUnitSetupOptions {
  return {
    steps: [step('identity'), step('envs')],
    read: async () => snapshot(false),
    ...extra,
  };
}

describe('单元设置状态机', () => {
  it('没有 read 时直接进 needs-setup，起点取第一步与初始值', () => {
    const setup = createUnitSetupMachine(options({ read: undefined, initialValues: { env: '7' }, steps: [step('env')] }));
    expect(setup.snapshot().phase).toBe('needs-setup');
    expect(setup.snapshot().stepId).toBe('env');
    expect(setup.snapshot().values['env']).toBe('7');
  });

  it('初始值只浅拷贝一次，读回来的值整体替换', async () => {
    const initialValues: Record<string, unknown> = { name: '旧' };
    const setup = createUnitSetupMachine(
      options({ read: async () => snapshot(false, { env: '7' }), initialValues }),
    );
    initialValues['name'] = '改过';
    expect(setup.snapshot().values['name']).toBe('旧');
    setup.start();
    await flushTicks(8);
    expect(setup.snapshot().values).toEqual({ env: '7' });
  });

  it('已配置：直接 ready，并回调一次', async () => {
    const onReady = vi.fn();
    const setup = createUnitSetupMachine(
      options({ read: async () => snapshot(true, { name: '工作台' }), onReady }),
    );
    setup.start();
    await flushTicks(8);
    expect(setup.snapshot().phase).toBe('ready');
    expect(setup.snapshot().values['name']).toBe('工作台');
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('未配置：落到 needs-setup，第一步与 initialStep 就位', async () => {
    const setup = createUnitSetupMachine(
      options({ read: async () => snapshot(false, { name: '工作台' }), initialStep: () => 'envs' }),
    );
    setup.start();
    await flushTicks(8);
    expect(setup.snapshot().phase).toBe('needs-setup');
    expect(setup.snapshot().stepId).toBe('envs');
    expect(setup.snapshot().values['name']).toBe('工作台');
  });

  it('读失败：相位 blocked，错误原文留着', async () => {
    const setup = createUnitSetupMachine(
      options({
        read: async () => {
          throw new Error('宿主没响应');
        },
      }),
    );
    setup.start();
    await flushTicks(8);
    expect(setup.snapshot().phase).toBe('blocked');
    expect(setup.snapshot().error).toBe('宿主没响应');
  });

  it('retry 没有 read 时什么也不做', async () => {
    const setup = createUnitSetupMachine(options({ read: undefined }));
    setup.start();
    setup.retry();
    await flushTicks(8);
    expect(setup.snapshot().phase).toBe('needs-setup');
  });

  it('旧读结果按 ticket 丢弃，新读的结果留下', async () => {
    const resolves: Array<(value: SetupSnapshot) => void> = [];
    const onReady = vi.fn();
    const setup = createUnitSetupMachine(
      options({
        read: () =>
          new Promise<SetupSnapshot>((resolve) => {
            resolves.push(resolve);
          }),
        onReady,
      }),
    );
    setup.start();
    await flushTicks(8);
    setup.retry();
    await flushTicks(8);
    resolves[1]?.(snapshot(false, { name: '新' }));
    await flushTicks(8);
    resolves[0]?.(snapshot(true, { name: '旧' }));
    await flushTicks(8);
    expect(setup.snapshot().phase).toBe('needs-setup');
    expect(setup.snapshot().values['name']).toBe('新');
    expect(onReady).not.toHaveBeenCalled();
  });

  it('旧读失败也不影响新读的结果', async () => {
    const resolves: Array<{ resolve: (value: SetupSnapshot) => void; reject: (reason: unknown) => void }> = [];
    const setup = createUnitSetupMachine(
      options({
        read: () =>
          new Promise<SetupSnapshot>((resolve, reject) => {
            resolves.push({ resolve, reject });
          }),
      }),
    );
    setup.start();
    await flushTicks(8);
    setup.retry();
    await flushTicks(8);
    resolves[1]?.resolve(snapshot(false, { name: '新' }));
    await flushTicks(8);
    resolves[0]?.reject(new Error('旧读失败'));
    await flushTicks(8);
    expect(setup.snapshot().phase).toBe('needs-setup');
    expect(setup.snapshot().error).toBeNull();
  });

  it('下一步：先存本步，再落到下一步', async () => {
    const submit = vi.fn(async () => ({ ok: true }) as const);
    const setup = createUnitSetupMachine(
      options({ steps: [step('identity', { submit }), step('envs')] }),
    );
    setup.start();
    await flushTicks(8);
    setup.next();
    await flushTicks(8);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith({});
    expect(setup.snapshot().stepId).toBe('envs');
    expect(setup.snapshot().busy).toBe(false);
    expect(setup.snapshot().error).toBeNull();
  });

  it('本步存失败：留在原地，把原因说清楚', async () => {
    const setup = createUnitSetupMachine(
      options({
        steps: [step('identity', { submit: async () => ({ ok: false, message: '名字冲突' }) }), step('envs')],
      }),
    );
    setup.start();
    await flushTicks(8);
    setup.next();
    await flushTicks(8);
    expect(setup.snapshot().stepId).toBe('identity');
    expect(setup.snapshot().error).toBe('名字冲突');
    expect(setup.snapshot().busy).toBe(false);
  });

  it('最后一步走完：相位到 ready', async () => {
    const setup = createUnitSetupMachine(options({ steps: [step('identity', { next: () => null })] }));
    setup.start();
    await flushTicks(8);
    setup.next();
    await flushTicks(8);
    expect(setup.snapshot().phase).toBe('ready');
  });

  it('不让走就不走：canLeave 为假时 next 不动', async () => {
    const submit = vi.fn(async () => ({ ok: true }) as const);
    const setup = createUnitSetupMachine(
      options({ steps: [step('identity', { canLeave: () => false, submit }), step('envs')] }),
    );
    setup.start();
    await flushTicks(8);
    setup.next();
    await flushTicks(8);
    expect(submit).not.toHaveBeenCalled();
    expect(setup.snapshot().stepId).toBe('identity');
  });

  it('往回走：第二步能回第一步，第一步不能再回', async () => {
    const steps = [step('identity'), step('envs')];
    const setup = createUnitSetupMachine(options({ steps, initialStep: () => 'envs' }));
    setup.start();
    await flushTicks(8);
    expect(setup.snapshot().stepId).toBe('envs');
    setup.back();
    expect(setup.snapshot().stepId).toBe('identity');
    setup.back();
    expect(setup.snapshot().stepId).toBe('identity');
  });

  it('后退不看 busy', async () => {
    const resolves: Array<(value: SetupWriteResult) => void> = [];
    const setup = createUnitSetupMachine(
      options({
        initialStep: () => 'envs',
        steps: [
          step('identity'),
          step('envs', {
            submit: () =>
              new Promise<SetupWriteResult>((resolve) => {
                resolves.push(resolve);
              }),
          }),
        ],
      }),
    );
    setup.start();
    await flushTicks(8);
    setup.next();
    await flushTicks(8);
    expect(setup.snapshot().busy).toBe(true);
    setup.back();
    expect(setup.snapshot().stepId).toBe('identity');
    resolves[0]?.({ ok: true });
    await flushTicks(8);
  });

  it('编辑模式存全量：写成功到 ready，并回调 onSaved', async () => {
    const write = vi.fn(async () => ({ ok: true }) as const);
    const onSaved = vi.fn();
    const setup = createUnitSetupMachine(
      options({ read: async () => snapshot(true, { name: 'x' }), write, onSaved }),
    );
    setup.start();
    await flushTicks(8);
    setup.saveAll();
    await flushTicks(8);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith({ name: 'x' });
    expect(setup.snapshot().phase).toBe('ready');
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('存全量失败：相位不动，错误留着', async () => {
    const setup = createUnitSetupMachine(
      options({
        read: async () => snapshot(true, {}),
        write: async () => ({ ok: false, message: '写不进去' }),
      }),
    );
    setup.start();
    await flushTicks(8);
    setup.saveAll();
    await flushTicks(8);
    expect(setup.snapshot().phase).toBe('ready');
    expect(setup.snapshot().error).toBe('写不进去');
    expect(setup.snapshot().busy).toBe(false);
  });

  it('view 从状态机当前状态派生出相位、步骤、canLeave 与 canBack', async () => {
    const steps = [step('identity', { canLeave: () => false }), step('envs')];
    const setup = createUnitSetupMachine(
      options({ steps, read: async () => snapshot(false), initialStep: () => 'envs' }),
    );
    await setup.start();
    await flushTicks(8);

    expect(setup.view()).toMatchObject({ phase: 'needs-setup', step: steps[1], canLeave: true, canBack: true });
    setup.back();
    expect(setup.view()).toMatchObject({ step: steps[0], canLeave: false, canBack: false });
    setup.next();
    expect(setup.view().step?.id).toBe('identity');
  });

  it('next 用当前状态里的 busy / canLeave / values，连点只提交一次', async () => {
    const submit = vi.fn(async () => ({ ok: true }) as const);
    const steps = [step('identity', { submit }), step('envs')];
    const setup = createUnitSetupMachine(options({ steps, read: undefined, initialValues: { name: '旧' } }));
    setup.setValues({ name: '新' });
    setup.next();
    setup.next();
    await flushTicks(8);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenNthCalledWith(1, { name: '新' });
  });

  it('saveAll 用当前状态里的 busy / values，连点只写一次', async () => {
    const write = vi.fn(async () => ({ ok: true }) as const);
    const steps = [step('identity')];
    const setup = createUnitSetupMachine(
      options({ steps, read: undefined, initialValues: { name: '旧' }, write }),
    );
    setup.setValues({ name: '新' });
    setup.saveAll();
    setup.saveAll();
    await flushTicks(8);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenNthCalledWith(1, { name: '新' });
  });

  it('next 用渲染快照里的 busy / canLeave / values，同一份快照连点会重复提交', async () => {
    const submit = vi.fn(async () => ({ ok: true }) as const);
    const steps = [step('identity', { submit }), step('envs')];
    const setup = createUnitSetupMachine(options({ steps, read: undefined, initialValues: { name: '旧' } }));
    const view = setup.view();
    setup.setValues({ name: '新' });
    setup.next(view);
    setup.next(view);
    await flushTicks(8);
    expect(submit).toHaveBeenCalledTimes(2);
    expect(submit).toHaveBeenNthCalledWith(1, { name: '旧' });
    expect(submit).toHaveBeenNthCalledWith(2, { name: '旧' });
  });

  it('saveAll 用渲染快照里的 busy / values，同一份快照连点会重复写', async () => {
    const write = vi.fn(async () => ({ ok: true }) as const);
    const steps = [step('identity')];
    const setup = createUnitSetupMachine(
      options({ steps, read: undefined, initialValues: { name: '旧' }, write }),
    );
    const view = setup.view();
    setup.setValues({ name: '新' });
    setup.saveAll(view);
    setup.saveAll(view);
    await flushTicks(8);
    expect(write).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenNthCalledWith(1, { name: '旧' });
    expect(write).toHaveBeenNthCalledWith(2, { name: '旧' });
  });

  it('读、回调取最新 props，但不因 props 变化自动重读', async () => {
    const resolves: Array<(value: SetupSnapshot) => void> = [];
    const readA = vi.fn(
      () =>
        new Promise<SetupSnapshot>((resolve) => {
          resolves.push(resolve);
        }),
    );
    const readB = vi.fn(async () => snapshot(false, { name: 'B' }));
    const onReadyA = vi.fn();
    const onReadyB = vi.fn();
    let currentRead = readA;
    let currentOnReady = onReadyA;
    const setup = createUnitSetupMachine({
      steps: [step('identity')],
      get read() {
        return currentRead;
      },
      get onReady() {
        return currentOnReady;
      },
    });
    setup.start();
    await flushTicks(8);
    expect(readA).toHaveBeenCalledTimes(1);
    currentRead = readB;
    currentOnReady = onReadyB;
    await flushTicks(8);
    expect(readB).not.toHaveBeenCalled();
    resolves[0]?.(snapshot(true, { name: 'A' }));
    await flushTicks(8);
    expect(onReadyA).not.toHaveBeenCalled();
    expect(onReadyB).toHaveBeenCalledTimes(1);
    setup.retry();
    await flushTicks(8);
    expect(readB).toHaveBeenCalledTimes(1);
    expect(setup.snapshot().values['name']).toBe('B');
  });

  it('取消订阅不取消读，读完成仍回调，状态照常推进', async () => {
    const resolves: Array<(value: SetupSnapshot) => void> = [];
    const onReady = vi.fn();
    const listener = vi.fn();
    const setup = createUnitSetupMachine(
      options({
        steps: [step('identity')],
        read: () =>
          new Promise<SetupSnapshot>((resolve) => {
            resolves.push(resolve);
          }),
        onReady,
      }),
    );
    const unsubscribe = setup.subscribe(listener);
    unsubscribe();
    setup.start();
    await flushTicks(8);
    resolves[0]?.(snapshot(true));
    await flushTicks(8);
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(setup.snapshot().phase).toBe('ready');
    expect(listener).not.toHaveBeenCalled();
  });

  it('重挂载是两个实例：各自复位并各读一次', async () => {
    const read = vi.fn(async () => snapshot(false, { name: 'x' }));
    const steps = [step('identity')];
    const first = createUnitSetupMachine({ steps, read });
    first.start();
    await flushTicks(8);
    expect(first.snapshot().phase).toBe('needs-setup');
    const second = createUnitSetupMachine({ steps, read });
    expect(second.snapshot().phase).toBe('checking');
    expect(second.snapshot().stepId).toBe('identity');
    second.start();
    await flushTicks(8);
    expect(read).toHaveBeenCalledTimes(2);
    expect(first.snapshot().phase).toBe('needs-setup');
    expect(second.snapshot().phase).toBe('needs-setup');
  });

  it('setValues 直接换掉值', () => {
    const setup = createUnitSetupMachine(options({ read: undefined, initialValues: { name: '旧' } }));
    setup.setValues({ name: '新' });
    expect(setup.snapshot().values).toEqual({ name: '新' });
  });
});
