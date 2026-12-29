import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiResponse, CapabilityPayload } from '@dsh-workbench/shared';
import {
  createCapabilityStore,
  type CapabilityApiGet,
  type CapabilityStore,
} from '../runtime/capability-store';

type Answer = ApiResponse<{ units?: CapabilityPayload[] }>;

const payload = (unit: string, detail = ''): CapabilityPayload => ({
  unit,
  status: 'ok',
  needs: [],
  detail,
});

const needOf = (
  kind: 'bin' | 'extension',
  name: string,
  status: 'missing' | 'unchecked',
): CapabilityPayload['needs'][number] => ({
  id: `${kind}:${name}`,
  kind,
  name,
  status,
  detail: '',
});

const ok = (...units: CapabilityPayload[]): Answer => ({ ok: true, units });
const fail = (): Answer => ({ ok: false, error: { code: 'http', message: '宿主返回 HTTP 503' } });

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function scripted(answers: Array<Answer | (() => Promise<Answer>)>): {
  readonly apiGet: CapabilityApiGet;
  readonly calls: Array<{ readonly route: string; readonly query: Record<string, string | number | boolean | undefined> }>;
} {
  const calls: Array<{ readonly route: string; readonly query: Record<string, string | number | boolean | undefined> }> = [];
  const apiGet: CapabilityApiGet = async (route, query = {}) => {
    calls.push({ route, query });
    const next = answers.shift();
    if (next === undefined) throw new Error('没有排到的能力读');
    return typeof next === 'function' ? next() : next;
  };
  return { apiGet, calls };
}

let store: CapabilityStore;

beforeEach(() => {
  vi.useFakeTimers();
  store = createCapabilityStore();
});

