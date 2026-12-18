import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CapabilityPayload } from '@dsh-workbench/shared';
import {
  type CapabilityMap,
  beginProbe,
  bumpCapabilityEpoch,
  capabilityValue,
  dropConclusion,
  endProbe,
  probeValue,
  publishCapability,
  runCapabilityRead,
  setCapabilities,
  shareCapabilityFetch,
  shouldForce,
  subscribeCapabilities,
} from '../runtime/use-capabilities';

const payload = (unit: string): CapabilityPayload => ({
  unit,
  status: 'ok',
  needs: [],
  detail: '',
});

describe('shouldForce', () => {
  it('首次挂载（token 没变）→ 不强探（命中宿主缓存）', () => {
    expect(shouldForce(0, 0)).toBe(false);
  });

  it('用户刷新过（token 变了）→ 强探', () => {
    expect(shouldForce(1, 0)).toBe(true);
    expect(shouldForce(7, 3)).toBe(true);
  });

  it('同一个 token 反复渲染 → 一直不强探（不是"变了以后每次都强探"）', () => {
    const initial = 2;
    expect(shouldForce(2, initial)).toBe(false);
    expect(shouldForce(2, initial)).toBe(false);
  });

  it('★ 凭据变过之后，后面每一轮（事实推送）都不再强探', () => {
    let previous = 0;
    const forced = [0, 0, 1, 1, 1].map((token) => {
      const force = shouldForce(token, previous);
      previous = token;
      return force;
    });

    expect(forced).toEqual([false, false, true, false, false]);
  });
});

describe('shareCapabilityFetch', () => {
  it('同一个语义的在飞请求搭车（多张卡片只问一次）', async () => {
    let calls = 0;
    const load = async (): Promise<Record<string, never>> => {
      calls += 1;
      return {};
    };

    const first = shareCapabilityFetch(true, load);
    const second = shareCapabilityFetch(true, load);
    await first;

    expect(calls).toBe(1);
    expect(second).toBe(first);
  });

  it('★ 落地之后不再复用：第二次强探要真的再跑一次（不然装完插件看不到变化）', async () => {
    let calls = 0;
    const load = async (): Promise<Record<string, never>> => {
      calls += 1;
      return {};
    };

    await shareCapabilityFetch(true, load);
    await shareCapabilityFetch(true, load);

    expect(calls).toBe(2);
  });

  it('force 语义不同就不搭车（一次强探、一次读缓存不能混成一次）', async () => {
    let calls = 0;
    const load = async (): Promise<Record<string, never>> => {
      calls += 1;
      return {};
    };

    await Promise.all([shareCapabilityFetch(true, load), shareCapabilityFetch(false, load)]);

    expect(calls).toBe(2);
  });

  it('失败也要清空（不然一次网络抖动会把后面的强探永久粘在旧结果上）', async () => {
    let calls = 0;
    const load = async (): Promise<Record<string, never>> => {
      calls += 1;
      throw new Error('boom');
    };

    await shareCapabilityFetch(true, load).catch(() => undefined);
    await shareCapabilityFetch(true, load).catch(() => undefined);

    expect(calls).toBe(2);
  });

});

describe('能力结论只有一份（模块级 store）', () => {
  afterEach(() => setCapabilities(null));

  it('★ 一次探测落地，所有读者看到的是同一份（左栏那枚标签跟着市场页一起亮）', () => {
    const firstSeen: Array<CapabilityMap | null> = [];
    const secondSeen: Array<CapabilityMap | null> = [];
    subscribeCapabilities(() => firstSeen.push(capabilityValue()));
    subscribeCapabilities(() => secondSeen.push(capabilityValue()));

    setCapabilities({ inventory: payload('inventory') });

    expect(firstSeen).toHaveLength(1);
    expect(secondSeen).toHaveLength(1);
    expect(firstSeen[0]).toBe(secondSeen[0]);
    expect(firstSeen[0]).toEqual({ inventory: expect.objectContaining({ unit: 'inventory' }) });
  });

  it('后来的读者直接站在共享结论上（不必先空一下、再等自己那次请求）', () => {
    setCapabilities({ inventory: payload('inventory') });

    expect(capabilityValue()).toEqual({ inventory: expect.objectContaining({ unit: 'inventory' }) });
  });

  it('★ 探针说"检测不了"盖不掉上一轮的结论（装的时候别让整行闪成「检测中」）', () => {
    setCapabilities({ inventory: payload('inventory') });
    publishCapability({ inventory: { ...payload('inventory'), status: 'unchecked' } });

    expect(capabilityValue()?.inventory?.status).not.toBe('unchecked');

    publishCapability({ inventory: { ...payload('inventory'), status: 'failed' } });
    expect(capabilityValue()?.inventory?.status).toBe('failed');
  });

  it('同值不通知（左栏不该被"同一条说法再发一遍"推着重画）', () => {
    let notified = 0;
    subscribeCapabilities(() => {
      notified += 1;
    });
    const value = { inventory: payload('inventory') };

    setCapabilities(value);
    setCapabilities(value);

    expect(notified).toBe(1);
  });

  it('退订之后不再收到通知', () => {
    let notified = 0;
    const off = subscribeCapabilities(() => {
      notified += 1;
    });

    off();
    setCapabilities({ inventory: payload('inventory') });

    expect(notified).toBe(0);
  });
});

