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
    await readPublishPreview('probe', '1.0.0', 'Ada', 'log', 'patch', '/w/main', 'team', 'public', 's1');
    expect(urls[0]).toContain('workspace=%2Fw%2Fmain');
    expect(urls[0]).toContain('session=s1');
    await readPublishPreview('probe', undefined, undefined, undefined, undefined, '/w/main', undefined, undefined, '');
    expect(urls[1]).not.toContain('session=');
  });
});