afterEach(() => {
  store.reset();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('capability store · 结论与订阅', () => {
  it('初始没有结论，探针是空态', () => {
    expect(store.getSnapshot()).toBeNull();
    expect(store.getProbeSnapshot()).toEqual({ checkedAt: null, checking: false, failed: false });
  });

  it('一次读数落地后所有读者看到同一份结论', async () => {
    const { apiGet, calls } = scripted([ok(payload('demo'))]);
    store = createCapabilityStore({ apiGet });
    const first: unknown[] = [];
    const second: unknown[] = [];
    store.subscribe(() => first.push(store.getSnapshot()));
    store.subscribe(() => second.push(store.getSnapshot()));

    await store.readCapabilities({ mode: 'cache' });

    expect(calls).toEqual([{ route: 'capability', query: {} }]);
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    expect(first[0]).toBe(second[0]);
    expect(first[0]).toEqual({ demo: expect.objectContaining({ unit: 'demo' }) });
  });

  it('退订后不再收到通知', async () => {
    const { apiGet } = scripted([ok(payload('demo'))]);
    store = createCapabilityStore({ apiGet });
    let notified = 0;
    const off = store.subscribe(() => {
      notified += 1;
    });
    off();

    await store.readCapabilities({ mode: 'cache' });

    expect(notified).toBe(0);
  });

  it('没有结论时读到失败：保持 null，探针记失败', async () => {
    const { apiGet } = scripted([fail()]);
    store = createCapabilityStore({ apiGet });

    await store.readCapabilities({ mode: 'cache' });

    expect(store.getSnapshot()).toBeNull();
    expect(store.getProbeSnapshot()).toEqual({ checkedAt: null, checking: false, failed: true });
  });

  it('已有结论时读到失败：旧结论不动', async () => {
    const { apiGet } = scripted([ok(payload('demo', 'old')), fail()]);
    store = createCapabilityStore({ apiGet });
    await store.readCapabilities({ mode: 'cache' });
    const previous = store.getSnapshot();

    await store.readCapabilities({ mode: 'force', silent: true });

    expect(store.getSnapshot()).toBe(previous);
  });

  it('按 unit 丢弃结论：只删掉那一个，其余保留并通知', async () => {
    const { apiGet } = scripted([ok(payload('u'), payload('v'))]);
    store = createCapabilityStore({ apiGet });
    await store.readCapabilities({ mode: 'cache' });
    let notified = 0;
    store.subscribe(() => {
      notified += 1;
    });

    store.dropCapabilityConclusion('u');

    expect(store.getSnapshot()?.['u']).toBeUndefined();
    expect(store.getSnapshot()?.['v']?.unit).toBe('v');
    expect(notified).toBe(1);
  });

  it('按 unit 丢弃不存在的结论不通知', async () => {
    const { apiGet } = scripted([ok(payload('u'))]);
    store = createCapabilityStore({ apiGet });
    await store.readCapabilities({ mode: 'cache' });
    let notified = 0;
    store.subscribe(() => {
      notified += 1;
    });

    store.dropCapabilityConclusion('missing');

    expect(notified).toBe(0);
  });

  it('旧结论在契约不变时盖住 unchecked；契约变了就用新结论', async () => {
    const needs = [needOf('bin', 'opencli', 'missing')];
    const changed = [needOf('extension', 'zhihu', 'unchecked')];
    const { apiGet } = scripted([
      ok({ unit: 'u', status: 'missing', needs }),
      ok({ unit: 'u', status: 'unchecked', needs }),
      ok({ unit: 'u', status: 'unchecked', needs: changed }),
    ]);
    store = createCapabilityStore({ apiGet });

    await store.readCapabilities({ mode: 'cache' });
    await store.readCapabilities({ mode: 'cache' });
    expect(store.getSnapshot()?.['u']?.status).toBe('missing');

    await store.readCapabilities({ mode: 'cache' });
    expect(store.getSnapshot()?.['u']?.status).toBe('unchecked');
  });

  it('need 的身份按 id 比：kind:name 相同但 id 不同也算契约变了', async () => {
    const first = [{ ...needOf('bin', 'opencli', 'missing'), id: 'custom-a' }];
    const second = [{ ...needOf('bin', 'opencli', 'unchecked'), id: 'custom-b' }];
    const { apiGet } = scripted([
      ok({ unit: 'u', status: 'missing', needs: first }),
      ok({ unit: 'u', status: 'unchecked', needs: second }),
    ]);
    store = createCapabilityStore({ apiGet });

    await store.readCapabilities({ mode: 'cache' });
    await store.readCapabilities({ mode: 'cache' });
    expect(store.getSnapshot()?.['u']?.status).toBe('unchecked');
  });
});

describe('capability store · 读取模式', () => {
  it('缓存读不带 force，强探带 force=1', async () => {
    const { apiGet, calls } = scripted([ok(payload('a')), ok(payload('b'))]);
    store = createCapabilityStore({ apiGet });

    await store.readCapabilities({ mode: 'cache' });
    await store.readCapabilities({ mode: 'force' });

    expect(calls).toEqual([
      { route: 'capability', query: {} },
      { route: 'capability', query: { force: 1 } },
    ]);
  });

  it('可见强探在飞时亮起转圈，落地熄灭并记下最近检查', async () => {
    vi.setSystemTime(1_000);
    const pending = deferred<Answer>();
    const { apiGet } = scripted([() => pending.promise]);
    store = createCapabilityStore({ apiGet });

    const read = store.readCapabilities({ mode: 'force' });
    expect(store.getProbeSnapshot()).toEqual({ checkedAt: null, checking: true, failed: false });
    pending.resolve(ok(payload('demo')));
    await read;

    expect(store.getProbeSnapshot()).toEqual({ checkedAt: 1_000, checking: false, failed: false });
    expect(store.getSnapshot()?.demo?.unit).toBe('demo');
  });

  it('缓存读不亮转圈，也不推进最近检查', async () => {
    vi.setSystemTime(1_000);
    const pending = deferred<Answer>();
    const { apiGet } = scripted([() => pending.promise]);
    store = createCapabilityStore({ apiGet });

    const read = store.readCapabilities({ mode: 'cache' });
    expect(store.getProbeSnapshot().checking).toBe(false);
    pending.resolve(ok(payload('demo')));
    await read;

    expect(store.getProbeSnapshot()).toEqual({ checkedAt: null, checking: false, failed: false });
  });

  it('读缓存落地不推进最近检查', async () => {
    vi.setSystemTime(1_000);
    const { apiGet } = scripted([ok(payload('demo')), ok(payload('demo'))]);
    store = createCapabilityStore({ apiGet });

    await store.readCapabilities({ mode: 'force', silent: true });
    expect(store.getProbeSnapshot().checkedAt).toBe(1_000);
    vi.setSystemTime(9_000);
    await store.readCapabilities({ mode: 'cache' });
    expect(store.getProbeSnapshot().checkedAt).toBe(1_000);
  });

  it('静默强探不亮转圈、也不熄灭另一条可见强探的转圈', async () => {
    const visible = deferred<Answer>();
    const { apiGet } = scripted([() => visible.promise, ok(payload('silent'))]);
    store = createCapabilityStore({ apiGet });

    const visibleRead = store.readCapabilities({ mode: 'force' });
    expect(store.getProbeSnapshot().checking).toBe(true);
    store.invalidateCapabilities();
    await store.readCapabilities({ mode: 'force', silent: true });
    expect(store.getProbeSnapshot().checking).toBe(true);
    visible.resolve(ok(payload('stale')));
    await visibleRead;

    expect(store.getProbeSnapshot().checking).toBe(false);
  });

  it('缓存读在飞时强探落地，晚到的缓存结果被丢掉', async () => {
    const cache = deferred<Answer>();
    const { apiGet } = scripted([() => cache.promise, ok(payload('demo', 'fresh'))]);
    store = createCapabilityStore({ apiGet });

    const cacheRead = store.readCapabilities({ mode: 'cache' });
    await store.readCapabilities({ mode: 'force', silent: true });
    expect(store.getSnapshot()?.demo?.detail).toBe('fresh');
    cache.resolve(ok(payload('demo', 'stale')));
    await cacheRead;

    expect(store.getSnapshot()?.demo?.detail).toBe('fresh');
  });

  it('两条强探同时在飞：先落地（已被失效）的那条不放下转圈', async () => {
    const first = deferred<Answer>();
    const second = deferred<Answer>();
    const { apiGet } = scripted([() => first.promise, () => second.promise]);
    store = createCapabilityStore({ apiGet });

    const firstRead = store.readCapabilities({ mode: 'force' });
    store.invalidateCapabilities();
    const secondRead = store.readCapabilities({ mode: 'force' });
    first.resolve(ok(payload('first')));
    await firstRead;
    expect(store.getProbeSnapshot().checking).toBe(true);
    second.resolve(ok(payload('second')));
    await secondRead;

    expect(store.getProbeSnapshot().checking).toBe(false);
    expect(store.getSnapshot()?.second?.unit).toBe('second');
  });
});

describe('capability store · 在飞去重与失效', () => {
  it('同语义在飞请求搭车：一次强探只问一次', async () => {
    const pending = deferred<Answer>();
    const { apiGet, calls } = scripted([() => pending.promise]);
    store = createCapabilityStore({ apiGet });

    const first = store.readCapabilities({ mode: 'force', silent: true });
    const second = store.readCapabilities({ mode: 'force', silent: true });
    expect(calls).toHaveLength(1);
    pending.resolve(ok(payload('demo')));
    await Promise.all([first, second]);

    expect(calls).toHaveLength(1);
  });

  it('落地之后不再复用：第二次强探真的再问一次', async () => {
    const { apiGet, calls } = scripted([ok(payload('demo')), ok(payload('demo'))]);
    store = createCapabilityStore({ apiGet });

    await store.readCapabilities({ mode: 'force', silent: true });
    await store.readCapabilities({ mode: 'force', silent: true });

    expect(calls).toHaveLength(2);
  });

  it('force 与 cache 不搭车', async () => {
    const pending = deferred<Answer>();
    const { apiGet, calls } = scripted([ok(payload('a')), () => pending.promise]);
    store = createCapabilityStore({ apiGet });

    const forceRead = store.readCapabilities({ mode: 'force', silent: true });
    const cacheRead = store.readCapabilities({ mode: 'cache' });
    expect(calls).toHaveLength(2);
    await forceRead;
    pending.resolve(ok(payload('b')));
    await cacheRead;

    expect(calls).toHaveLength(2);
  });

  it('失败也清空在飞缓存：下一次还会再问', async () => {
    const { apiGet, calls } = scripted([fail(), ok(payload('demo'))]);
    store = createCapabilityStore({ apiGet });

    await store.readCapabilities({ mode: 'force', silent: true });
    await store.readCapabilities({ mode: 'force', silent: true });

    expect(calls).toHaveLength(2);
  });

  it('失效后，在飞读数落地被丢弃', async () => {
    const pending = deferred<Answer>();
    const { apiGet } = scripted([() => pending.promise]);
    store = createCapabilityStore({ apiGet });

    const read = store.readCapabilities({ mode: 'force' });
    store.invalidateCapabilities();
    pending.resolve(ok(payload('demo')));
    await read;

    expect(store.getSnapshot()).toBeNull();
    expect(store.getProbeSnapshot().checking).toBe(false);
  });

  it('晚发起的缓存读不覆盖先回的强探结论', async () => {
    const force = deferred<Answer>();
    const late = deferred<Answer>();
    const { apiGet } = scripted([() => force.promise, () => late.promise]);
    store = createCapabilityStore({ apiGet });

    const forced = store.readCapabilities({ mode: 'force', silent: true });
    const lateRead = store.readCapabilities({ mode: 'cache' });
    force.resolve(ok(payload('demo', 'force')));
    await forced;
    late.resolve(ok(payload('demo', 'late')));
    await lateRead;

    expect(store.getSnapshot()?.demo?.detail).toBe('force');
  });

  it('强探完成之后再发起的缓存读照常发布', async () => {
    const { apiGet } = scripted([ok(payload('demo', 'force')), ok(payload('demo', 'fresh'))]);
    store = createCapabilityStore({ apiGet });

    await store.readCapabilities({ mode: 'force', silent: true });
    await store.readCapabilities({ mode: 'cache' });

    expect(store.getSnapshot()?.demo?.detail).toBe('fresh');
  });

  it('晚到的缓存 ok 不取消 unchecked 退避', async () => {
    const forced = deferred<Answer>();
    const late = deferred<Answer>();
    const { apiGet, calls } = scripted([
      () => forced.promise,
      () => late.promise,
      ok(payload('demo')),
    ]);
    store = createCapabilityStore({ apiGet });

    const forceRead = store.readCapabilities({ mode: 'force', silent: true });
    const lateRead = store.readCapabilities({ mode: 'cache' });
    forced.resolve(ok({ ...payload('demo'), status: 'unchecked' }));
    await forceRead;
    expect(store.getSnapshot()?.demo?.status).toBe('unchecked');
    late.resolve(ok(payload('demo')));
    await lateRead;
    expect(store.getSnapshot()?.demo?.status).toBe('unchecked');
    await vi.advanceTimersByTimeAsync(3_000);

    expect(calls).toHaveLength(3);
    expect(store.getSnapshot()?.demo?.status).toBe('ok');
  });
});

describe('capability store · 失败重试', () => {
  it('失败后 2s 静默强探一次，成功即落地且不再补', async () => {
    const { apiGet, calls } = scripted([fail(), ok(payload('demo'))]);
    store = createCapabilityStore({ apiGet });

    await store.readCapabilities({ mode: 'cache' });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.query).toEqual({});
    expect(store.getSnapshot()).toBeNull();
    expect(store.getProbeSnapshot()).toEqual({ checkedAt: null, checking: false, failed: true });

    await vi.advanceTimersByTimeAsync(1_999);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.query).toEqual({ force: 1 });
    expect(store.getSnapshot()?.demo?.status).toBe('ok');
    expect(store.getProbeSnapshot().checkedAt).not.toBeNull();
    expect(store.getProbeSnapshot().checking).toBe(false);

    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toHaveLength(2);
  });

  it('三次重试用尽就停', async () => {
    const { apiGet, calls } = scripted([fail(), fail(), fail(), fail()]);
    store = createCapabilityStore({ apiGet });

    await store.readCapabilities({ mode: 'force', silent: true });
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls).toHaveLength(4);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toHaveLength(4);
    expect(store.getSnapshot()).toBeNull();
    expect(store.getProbeSnapshot().checkedAt).toBeNull();
  });

  it('用户可见强探重置失败计数', async () => {
    const { apiGet, calls } = scripted([
      fail(),
      fail(),
      fail(),
      fail(),
      fail(),
      fail(),
      fail(),
      fail(),
    ]);
    store = createCapabilityStore({ apiGet });

    await store.readCapabilities({ mode: 'force', silent: true });
    await vi.advanceTimersByTimeAsync(2_000 * 3);
    expect(calls).toHaveLength(4);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toHaveLength(4);

    await store.readCapabilities({ mode: 'force' });
    expect(calls).toHaveLength(5);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls).toHaveLength(6);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls).toHaveLength(7);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls).toHaveLength(8);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toHaveLength(8);
  });

  it('已有旧结论时失败不抹掉，重试成功后换新', async () => {
    vi.setSystemTime(1_000);
    const { apiGet } = scripted([ok(payload('demo', 'old')), fail(), ok(payload('demo', 'new'))]);
    store = createCapabilityStore({ apiGet });

    await store.readCapabilities({ mode: 'force', silent: true });
    expect(store.getProbeSnapshot().checkedAt).toBe(1_000);
    const old = store.getSnapshot();
    await store.readCapabilities({ mode: 'force', silent: true });
    expect(store.getSnapshot()).toBe(old);
    expect(store.getProbeSnapshot().checkedAt).toBe(1_000);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(store.getSnapshot()).not.toBe(old);
    expect(store.getSnapshot()?.demo?.detail).toBe('new');
    expect(store.getProbeSnapshot().checkedAt).not.toBe(1_000);
  });

  it('失败重试拿到 unchecked 后转交退避；退避拿到 ok 一起停', async () => {
    const { apiGet, calls } = scripted([
      fail(),
      ok({ ...payload('demo'), status: 'unchecked' }),
      ok(payload('demo')),
    ]);
    store = createCapabilityStore({ apiGet });

    await store.readCapabilities({ mode: 'force', silent: true });
    expect(calls).toHaveLength(1);
    expect(store.getSnapshot()).toBeNull();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls).toHaveLength(2);
    expect(store.getSnapshot()?.demo?.status).toBe('unchecked');
    await vi.advanceTimersByTimeAsync(2_999);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(3);
    expect(store.getSnapshot()?.demo?.status).toBe('ok');
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toHaveLength(3);
  });
});