describe('★ 转圈必须罩到"强探落地"那一刻', () => {
  afterEach(() => setCapabilities(null));

  it('强探在飞时，另一次读缓存落地不许熄灭转圈', async () => {
    const OLD: CapabilityMap = { demo: payload('demo') };
    setCapabilities(OLD);

    let landForce!: (value: CapabilityMap) => void;
    const forced = runCapabilityRead({
      force: true,
      load: () =>
        new Promise<CapabilityMap>((resolve) => {
          landForce = resolve;
        }),
    });

    await runCapabilityRead({ force: false, load: async () => OLD });

    expect(probeValue().checking).toBe(true);
    expect(capabilityValue()).toBe(OLD);

    const NEW: CapabilityMap = { demo: payload('demo-new') };
    landForce(NEW);
    await forced;

    expect(probeValue().checking).toBe(false);
    expect(capabilityValue()).toBe(NEW);
    expect(probeValue().checkedAt).not.toBeNull();
  });

  it('被强探盖过的读缓存结果要丢掉（不然它会把新结论按回去）', async () => {
    const FRESH: CapabilityMap = { demo: payload('fresh') };
    setCapabilities(FRESH);

    let landStale!: (value: CapabilityMap) => void;
    const staleRead = runCapabilityRead({
      force: false,
      load: () =>
        new Promise<CapabilityMap>((resolve) => {
          landStale = resolve;
        }),
    });

    const NEWER: CapabilityMap = { demo: payload('newer') };
    await runCapabilityRead({ force: true, load: async () => NEWER });
    expect(capabilityValue()).toBe(NEWER);

    landStale({ demo: payload('stale') });
    await staleRead;

    expect(capabilityValue()).toBe(NEWER);
  });

  it('只有强探负责熄灭转圈：一次读缓存落地不该动它（后台补探那档同理）', async () => {
    await runCapabilityRead({ force: false, load: async () => ({ demo: payload('demo') }) });
    expect(probeValue().checking).toBe(false);

    await runCapabilityRead({ force: true, silent: true, load: async () => ({ demo: payload('demo') }) });
    expect(probeValue().checking).toBe(false);
  });

  it('★ 静默补探落地不许熄灭用户点出来的转圈', async () => {
    setCapabilities({ demo: payload('demo') });
    beginProbe();

    await runCapabilityRead({ force: true, silent: true, load: async () => ({ demo: payload('demo') }) });

    expect(probeValue().checking).toBe(true);
  });

  it('★ 两条强探同时在飞：先落地的那条不放下转圈', async () => {
    setCapabilities({ demo: payload('demo') });
    let landFirst!: (value: CapabilityMap) => void;
    let landSecond!: (value: CapabilityMap) => void;

    bumpCapabilityEpoch();
    const first = runCapabilityRead({
      force: true,
      load: () =>
        new Promise<CapabilityMap>((resolve) => {
          landFirst = resolve;
        }),
    });
    bumpCapabilityEpoch();
    const second = runCapabilityRead({
      force: true,
      load: () =>
        new Promise<CapabilityMap>((resolve) => {
          landSecond = resolve;
        }),
    });

    landFirst({ demo: payload('first') });
    await first;
    expect(probeValue().checking).toBe(true);

    landSecond({ demo: payload('second') });
    await second;
    expect(probeValue().checking).toBe(false);
  });
});

describe('publishCapability', () => {
  afterEach(() => setCapabilities(null));

  it('读到了 → 广播', () => {
    expect(publishCapability({ inventory: payload('inventory') })).toBe(true);
    expect(capabilityValue()).toEqual({ inventory: expect.objectContaining({ unit: 'inventory' }) });
  });

  it('★ 这一次没读到：已有结论留着（一次抖动不抹掉"装好了"）', () => {
    const good = { inventory: payload('inventory') };
    setCapabilities(good);

    expect(publishCapability(null)).toBe(false);
    expect(capabilityValue()).toBe(good);
  });

  it('★ 从来没有过结论时，没读到 → 保留 null（未结论，界面继续「正在检测」）', () => {
    expect(capabilityValue()).toBeNull();

    expect(publishCapability(null)).toBe(false);
    expect(capabilityValue()).toBeNull();
  });
});

