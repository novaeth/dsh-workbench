import { describe, expect, it } from 'vitest';
import type { ApprovalInput } from '@dsh-workbench/shared';
import type { MarketSourcesPayload, PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';
import {
  marketApprovalLoad,
  publishApprovalLoad,
  type ApprovalLoad,
  type ApprovalLoadDeps,
  type ApprovalReads,
  type ApprovalScreenLoaded,
} from '../approval-load';

const PREVIEW: PublishPreview = { name: '@demo/probe', version: '1.0.0' };

const PAYLOAD: MarketSourcesPayload = {
  sources: [
    {
      id: 'team',
      label: '团队',
      kind: 'git',
      url: 'https://git.example/wb/market.git',
      policy: 'artifacts-in-repo',
    },
  ],
  selected: 'team',
};

function input(args: Record<string, unknown> = {}): ApprovalInput {
  return { tool: 'panel_tool', args };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushed(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function capturePublish(): {
  readonly calls: Parameters<ApprovalReads['readPublishPreview']>[];
  readonly readPublishPreview: ApprovalReads['readPublishPreview'];
} {
  const calls: Parameters<ApprovalReads['readPublishPreview']>[] = [];
  const readPublishPreview: ApprovalReads['readPublishPreview'] = async (...args) => {
    calls.push(args);
    return { ok: true, preview: PREVIEW };
  };
  return { calls, readPublishPreview };
}

describe('发布审批加载：key 与参数只认七个预览参数加工作区与会话', () => {
  const args = {
    unit: 'probe',
    version: '1.2.3',
    author: 'Ada',
    changelogNote: '这次修了几处',
    changelogType: 'patch',
    target: 'market',
    source: 'team',
    labels: ['甲'],
    category: '工具',
    refresh: false,
  };
  const deps: ApprovalLoadDeps = { workspace: '/w/repo', session: 's1' };

  it('七参数、工作区和会话任一变化都会换 key；其它参数不变', () => {
    const base = publishApprovalLoad(input(args), deps).key;
    expect(publishApprovalLoad(input({ ...args, labels: ['乙'], category: '别的', refresh: true }), deps).key).toBe(base);
    for (const key of ['unit', 'version', 'author', 'changelogNote', 'changelogType', 'target', 'source']) {
      const changed = publishApprovalLoad(input({ ...args, [key]: 'changed' }), deps).key;
      expect(changed, key).not.toBe(base);
    }
    expect(publishApprovalLoad(input(args), { ...deps, workspace: '/other' }).key).not.toBe(base);
    expect(publishApprovalLoad(input(args), { ...deps, session: 's2' }).key).not.toBe(base);
  });

  it('把七个参数、工作区、目标、来源装进一份输入对象交给预览读取', async () => {
    const { calls, readPublishPreview } = capturePublish();
    const load = publishApprovalLoad(input(args), deps, { readPublishPreview });
    const received: ApprovalScreenLoaded[] = [];
    load.start((loaded) => received.push(loaded));
    expect(calls).toEqual([
      [{
        unit: 'probe',
        version: '1.2.3',
        author: 'Ada',
        changelog: '这次修了几处',
        changelogType: 'patch',
        workspace: '/w/repo',
        session: 's1',
        target: 'market',
        source: 'team',
      }],
    ]);
    await flushed();
    expect(received).toEqual([{ preview: PREVIEW }]);
  });

  it('changelogNote 不是字符串时按空串交，其它参数缺省为空串', async () => {
    const { calls, readPublishPreview } = capturePublish();
    const load = publishApprovalLoad(input({ unit: 'probe', changelogNote: 7 }), {}, { readPublishPreview });
    load.start(() => {});
    expect(calls).toEqual([[{
      unit: 'probe',
      version: '',
      author: '',
      changelog: '',
      changelogType: '',
      target: '',
      source: '',
    }]]);
    await flushed();
  });

  it('空 unit 不读预览，直接回 { preview: null }', async () => {
    const { calls, readPublishPreview } = capturePublish();
    const load = publishApprovalLoad(input({ unit: '  ' }), deps, { readPublishPreview });
    const received: ApprovalScreenLoaded[] = [];
    load.start((loaded) => received.push(loaded));
    expect(calls).toHaveLength(0);
    await flushed();
    expect(received).toEqual([{ preview: null }]);
  });

  it('成功响应取 response.preview；ok:false 或 reject 都回 { preview: null }', async () => {
    const reader = (reply: Awaited<ReturnType<ApprovalReads['readPublishPreview']>>) =>
      (async () => reply) as ApprovalReads['readPublishPreview'];
    const success = publishApprovalLoad(input({ unit: 'probe' }), deps, {
      readPublishPreview: reader({ ok: true, preview: PREVIEW }),
    });
    const successReceived: ApprovalScreenLoaded[] = [];
    success.start((loaded) => successReceived.push(loaded));
    await flushed();
    expect(successReceived).toEqual([{ preview: PREVIEW }]);

    const failure = publishApprovalLoad(input({ unit: 'probe' }), deps, {
      readPublishPreview: reader({ ok: false, error: { code: 'http', message: 'boom' } }),
    });
    const failureReceived: ApprovalScreenLoaded[] = [];
    failure.start((loaded) => failureReceived.push(loaded));
    await flushed();
    expect(failureReceived).toEqual([{ preview: null }]);

    const rejected = publishApprovalLoad(input({ unit: 'probe' }), deps, {
      readPublishPreview: async () => {
        throw new Error('boom');
      },
    });
    const rejectedReceived: ApprovalScreenLoaded[] = [];
    rejected.start((loaded) => rejectedReceived.push(loaded));
    await flushed();
    expect(rejectedReceived).toEqual([{ preview: null }]);
  });

  it('读取函数同步抛错：start 不抛出去，结果按失败落 { preview: null }', async () => {
    const load = publishApprovalLoad(input({ unit: 'probe' }), deps, {
      readPublishPreview: () => {
        throw new Error('sync boom');
      },
    });
    const received: ApprovalScreenLoaded[] = [];
    expect(() => load.start((loaded) => received.push(loaded))).not.toThrow();
    await flushed();
    expect(received).toEqual([{ preview: null }]);
  });
});

describe('发布审批加载：取消晚到结果与二次 start', () => {
  const deps: ApprovalLoadDeps = { workspace: '/w/repo', session: 's1' };

  it('start 返回的清理让晚到结果不再回调；落定后再调清理也不重复回调', async () => {
    const pending = deferred<Awaited<ReturnType<ApprovalReads['readPublishPreview']>>>();
    const load = publishApprovalLoad(input({ unit: 'probe' }), deps, {
      readPublishPreview: () => pending.promise,
    });
    const received: ApprovalScreenLoaded[] = [];
    const stop = load.start((loaded) => received.push(loaded));
    stop();
    pending.resolve({ ok: true, preview: PREVIEW });
    await flushed();
    expect(received).toEqual([]);
    stop();
    expect(received).toEqual([]);
  });

  it('二次 start 各自独立，先取消的那次不回，后起的那次回', async () => {
    const first = deferred<Awaited<ReturnType<ApprovalReads['readPublishPreview']>>>();
    const second = deferred<Awaited<ReturnType<ApprovalReads['readPublishPreview']>>>();
    let index = 0;
    const load = publishApprovalLoad(input({ unit: 'probe' }), deps, {
      readPublishPreview: () => {
        const pending = index === 0 ? first : second;
        index += 1;
        return pending.promise;
      },
    });
    const received: ApprovalScreenLoaded[] = [];
    const stopFirst = load.start((loaded) => received.push(loaded));
    stopFirst();
    first.resolve({ ok: true, preview: { name: '@demo/first', version: '0.1.0' } });
    await flushed();
    load.start((loaded) => received.push(loaded));
    second.resolve({ ok: true, preview: PREVIEW });
    await flushed();
    expect(received).toEqual([{ preview: PREVIEW }]);
  });

  it('落定后清理不再影响已回结果', async () => {
    const pending = deferred<Awaited<ReturnType<ApprovalReads['readPublishPreview']>>>();
    const load = publishApprovalLoad(input({ unit: 'probe' }), deps, {
      readPublishPreview: () => pending.promise,
    });
    const received: ApprovalScreenLoaded[] = [];
    const stop = load.start((loaded) => received.push(loaded));
    pending.resolve({ ok: true, preview: PREVIEW });
    await flushed();
    stop();
    expect(received).toEqual([{ preview: PREVIEW }]);
  });
});

describe('市场来源审批加载：固定 key 与无参读取', () => {
  it('key 恒为 market-sources，不随工具或工作区变化，读取不带参数', async () => {
    const calls: unknown[][] = [];
    const readMarketSources: ApprovalReads['readMarketSources'] = async (...args) => {
      calls.push(args);
      return { ok: true, ...PAYLOAD };
    };
    const first = marketApprovalLoad(input({ id: 'team' }), { workspace: '/w/repo', session: 's1' }, { readMarketSources });
    const second = marketApprovalLoad({ tool: 'other', args: {} }, { workspace: '/other' }, { readMarketSources });
    expect(first.key).toBe('market-sources');
    expect(second.key).toBe('market-sources');
    const received: ApprovalScreenLoaded[] = [];
    first.start((loaded) => received.push(loaded));
    await flushed();
    expect(received).toEqual([{ marketSources: PAYLOAD }]);
    expect(calls).toEqual([[]]);
  });

  it('ok:false 与 reject 都回 { marketSources: null }', async () => {
    const failed = marketApprovalLoad(input(), {}, {
      readMarketSources: async () => ({ ok: false, error: { code: 'http', message: 'boom' } }),
    });
    const failedReceived: ApprovalScreenLoaded[] = [];
    failed.start((loaded) => failedReceived.push(loaded));
    await flushed();
    expect(failedReceived).toEqual([{ marketSources: null }]);

    const rejected = marketApprovalLoad(input(), {}, {
      readMarketSources: async () => {
        throw new Error('boom');
      },
    });
    const rejectedReceived: ApprovalScreenLoaded[] = [];
    rejected.start((loaded) => rejectedReceived.push(loaded));
    await flushed();
    expect(rejectedReceived).toEqual([{ marketSources: null }]);
  });

  it('取消后市场读取的晚到结果也不回调', async () => {
    const pending = deferred<Awaited<ReturnType<ApprovalReads['readMarketSources']>>>();
    const load: ApprovalLoad = marketApprovalLoad(input(), {}, {
      readMarketSources: () => pending.promise,
    });
    const received: ApprovalScreenLoaded[] = [];
    const stop = load.start((loaded) => received.push(loaded));
    stop();
    pending.resolve({ ok: true, ...PAYLOAD });
    await flushed();
    expect(received).toEqual([]);
  });

  it('读取函数同步抛错：start 不抛出去，结果按失败落 { marketSources: null }', async () => {
    const load = marketApprovalLoad(input(), {}, {
      readMarketSources: () => {
        throw new Error('sync boom');
      },
    });
    const received: ApprovalScreenLoaded[] = [];
    expect(() => load.start((loaded) => received.push(loaded))).not.toThrow();
    await flushed();
    expect(received).toEqual([{ marketSources: null }]);
  });
});