describe('capability store · unchecked 退避', () => {
  const unchecked = (): Answer => ok({ ...payload('demo'), status: 'unchecked' });

  it('3s / 10s / 30s 各补探一次，三次都没结论才停', async () => {
    const { apiGet, calls } = scripted([unchecked(), unchecked(), unchecked(), unchecked()]);
    store = createCapabilityStore({ apiGet });

    await store.readCapabilities({ mode: 'force', silent: true });
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(calls).toHaveLength(4);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toHaveLength(4);
  });

  it('补探拿到 ok 就停', async () => {
    const { apiGet, calls } = scripted([unchecked(), ok(payload('demo'))]);
    store = createCapabilityStore({ apiGet });

    await store.readCapabilities({ mode: 'force', silent: true });
    expect(store.getSnapshot()?.demo?.status).toBe('unchecked');
    await vi.advanceTimersByTimeAsync(3_000);
    expect(store.getSnapshot()?.demo?.status).toBe('ok');
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toHaveLength(2);
  });

  it('用户可见强探重置退避', async () => {
    const { apiGet, calls } = scripted([
      unchecked(),
      unchecked(),
      unchecked(),
      unchecked(),
      unchecked(),
      unchecked(),
    ]);
    store = createCapabilityStore({ apiGet });

    await store.readCapabilities({ mode: 'force', silent: true });
    await vi.advanceTimersByTimeAsync(3_000 + 10_000 + 30_000);
    expect(calls).toHaveLength(4);
    await store.readCapabilities({ mode: 'force' });
    expect(calls).toHaveLength(5);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(calls).toHaveLength(6);
  });

  it('静默强探不重置退避', async () => {
    const { apiGet, calls } = scripted([
      unchecked(),
      unchecked(),
      unchecked(),
      unchecked(),
      unchecked(),
    ]);
    store = createCapabilityStore({ apiGet });

    await store.readCapabilities({ mode: 'force', silent: true });
    await vi.advanceTimersByTimeAsync(3_000 + 10_000 + 30_000);
    expect(calls).toHaveLength(4);
    await store.readCapabilities({ mode: 'force', silent: true });
    expect(calls).toHaveLength(5);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toHaveLength(5);
  });

  it('missing 是结论，不排队补探', async () => {
    const { apiGet, calls } = scripted([ok({ ...payload('demo'), status: 'missing' })]);
    store = createCapabilityStore({ apiGet });

    await store.readCapabilities({ mode: 'force', silent: true });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toHaveLength(1);
  });
});

