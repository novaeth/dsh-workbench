import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Translate } from '@dsh-workbench/shared';
import { zh } from '@dsh-workbench/shared';
import type { MarketSourcesPayload, PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';
import { readMarketSources, readPublishPreview } from '@/shared/hooks/data/market-queries';
import { DIY_PUBLISH_TOOL, MARKET_DISABLE_TOOL, MARKET_ENABLE_TOOL } from '@/modules/panels/client';
import { shellApprovalDetail } from '../approval-detail';

const cells = vi.hoisted(() => ({
  cursor: 0,
  values: [] as unknown[],
  refs: [] as Array<{ current: unknown }>,
  deps: [] as Array<readonly unknown[] | undefined>,
  cleanups: [] as Array<(() => void) | undefined>,
  pending: [] as Array<{ at: number; effect: () => unknown }>,
}));

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const at = cells.cursor;
      cells.cursor += 1;
      if (!(at in cells.values)) {
        cells.values[at] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
      }
      const set = (next: unknown): void => {
        cells.values[at] =
          typeof next === 'function' ? (next as (previous: unknown) => unknown)(cells.values[at]) : next;
      };
      return [cells.values[at], set];
    },
    useRef: (initial: unknown) => {
      const at = cells.cursor;
      cells.cursor += 1;
      if (cells.refs[at] === undefined) cells.refs[at] = { current: initial };
      return cells.refs[at];
    },
    useEffect: (effect: () => unknown, deps?: readonly unknown[]) => {
      const at = cells.cursor;
      cells.cursor += 1;
      const previous = cells.deps[at];
      const changed =
        previous === undefined ||
        deps === undefined ||
        deps.length !== previous.length ||
        deps.some((dep, index) => !Object.is(dep, previous[index]));
      cells.deps[at] = deps;
      if (changed) cells.pending.push({ at, effect });
    },
  };
});

vi.mock('@/shared/hooks/data/market-queries', () => ({
  readPublishPreview: vi.fn(),
  readMarketSources: vi.fn(),
}));

const t: Translate = (key, params) => {
  const template = (zh as Record<string, string>)[key] ?? key;
  return Object.entries(params ?? {}).reduce(
    (text, [name, value]) => text.replace(`{${name}}`, String(value)),
    template,
  );
};

interface SeatNode {
  readonly props?: {
    readonly rows?: readonly { readonly label: string; readonly value: unknown }[];
  };
}

