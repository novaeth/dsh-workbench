import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiResponse } from '@dsh-workbench/shared';
import type { DiscoverDoc, InstalledPackageInfo } from '@dsh-workbench/shared/contract/protocol/market-index';
import { readInstalledInfo, readMarketDoc } from '@/shared/hooks/data/market-queries';
import { loadDiscoverDoc } from '../discover/discover-doc';
import { nextLoadedInfo, readInstalledInfoSafely } from '../market/use-installed-info';

vi.mock('@/shared/hooks/data/market-queries', () => ({
  readMarketDoc: vi.fn(),
  readInstalledInfo: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(readMarketDoc).mockReset();
  vi.mocked(readInstalledInfo).mockReset();
});

const DOC: DiscoverDoc = { ok: true, kind: 'readme', version: '1.0.0', text: '# hello' };

describe('发现页文档读 reject：不许永远停在「正在读取…」', () => {
  it('读成功就返回文档', async () => {
    vi.mocked(readMarketDoc).mockResolvedValueOnce({ ok: true, doc: DOC });

    await expect(loadDiscoverDoc('@a/m', '1.0.0', 'readme')).resolves.toEqual(DOC);
  });

  it('宿主说没有文档时照旧区分 missing', async () => {
    const missing: DiscoverDoc = { ok: false, kind: 'readme', version: '1.0.0', reason: 'missing' };
    vi.mocked(readMarketDoc).mockResolvedValueOnce({ ok: true, doc: missing });

    await expect(loadDiscoverDoc('@a/m', '1.0.0', 'readme')).resolves.toEqual(missing);
  });

  it('★ 接口回 ok:false → 折成「读不到」，把宿主的原话带上', async () => {
    const response: ApiResponse<{ readonly doc: DiscoverDoc }> = {
      ok: false,
      error: { code: 'read', message: '宿主没读出来' },
    };
    vi.mocked(readMarketDoc).mockResolvedValueOnce(response);

    const doc = await loadDiscoverDoc('@a/m', '1.0.0', 'readme');

    expect(doc.ok).toBe(false);
    expect(doc).toMatchObject({ kind: 'readme', version: '1.0.0', reason: 'unavailable', detail: '宿主没读出来' });
  });

  it('★ reject → 折成「读不到」并把原因带上（不是继续加载中）', async () => {
    vi.mocked(readMarketDoc).mockRejectedValueOnce(new Error('offline'));

    const doc = await loadDiscoverDoc('@a/m', '1.0.0', 'readme');

    expect(doc.ok).toBe(false);
    expect(doc).toMatchObject({ kind: 'readme', version: '1.0.0', reason: 'unavailable' });
    if (!doc.ok) expect(doc.detail).toContain('offline');
  });
});

const INFO: InstalledPackageInfo = { pkg: '@a/m', version: '1.0.0', keywords: [] };

describe('已安装信息读 reject：失败与「没有信息」要分得开', () => {
  it('读成功：有信息就是有信息', async () => {
    vi.mocked(readInstalledInfo).mockResolvedValueOnce({ ok: true, info: INFO });

    await expect(readInstalledInfoSafely('@a/m')).resolves.toEqual({ kind: 'info', info: INFO });
  });

  it('读成功但宿主没有信息：这就是「没有信息」，不是失败', async () => {
    vi.mocked(readInstalledInfo).mockResolvedValueOnce({ ok: true, info: null });

    await expect(readInstalledInfoSafely('@a/m')).resolves.toEqual({ kind: 'info', info: null });
  });

  it('★ 接口回 ok:false → 失败', async () => {
    vi.mocked(readInstalledInfo).mockResolvedValueOnce({
      ok: false,
      error: { code: 'read', message: '读不到' },
    });

    await expect(readInstalledInfoSafely('@a/m')).resolves.toEqual({ kind: 'failed' });
  });

  it('★ reject → 失败', async () => {
    vi.mocked(readInstalledInfo).mockRejectedValueOnce(new Error('offline'));

    await expect(readInstalledInfoSafely('@a/m')).resolves.toEqual({ kind: 'failed' });
  });

  it('★ 失败时保留上一次成功读到的值，不把已知信息擦成「没有」', () => {
    const previous = { pkg: '@a/m', info: INFO };

    expect(nextLoadedInfo(previous, '@a/m', { kind: 'failed' })).toEqual(previous);
    expect(nextLoadedInfo(previous, '@a/m', { kind: 'info', info: null })).toEqual({ pkg: '@a/m', info: null });
    expect(nextLoadedInfo(null, '@a/m', { kind: 'failed' })).toBeNull();
  });
});
