import { describe, expect, it } from 'vitest';
import { publishVersionFactsOf } from '../publish/publish-version';

describe('发布就绪：目标版本矩阵', () => {
  it('没给 version：目标跟着下一版建议走，不产出版本决策', () => {
    expect(publishVersionFactsOf({ localVersion: '1.2.0', nextVersion: '1.2.1', asked: '' })).toMatchObject({
      asked: '',
      decision: undefined,
      target: '1.2.1',
      expected: undefined,
    });
  });

  it('档位按已发布最高与当前版本较高者为基线升一档', () => {
    expect(
      publishVersionFactsOf({ localVersion: '1.4.0', latestPublished: '1.5.0', asked: 'patch' }),
    ).toMatchObject({ decision: { kind: 'resolved', source: 'bump', version: '1.5.1' }, target: '1.5.1', expected: '1.5.1' });
  });

  it('绝对版本：高于已发布且不低于当前才 resolved，否则保留 asked 给调用点报错', () => {
    expect(publishVersionFactsOf({ localVersion: '1.2.0', latestPublished: '2.0.0', asked: '1.5.0' })).toMatchObject({
      decision: { kind: 'not-above-published' },
      target: '1.5.0',
      expected: '1.5.0',
    });
    expect(publishVersionFactsOf({ localVersion: '1.2.0', latestPublished: '2.0.0', asked: '2.1.0' })).toMatchObject({
      decision: { kind: 'resolved', source: 'absolute', version: '2.1.0' },
      target: '2.1.0',
    });
  });

  it('读不到当前版本时档位算不出：target 退回本地版本，expected 缺省', () => {
    expect(publishVersionFactsOf({ localVersion: '', asked: 'minor' })).toMatchObject({
      decision: { kind: 'invalid', source: 'bump' },
      target: '',
      expected: undefined,
    });
  });
});