interface SeatElement {
  readonly type: (props: Record<string, unknown>) => unknown;
  readonly props: Record<string, unknown>;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

async function flushed(): Promise<void> {
  for (let turn = 0; turn < 12; turn += 1) await Promise.resolve();
}

function seatOf(tool: string, args: Record<string, unknown>, workspace?: string, session?: string): SeatElement {
  return shellApprovalDetail({ tool, args }, t, undefined, undefined, workspace, session) as unknown as SeatElement;
}

function render(node: SeatElement): SeatNode {
  cells.cursor = 0;
  const result = node.type(node.props) as SeatNode;
  const pending = cells.pending;
  cells.pending = [];
  for (const { at, effect } of pending) {
    const cleanup = cells.cleanups[at];
    if (cleanup !== undefined) cleanup();
    const next = effect();
    cells.cleanups[at] = typeof next === 'function' ? (next as () => void) : undefined;
  }
  return result;
}

type Row = { readonly label: string; readonly value: unknown };

function rowsOf(node: SeatNode): readonly Row[] {
  return node.props?.rows ?? [];
}

function valueOf(node: SeatNode, key: string): unknown {
  return rowsOf(node).find((row) => row.label === t(key))?.value;
}

const PREVIEW_A: PublishPreview = {
  name: '@demo/alpha',
  version: '1.0.0',
  author: 'Ada <ada@example.com>',
  labels: ['旧标签'],
  category: '旧分类',
  claim: { state: 'owned', owner: 'Old Owner' },
  market: {
    url: 'https://git.example/old.git',
    ref: 'main',
    indexPath: 'market',
    artifactPath: 'artifacts/old',
    files: ['dist'],
    nextVersion: '1.1.0',
  },
};

const PREVIEW_B: PublishPreview = {
  name: '@demo/beta',
  version: '2.0.0',
  author: 'Bob <bob@example.com>',
  labels: ['新标签'],
  category: '新分类',
};

const MARKET_PAYLOAD: MarketSourcesPayload = {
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

beforeEach(() => {
  cells.cursor = 0;
  cells.values = [];
  cells.refs = [];
  cells.deps = [];
  cells.cleanups = [];
  cells.pending = [];
  vi.mocked(readPublishPreview).mockReset();
  vi.mocked(readMarketSources).mockReset();
});

describe('审批详情的加载状态：key 一变就当次渲染丢掉旧值', () => {
  it('★ 切到另一个审批：当次渲染就是读取中，不再出现旧预览的版本 / 作者 / 标签 / 分类 / 认领 / 市场信息', async () => {
    const first = deferred<Awaited<ReturnType<typeof readPublishPreview>>>();
    const second = deferred<Awaited<ReturnType<typeof readPublishPreview>>>();
    let call = 0;
    vi.mocked(readPublishPreview).mockImplementation(() => {
      call += 1;
      return call === 1 ? first.promise : second.promise;
    });

    const argsA = { unit: 'alpha', target: 'market' };
    const argsB = { unit: 'beta', target: 'market' };
    const mounted = render(seatOf(DIY_PUBLISH_TOOL, argsA, '/w/repo', 's1'));
    expect(valueOf(mounted, 'approval.publish.module')).toBe(t('approval.publish.reading'));

    first.resolve({ ok: true, preview: PREVIEW_A });
    await flushed();
    const loadedA = render(seatOf(DIY_PUBLISH_TOOL, argsA, '/w/repo', 's1'));
    expect(valueOf(loadedA, 'approval.publish.module')).toBe('@demo/alpha');
    expect(valueOf(loadedA, 'approval.publish.owner')).toBe('Old Owner');

    const switched = render(seatOf(DIY_PUBLISH_TOOL, argsB, '/w/repo', 's1'));
    expect(valueOf(switched, 'approval.publish.module')).toBe(t('approval.publish.reading'));
    expect(valueOf(switched, 'approval.publish.version')).toBe(t('approval.publish.reading'));
    expect(valueOf(switched, 'approval.publish.author')).toBe(t('approval.publish.reading'));
    expect(valueOf(switched, 'approval.publish.labels')).toBe(t('approval.publish.reading'));
    expect(valueOf(switched, 'approval.publish.category')).toBe(t('approval.publish.reading'));
    expect(valueOf(switched, 'approval.publish.owner')).toBeUndefined();
    expect(valueOf(switched, 'approval.publish.repo')).toBeUndefined();
    expect(JSON.stringify(rowsOf(switched))).not.toContain('@demo/alpha');
    expect(JSON.stringify(rowsOf(switched))).not.toContain('Old Owner');
    expect(JSON.stringify(rowsOf(switched))).not.toContain('旧标签');
    expect(JSON.stringify(rowsOf(switched))).not.toContain('旧分类');
    expect(JSON.stringify(rowsOf(switched))).not.toContain('git.example/old.git');

    second.resolve({ ok: true, preview: PREVIEW_B });
    await flushed();
    const loadedB = render(seatOf(DIY_PUBLISH_TOOL, argsB, '/w/repo', 's1'));
    expect(valueOf(loadedB, 'approval.publish.module')).toBe('@demo/beta');
    expect(valueOf(loadedB, 'approval.publish.version')).toBe('2.0.0');
    expect(valueOf(loadedB, 'approval.publish.author')).toBe('Bob <bob@example.com>');
    expect(valueOf(loadedB, 'approval.publish.labels')).toBe('新标签');
    expect(valueOf(loadedB, 'approval.publish.category')).toBe('新分类');
    expect(call).toBe(2);
  });

  it('★ 新读取失败：落到现有空预览 fallback，不残留上一份审批的上下文', async () => {
    const first = deferred<Awaited<ReturnType<typeof readPublishPreview>>>();
    const second = deferred<Awaited<ReturnType<typeof readPublishPreview>>>();
    let call = 0;
    vi.mocked(readPublishPreview).mockImplementation(() => {
      call += 1;
      return call === 1 ? first.promise : second.promise;
    });

    const argsA = { unit: 'alpha', target: 'market' };
    const argsB = { unit: 'beta', target: 'market' };
    render(seatOf(DIY_PUBLISH_TOOL, argsA));
    first.resolve({ ok: true, preview: PREVIEW_A });
    await flushed();
    const loadedA = render(seatOf(DIY_PUBLISH_TOOL, argsA));
    expect(valueOf(loadedA, 'approval.publish.module')).toBe('@demo/alpha');

    render(seatOf(DIY_PUBLISH_TOOL, argsB));
    second.reject(new Error('boom'));
    await flushed();
    const failed = render(seatOf(DIY_PUBLISH_TOOL, argsB));
    expect(valueOf(failed, 'approval.publish.module')).toBe('beta');
    expect(valueOf(failed, 'approval.publish.version')).toBe('—');
    expect(valueOf(failed, 'approval.publish.author')).toBe(t('approval.publish.authorMissing'));
    expect(valueOf(failed, 'approval.publish.labels')).toBe(t('approval.publish.labelsNone'));
    expect(valueOf(failed, 'approval.publish.category')).toBe(t('approval.publish.categoryMissing'));
    expect(valueOf(failed, 'approval.publish.owner')).toBeUndefined();
    expect(JSON.stringify(rowsOf(failed))).not.toContain('@demo/alpha');
    expect(JSON.stringify(rowsOf(failed))).not.toContain('Old Owner');
  });

  it('★ 新读取同步抛错：详情不抛出去，落到空预览 fallback，不残留旧审批', async () => {
    let call = 0;
    vi.mocked(readPublishPreview).mockImplementation(() => {
      call += 1;
      if (call === 1) return Promise.resolve({ ok: true, preview: PREVIEW_A });
      throw new Error('sync boom');
    });

    const argsA = { unit: 'alpha', target: 'market' };
    const argsB = { unit: 'beta', target: 'market' };
    render(seatOf(DIY_PUBLISH_TOOL, argsA));
    await flushed();
    const loadedA = render(seatOf(DIY_PUBLISH_TOOL, argsA));
    expect(valueOf(loadedA, 'approval.publish.module')).toBe('@demo/alpha');

    expect(() => render(seatOf(DIY_PUBLISH_TOOL, argsB))).not.toThrow();
    await flushed();
    const failed = render(seatOf(DIY_PUBLISH_TOOL, argsB));
    expect(valueOf(failed, 'approval.publish.module')).toBe('beta');
    expect(valueOf(failed, 'approval.publish.version')).toBe('—');
    expect(valueOf(failed, 'approval.publish.owner')).toBeUndefined();
    expect(JSON.stringify(rowsOf(failed))).not.toContain('@demo/alpha');
    expect(JSON.stringify(rowsOf(failed))).not.toContain('Old Owner');
  });

  it('★ 同一 key 反复渲染不重读：每次渲染新建加载工厂也只有一次读取', async () => {
    const pending = deferred<Awaited<ReturnType<typeof readPublishPreview>>>();
    vi.mocked(readPublishPreview).mockImplementation(() => pending.promise);

    const args = { unit: 'alpha', target: 'market' };
    render(seatOf(DIY_PUBLISH_TOOL, args, '/w/repo', 's1'));
    render(seatOf(DIY_PUBLISH_TOOL, args, '/w/repo', 's1'));
    expect(readPublishPreview).toHaveBeenCalledTimes(1);

    pending.resolve({ ok: true, preview: PREVIEW_A });
    await flushed();
    const loaded = render(seatOf(DIY_PUBLISH_TOOL, args, '/w/repo', 's1'));
    expect(valueOf(loaded, 'approval.publish.module')).toBe('@demo/alpha');

    const sameKey = render(
      seatOf(DIY_PUBLISH_TOOL, { ...args, labels: ['甲'], category: '别的', refresh: true }, '/w/repo', 's1'),
    );
    expect(valueOf(sameKey, 'approval.publish.module')).toBe('@demo/alpha');
    expect(readPublishPreview).toHaveBeenCalledTimes(1);
  });

  it('★ 旧 key 的晚到结果不回来；新 key 的结果先到，旧结果再到也不覆盖', async () => {
    const first = deferred<Awaited<ReturnType<typeof readPublishPreview>>>();
    const second = deferred<Awaited<ReturnType<typeof readPublishPreview>>>();
    let call = 0;
    vi.mocked(readPublishPreview).mockImplementation(() => {
      call += 1;
      return call === 1 ? first.promise : second.promise;
    });

    const argsA = { unit: 'alpha' };
    const argsB = { unit: 'beta' };
    render(seatOf(DIY_PUBLISH_TOOL, argsA));
    const switched = render(seatOf(DIY_PUBLISH_TOOL, argsB));
    expect(valueOf(switched, 'approval.publish.module')).toBe(t('approval.publish.reading'));

    first.resolve({ ok: true, preview: PREVIEW_A });
    await flushed();
    const stillReading = render(seatOf(DIY_PUBLISH_TOOL, argsB));
    expect(valueOf(stillReading, 'approval.publish.module')).toBe(t('approval.publish.reading'));

    second.resolve({ ok: true, preview: PREVIEW_B });
    await flushed();
    const loadedB = render(seatOf(DIY_PUBLISH_TOOL, argsB));
    expect(valueOf(loadedB, 'approval.publish.module')).toBe('@demo/beta');

    first.resolve({ ok: true, preview: PREVIEW_A });
    await flushed();
    const afterLate = render(seatOf(DIY_PUBLISH_TOOL, argsB));
    expect(valueOf(afterLate, 'approval.publish.module')).toBe('@demo/beta');
    expect(readPublishPreview).toHaveBeenCalledTimes(2);
  });

  it('★ A→B→A：切回之前加载过的 key 也先读取中，不恢复上一轮的旧预览', async () => {
    const first = deferred<Awaited<ReturnType<typeof readPublishPreview>>>();
    const second = deferred<Awaited<ReturnType<typeof readPublishPreview>>>();
    const third = deferred<Awaited<ReturnType<typeof readPublishPreview>>>();
    let call = 0;
    vi.mocked(readPublishPreview).mockImplementation(() => {
      call += 1;
      return call === 1 ? first.promise : call === 2 ? second.promise : third.promise;
    });

    const argsA = { unit: 'alpha', target: 'market' };
    const argsB = { unit: 'beta', target: 'market' };
    render(seatOf(DIY_PUBLISH_TOOL, argsA));
    first.resolve({ ok: true, preview: PREVIEW_A });
    await flushed();
    const loadedA = render(seatOf(DIY_PUBLISH_TOOL, argsA));
    expect(valueOf(loadedA, 'approval.publish.module')).toBe('@demo/alpha');

    render(seatOf(DIY_PUBLISH_TOOL, argsB));
    const back = render(seatOf(DIY_PUBLISH_TOOL, argsA));
    expect(valueOf(back, 'approval.publish.module')).toBe(t('approval.publish.reading'));
    expect(JSON.stringify(rowsOf(back))).not.toContain('@demo/alpha');
    expect(JSON.stringify(rowsOf(back))).not.toContain('Old Owner');
    expect(call).toBe(3);

    third.resolve({ ok: true, preview: PREVIEW_A });
    await flushed();
    const reloaded = render(seatOf(DIY_PUBLISH_TOOL, argsA));
    expect(valueOf(reloaded, 'approval.publish.module')).toBe('@demo/alpha');
    expect(valueOf(reloaded, 'approval.publish.owner')).toBe('Old Owner');
  });

  it('★ 市场来源 key 固定：首次读取中，回来后显示来源，同一座再渲染不重读', async () => {
    const pending = deferred<Awaited<ReturnType<typeof readMarketSources>>>();
    vi.mocked(readMarketSources).mockImplementation(() => pending.promise);

    const reading = render(seatOf(MARKET_ENABLE_TOOL, { id: 'team' }));
    expect(valueOf(reading, 'approval.market.source')).toBe(t('approval.market.reading'));
    expect(valueOf(reading, 'approval.market.url')).toBe(t('approval.market.reading'));

    pending.resolve({ ok: true, sources: MARKET_PAYLOAD.sources, selected: 'team' });
    await flushed();
    const loaded = render(seatOf(MARKET_ENABLE_TOOL, { id: 'team' }));
    expect(valueOf(loaded, 'approval.market.source')).toBe('团队（team）');
    expect(valueOf(loaded, 'approval.market.url')).toBe('https://git.example/wb/market.git');

    const switched = render(seatOf(MARKET_DISABLE_TOOL, { id: 'team' }));
    expect(valueOf(switched, 'approval.market.source')).toBe('团队（team）');
    expect(readMarketSources).toHaveBeenCalledTimes(1);
  });
});