describe('探测的新鲜度（最近检查 / 正在探）', () => {
  afterEach(() => setCapabilities(null));

  it('★ 强探拿回结论就记下时刻；与上次一样也算"刚看过"（真的问过一次）', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(1_000);
      setCapabilities({ inventory: payload('inventory') }, true);
      expect(probeValue().checkedAt).toBe(1_000);

      vi.setSystemTime(5_000);
      setCapabilities({ inventory: payload('inventory') }, true);
      expect(probeValue().checkedAt).toBe(5_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('★ 读宿主缓存那一次落地**不推进**「最近检查」（第二次进市场页要看到上次的时刻，不是"刚刚"）', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(1_000);
      setCapabilities({ inventory: payload('inventory') }, true);

      vi.setSystemTime(9_000);
      publishCapability({ inventory: payload('inventory') });

      expect(probeValue().checkedAt).toBe(1_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('★ 从没强探过时，读缓存落地也不给「最近检查」一个时刻（`null` = 还没真的问过）', () => {
    publishCapability({ inventory: payload('inventory') });

    expect(capabilityValue()).not.toBeNull();
    expect(probeValue().checkedAt).toBeNull();
  });

  it('★ 探不动**不推进**"最近检查"（不谎报：已有结论留着，但它不是刚拿到的）', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(1_000);
      setCapabilities({ inventory: payload('inventory') }, true);

      vi.setSystemTime(9_000);
      expect(publishCapability(null, true)).toBe(false);
      expect(probeValue().checkedAt).toBe(1_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('★ 一条结论都没有时探不动：不广播、不写"最近检查"，也**不**用空表冒充"读完了"', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(9_000);
      expect(publishCapability(null, true)).toBe(false);

      expect(capabilityValue()).toBeNull();
      expect(probeValue()).toEqual({ checkedAt: null, checking: false, failed: false });
    } finally {
      vi.useRealTimers();
    }
  });

  it('强探开始/落地：checking 亮起再放下；`endProbe` 不动「最近检查」', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(1_000);
      setCapabilities({ inventory: payload('inventory') }, true);

      vi.setSystemTime(9_000);
      beginProbe();
      expect(probeValue()).toEqual({ checkedAt: 1_000, checking: true, failed: false });

      endProbe();
      expect(probeValue()).toEqual({ checkedAt: 1_000, checking: false, failed: false });
    } finally {
      vi.useRealTimers();
    }
  });

  it('`setCapabilities(null)` 是归零（测试与"结论被撤掉"同一处境）：新鲜度一起归零', () => {
    setCapabilities({ inventory: payload('inventory') }, true);
    beginProbe();

    setCapabilities(null);

    expect(probeValue()).toEqual({ checkedAt: null, checking: false, failed: false });
  });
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

describe('旧结论的复用', () => {
  afterEach(() => setCapabilities(null));

  it('★ 契约变了（四条扩展 → 一条 bin）→ 不复用旧结论', () => {
    setCapabilities({
      'creator-daily': {
        unit: 'creator-daily',
        status: 'missing',
        needs: ['zhihu', 'weibo', 'bilibili', 'xiaohongshu'].map((name) => needOf('extension', name, 'missing')),
      },
    });
    publishCapability({
      'creator-daily': {
        unit: 'creator-daily',
        status: 'unchecked',
        needs: [needOf('bin', 'opencli', 'unchecked')],
      },
    });
    expect(capabilityValue()?.['creator-daily']?.status).toBe('unchecked');
  });

  it('契约没变 → 继续用旧结论，不闪', () => {
    const needs = [needOf('bin', 'opencli', 'missing')];
    setCapabilities({ u: { unit: 'u', status: 'missing', needs } });
    publishCapability({ u: { unit: 'u', status: 'unchecked', needs } });
    expect(capabilityValue()?.['u']?.status).toBe('missing');
  });

  it('dropConclusion 之后这个单元不再有结论', () => {
    setCapabilities({ u: { unit: 'u', status: 'missing', needs: [] } });
    dropConclusion('u');
    expect(capabilityValue()?.['u']).toBeUndefined();
  });
});

describe('force 完成水位（晚到的旧非 force 读不许打回）', () => {
  afterEach(() => {
    setCapabilities(null);
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('★ 晚发起的非 force 读不许覆盖先回的 force 结论', async () => {
    let landForce!: (value: CapabilityMap) => void;
    const forced = runCapabilityRead({
      force: true,
      silent: true,
      load: () =>
        new Promise<CapabilityMap>((resolve) => {
          landForce = resolve;
        }),
    });
    let landLate!: (value: CapabilityMap) => void;
    const late = runCapabilityRead({
      force: false,
      load: () =>
        new Promise<CapabilityMap>((resolve) => {
          landLate = resolve;
        }),
    });

    landForce({ demo: payload('force') });
    await forced;
    landLate({ demo: payload('late') });
    await late;

    expect(capabilityValue()?.demo?.unit).toBe('force');
  });

  it('★ force 完成之后再发起的非 force 读照常发布（不锁死刷新）', async () => {
    await runCapabilityRead({ force: true, silent: true, load: async () => ({ demo: payload('force') }) });
    await runCapabilityRead({ force: false, load: async () => ({ demo: payload('fresh') }) });

    expect(capabilityValue()?.demo?.unit).toBe('fresh');
  });

  it('★ 晚到的旧 ok 不许取消 unchecked 退避（B 不被绕过）', async () => {
    vi.useFakeTimers();
    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, units: [{ unit: 'demo', status: 'unchecked', needs: [], detail: '' }] }),
      };
    });

    let landForce!: (value: CapabilityMap) => void;
    const forced = runCapabilityRead({
      force: true,
      silent: true,
      load: () =>
        new Promise<CapabilityMap>((resolve) => {
          landForce = resolve;
        }),
    });
    let landLate!: (value: CapabilityMap) => void;
    const late = runCapabilityRead({
      force: false,
      load: () =>
        new Promise<CapabilityMap>((resolve) => {
          landLate = resolve;
        }),
    });

    landForce({ demo: { ...payload('demo'), status: 'unchecked' } });
    await forced;
    expect(capabilityValue()?.demo?.status).toBe('unchecked');

    landLate({ demo: payload('demo') });
    await late;
    expect(capabilityValue()?.demo?.status).toBe('unchecked');

    await vi.advanceTimersByTimeAsync(3_000);
    expect(calls).toBe(1);
  });
});

describe('unchecked 不是终态（退避补探）', () => {
  afterEach(() => {
    setCapabilities(null);
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('★ 第一次答 unchecked → 3s / 10s / 30s 各补探一次，三次都没结论才停', async () => {
    vi.useFakeTimers();
    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, units: [{ unit: 'demo', status: 'unchecked', needs: [], detail: '' }] }),
      };
    });

    await runCapabilityRead({ force: true, silent: true });
    expect(calls).toBe(1);

    await vi.advanceTimersByTimeAsync(3_000);
    expect(calls).toBe(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls).toBe(3);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(calls).toBe(4);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toBe(4);
  });

  it('★ 补探拿到 ok 就停（不继续骚扰宿主）', async () => {
    vi.useFakeTimers();
    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls += 1;
      const status = calls === 1 ? 'unchecked' : 'ok';
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, units: [{ unit: 'demo', status, needs: [], detail: '' }] }),
      };
    });

    await runCapabilityRead({ force: true, silent: true });
    expect(capabilityValue()?.demo?.status).toBe('unchecked');

    await vi.advanceTimersByTimeAsync(3_000);
    expect(capabilityValue()?.demo?.status).toBe('ok');
    expect(calls).toBe(2);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toBe(2);
  });

  it('★ 用户点刷新会重置退避：用完三次之后仍可再排一轮', async () => {
    vi.useFakeTimers();
    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, units: [{ unit: 'demo', status: 'unchecked', needs: [], detail: '' }] }),
      };
    });

    await runCapabilityRead({ force: true, silent: true });
    await vi.advanceTimersByTimeAsync(3_000 + 10_000 + 30_000);
    expect(calls).toBe(4);

    await runCapabilityRead({ force: true });
    expect(calls).toBe(5);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(calls).toBe(6);
  });

  it('missing 是结论，不排队补探', async () => {
    vi.useFakeTimers();
    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, units: [{ unit: 'demo', status: 'missing', needs: [], detail: '' }] }),
      };
    });

    await runCapabilityRead({ force: true, silent: true });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toBe(1);
  });
});

