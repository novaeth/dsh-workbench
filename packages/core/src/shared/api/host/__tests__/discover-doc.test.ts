import { describe, expect, it } from 'vitest';
import type { DiscoverDocKind } from '@dsh-workbench/shared/contract/protocol/market-index';
import {
  DISCOVER_DOC_MAX_BYTES,
  createDiscoverDocReader,
  type DiscoverDocSourceResult,
} from '../market/discover-doc';

function sourceOf(
  key: string,
  read: () => DiscoverDocSourceResult | Promise<DiscoverDocSourceResult>,
  calls: { count: number },
) {
  return {
    key,
    read: () => {
      calls.count += 1;
      return read();
    },
  };
}

describe('discoverDocOf：文档取数规则只判一份', () => {
  it('三种来源的文本、空、缺、读不到走同一套结论', async () => {
    const cases: readonly DiscoverDocKind[] = ['readme', 'changelog'];
    for (const kind of cases) {
      for (const prefix of ['git:abc|pkg', 'registry|@a/m|1.0.0', '@a/m\u00001.0.0']) {
        const reader = createDiscoverDocReader();
        expect(
          await reader.read(kind, '1.0.0', sourceOf(`${prefix}-text`, () => ({ state: 'text', text: 'x' }), { count: 0 })),
        ).toEqual({ ok: true, kind, version: '1.0.0', text: 'x' });
        expect(
          await reader.read(kind, '1.0.0', sourceOf(`${prefix}-empty`, () => ({ state: 'text', text: '  \n' }), { count: 0 })),
        ).toEqual({ ok: false, kind, version: '1.0.0', reason: 'missing' });
        expect(
          await reader.read(kind, '1.0.0', sourceOf(`${prefix}-missing`, () => ({ state: 'missing' }), { count: 0 })),
        ).toEqual({ ok: false, kind, version: '1.0.0', reason: 'missing' });
        expect(
          await reader.read(
            kind,
            '1.0.0',
            sourceOf(`${prefix}-unavailable`, () => ({ state: 'unavailable', detail: 'boom' }), { count: 0 }),
          ),
        ).toEqual({ ok: false, kind, version: '1.0.0', reason: 'unavailable', detail: 'boom' });
      }
    }
  });

  it('超限按字节截断，默认上限是 200 KiB', async () => {
    expect(DISCOVER_DOC_MAX_BYTES).toBe(200 * 1024);
    const reader = createDiscoverDocReader({ maxBytes: 4 });
    const doc = await reader.read(
      'readme',
      '1.0.0',
      sourceOf('big', () => ({ state: 'text', text: 'x'.repeat(64) }), { count: 0 }),
    );
    expect(doc.ok).toBe(true);
    if (!doc.ok) return;
    expect(Buffer.byteLength(doc.text)).toBe(4);
  });

  it('同一来源键 + 类型只读一次；类型与来源互不串键', async () => {
    const reader = createDiscoverDocReader();
    const first = { count: 0 };
    const second = { count: 0 };
    await reader.read('readme', '1.0.0', sourceOf('same', () => ({ state: 'text', text: 'a' }), first));
    await reader.read('readme', '1.0.0', sourceOf('same', () => ({ state: 'text', text: 'b' }), first));
    await reader.read('changelog', '1.0.0', sourceOf('same', () => ({ state: 'text', text: 'c' }), second));
    expect(first.count).toBe(1);
    expect(second.count).toBe(1);
  });

  it('读失败不记进缓存，下一次还会再试；读抛错也算读不到', async () => {
    const reader = createDiscoverDocReader();
    const calls = { count: 0 };
    const source = sourceOf(
      'flaky',
      () => (calls.count === 1 ? { state: 'unavailable', detail: '503' } : { state: 'text', text: 'ok' }),
      calls,
    );
    expect(await reader.read('readme', '1.0.0', source)).toEqual({
      ok: false,
      kind: 'readme',
      version: '1.0.0',
      reason: 'unavailable',
      detail: '503',
    });
    expect(await reader.read('readme', '1.0.0', source)).toEqual({
      ok: true,
      kind: 'readme',
      version: '1.0.0',
      text: 'ok',
    });
    expect(calls.count).toBe(2);

    const thrown = await reader.read(
      'readme',
      '1.0.0',
      sourceOf(
        'throws',
        () => {
          throw new Error('炸了');
        },
        { count: 0 },
      ),
    );
    expect(thrown).toEqual({ ok: false, kind: 'readme', version: '1.0.0', reason: 'unavailable', detail: '炸了' });
  });
});