describe('capability store · 复探定时器', () => {
  it('默认 3 秒后失效并静默强探一次', async () => {
    const { apiGet, calls } = scripted([ok(payload('demo'))]);
    store = createCapabilityStore({ apiGet });

    store.scheduleCapabilityReprobe();
    await vi.advanceTimersByTimeAsync(2_999);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.query).toEqual({ force: 1 });
    expect(store.getProbeSnapshot().checking).toBe(false);
    expect(store.getProbeSnapshot().checkedAt).not.toBeNull();
  });

  it('重复调用只保留最后一个定时器', async () => {
    const { apiGet, calls } = scripted([ok(payload('demo'))]);
    store = createCapabilityStore({ apiGet });

    store.scheduleCapabilityReprobe();
    await vi.advanceTimersByTimeAsync(1_000);
    store.scheduleCapabilityReprobe();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toHaveLength(1);
  });

  it('可以指定延迟', async () => {
    const { apiGet, calls } = scripted([ok(payload('demo'))]);
    store = createCapabilityStore({ apiGet });

    store.scheduleCapabilityReprobe(500);
    await vi.advanceTimersByTimeAsync(499);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(1);
  });
});

describe('capability store · 静默标记', () => {
  it('全局一次性：取走一次就清掉', () => {
    store.markNextProbeSilent();
    expect(store.consumeNextProbeSilent()).toBe(true);
    expect(store.consumeNextProbeSilent()).toBe(false);
  });
});

describe('capability store · 复位', () => {
  it('reset 清掉结论、探针、静默标记与定时器', async () => {
    const { apiGet, calls } = scripted([ok(payload('demo'))]);
    store = createCapabilityStore({ apiGet });
    await store.readCapabilities({ mode: 'force' });
    store.markNextProbeSilent();
    store.scheduleCapabilityReprobe(100);

    store.reset();

    expect(store.getSnapshot()).toBeNull();
    expect(store.getProbeSnapshot()).toEqual({ checkedAt: null, checking: false, failed: false });
    expect(store.consumeNextProbeSilent()).toBe(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls).toHaveLength(1);
  });
});