const UNITS = {
  ok: (): unknown => ({
    ok: true,
    status: 200,
    json: async () => ({ ok: true, units: [{ unit: 'demo', status: 'ok', needs: [], detail: '' }] }),
  }),
  unchecked: (): unknown => ({
    ok: true,
    status: 200,
    json: async () => ({ ok: true, units: [{ unit: 'demo', status: 'unchecked', needs: [], detail: '' }] }),
  }),
  failed: (): unknown => ({ ok: false, status: 503, json: async () => ({}) }),
};

describe('读失败不是"读完了的空表"（保留 null + 有上限重试）', () => {
  afterEach(() => {
    setCapabilities(null);
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('★ 失败不落空表：null（未结论）留着，界面继续「正在检测」', async () => {
    vi.useFakeTimers();
    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls += 1;
      return UNITS.failed();
    });

    await runCapabilityRead({ force: false });

    expect(calls).toBe(1);
    expect(capabilityValue()).toBeNull();
    expect(probeValue()).toEqual({ checkedAt: null, checking: false, failed: true });
  });

  it('★ 失败后 2s 静默强探一次（带 force 绕过宿主缓存）；成功即正常落地，落地后不再补', async () => {
    vi.useFakeTimers();
    const targets: string[] = [];
    vi.stubGlobal('fetch', async (target: string) => {
      targets.push(target);
      return targets.length === 1 ? UNITS.failed() : UNITS.ok();
    });

    await runCapabilityRead({ force: false });
    expect(targets).toHaveLength(1);
    expect(targets[0]).not.toContain('force=1');
    expect(capabilityValue()).toBeNull();

    await vi.advanceTimersByTimeAsync(1_999);
    expect(targets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(targets).toHaveLength(2);
    expect(targets[1]).toContain('force=1');
    expect(capabilityValue()?.demo?.status).toBe('ok');
    expect(probeValue().checkedAt).not.toBeNull();
    expect(probeValue().checking).toBe(false);

    await vi.advanceTimersByTimeAsync(120_000);
    expect(targets).toHaveLength(2);
  });

  it('★ 三次重试用尽就停（不无限重试、不把失败写成结论）', async () => {
    vi.useFakeTimers();
    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls += 1;
      return UNITS.failed();
    });

    await runCapabilityRead({ force: true, silent: true });
    expect(calls).toBe(1);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls).toBe(2);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls).toBe(3);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls).toBe(4);

    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toBe(4);
    expect(capabilityValue()).toBeNull();
    expect(probeValue().checkedAt).toBeNull();
  });

  it('★ 用户可见强探（检查更新）重置失败计数：用尽之后还能再排一轮', async () => {
    vi.useFakeTimers();
    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls += 1;
      return UNITS.failed();
    });

    await runCapabilityRead({ force: true, silent: true });
    await vi.advanceTimersByTimeAsync(2_000 * 3);
    expect(calls).toBe(4);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toBe(4);

    await runCapabilityRead({ force: true });
    expect(calls).toBe(5);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls).toBe(6);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls).toBe(7);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls).toBe(8);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toBe(8);
  });

  it('★ 已有旧结论时失败：旧结论不被抹掉、也不推进「最近检查」；重试成功后换新', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const OLD: CapabilityMap = { demo: payload('old') };
    setCapabilities(OLD, true);
    expect(probeValue().checkedAt).toBe(1_000);

    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls += 1;
      if (calls === 1) return UNITS.failed();
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, units: [{ unit: 'demo', status: 'ok', needs: [], detail: 'new' }] }),
      };
    });

    await runCapabilityRead({ force: true, silent: true });
    expect(capabilityValue()).toBe(OLD);
    expect(probeValue().checkedAt).toBe(1_000);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls).toBe(2);
    expect(capabilityValue()).not.toBe(OLD);
    expect(capabilityValue()?.demo?.detail).toBe('new');
    expect(probeValue().checkedAt).not.toBe(1_000);
  });

  it('★ 失败重试与 unchecked 退避共存：补探拿到 unchecked 就转交退避，拿到 ok 就一起停', async () => {
    vi.useFakeTimers();
    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls += 1;
      if (calls === 1) return UNITS.failed();
      return calls === 2 ? UNITS.unchecked() : UNITS.ok();
    });

    await runCapabilityRead({ force: true, silent: true });
    expect(calls).toBe(1);
    expect(capabilityValue()).toBeNull();

    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls).toBe(2);
    expect(capabilityValue()?.demo?.status).toBe('unchecked');

    await vi.advanceTimersByTimeAsync(2_999);
    expect(calls).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toBe(3);
    expect(capabilityValue()?.demo?.status).toBe('ok');

    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toBe(3);
  });
});

