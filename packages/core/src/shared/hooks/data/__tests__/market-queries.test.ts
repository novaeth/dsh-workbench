import { afterEach, describe, expect, it, vi } from 'vitest';
import { readPublishPreview } from '../market-queries';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(): string[] {
  const urls: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    urls.push(url);
    return { ok: true, status: 200, json: async () => ({ ok: true, preview: null }) } as unknown as Response;
  });
  return urls;
}

describe('readPublishPreview（发布预览查询参数）', () => {
  it('★ session 随预览请求一起发出；没有或为空就不带', async () => {
    const urls = stubFetch();
    await readPublishPreview({
      unit: 'probe',
      version: '1.0.0',
      author: 'Ada',
      changelog: 'log',
      changelogType: 'patch',
      workspace: '/w/main',
      target: 'team',
      source: 'public',
      session: 's1',
    });
    expect(urls[0]).toContain('workspace=%2Fw%2Fmain');
    expect(urls[0]).toContain('session=s1');
    expect(urls[0]).toContain('changelog=log');
    expect(urls[0]).toContain('target=team');
    expect(urls[0]).toContain('source=public');
    await readPublishPreview({ unit: 'probe', workspace: '/w/main', changelog: '   ', session: '' });
    expect(urls[1]).not.toContain('session=');
    expect(urls[1]).not.toContain('changelog=');
  });
});
