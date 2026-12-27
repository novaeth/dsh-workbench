import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiResponse } from '@dsh-workbench/shared';
import type {
  BundleInspectionPayload,
  BundleInspectionAccepted,
  BundleInspectionPlugin,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { readBundleInspection } from '@/shared/hooks/data/bundle-queries';
import { INSPECT_TIMEOUT_MS, inspectBundle, inspectionSettleOf } from '../add/use-add-module';

vi.mock('@/shared/hooks/data/bundle-queries', () => ({
  readBundleInspection: vi.fn(),
  readBundleRegistries: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(readBundleInspection).mockReset();
  vi.useRealTimers();
});

const ACCEPTED: BundleInspectionAccepted = {
  status: 'accepted',
  kind: 'registry',
  name: '@a/m',
  version: '1.0.0',
  bundle: null,
  registry: 'https://registry.npmjs.org/',
};

const accept = (inspection: BundleInspectionAccepted | BundleInspectionPlugin): ApiResponse<BundleInspectionPayload> => ({
  ok: true,
  inspection,
});

function pending<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

describe('添加模块：预检卡死要有界（原本无 catch、无超时）', () => {
  it('★ 有界超时是 20s，导出成常量', () => {
    expect(INSPECT_TIMEOUT_MS).toBe(20_000);
  });

  it('★ 请求挂住：到点折成超时态，不再一直「正在检查…」', async () => {
    vi.useFakeTimers();
    vi.mocked(readBundleInspection).mockReturnValueOnce(pending<ApiResponse<BundleInspectionPayload>>());

    const run = inspectBundle('@a/m', undefined);
    let settled: unknown = null;
    void run.then((value) => {
      settled = value;
    });

    await vi.advanceTimersByTimeAsync(INSPECT_TIMEOUT_MS - 1);
    expect(settled).toBeNull();

    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toEqual({ kind: 'timeout' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('★ 请求直接 reject：当场折成超时态（不许卡在 inspecting）', async () => {
    vi.mocked(readBundleInspection).mockRejectedValueOnce(new Error('offline'));

    await expect(inspectBundle('@a/m', undefined)).resolves.toEqual({ kind: 'timeout' });
  });

  it('宿主回 ok:false：折成失败并留下宿主原话', async () => {
    vi.mocked(readBundleInspection).mockResolvedValueOnce({
      ok: false,
      error: { code: 'inspect', message: '宿主不认这个 spec' },
    });

    await expect(inspectBundle('@a/m', undefined)).resolves.toEqual({
      kind: 'failed',
      message: '宿主不认这个 spec',
    });
  });

  it('正常认下来 / 拒掉：结果原样带着', async () => {
    vi.mocked(readBundleInspection).mockResolvedValueOnce(accept(ACCEPTED));
    await expect(inspectBundle('@a/m', undefined)).resolves.toEqual({ kind: 'accepted', inspection: ACCEPTED });

    vi.mocked(readBundleInspection).mockResolvedValueOnce({
      ok: true,
      inspection: { status: 'refused', problem: 'not-found', reason: '没这个包' },
    });
    await expect(inspectBundle('@a/m', undefined)).resolves.toEqual({
      kind: 'refused',
      problem: 'not-found',
      reason: '没这个包',
    });
  });
});

describe('预检结果折成界面状态：超时 / 失败都回 idle 由主按钮重试', () => {
  const timeoutText = '识别超时，请重试。';

  it('★ 超时 → 失败文案用新键的文案', () => {
    expect(inspectionSettleOf({ kind: 'timeout' }, timeoutText)).toEqual({ kind: 'failure', message: timeoutText });
  });

  it('宿主错误 → 失败文案用宿主原话', () => {
    expect(inspectionSettleOf({ kind: 'failed', message: 'boom' }, timeoutText)).toEqual({
      kind: 'failure',
      message: 'boom',
    });
  });

  it('预检拒掉 → 问题态', () => {
    expect(inspectionSettleOf({ kind: 'refused', problem: 'not-found', reason: '没这个包' }, timeoutText)).toEqual({
      kind: 'problem',
      problem: { problem: 'not-found', reason: '没这个包' },
    });
  });

  it('认下来 → 交给预览', () => {
    expect(inspectionSettleOf({ kind: 'accepted', inspection: ACCEPTED }, timeoutText)).toEqual({
      kind: 'inspection',
      inspection: ACCEPTED,
    });
  });
});
