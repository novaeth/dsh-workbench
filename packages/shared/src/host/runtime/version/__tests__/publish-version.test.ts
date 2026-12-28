import { describe, expect, it } from 'vitest';
import { nextPublishVersionOf, publishVersionOf } from '../publish-version';

describe('发布版本决策', () => {
  it('没给版本时给 missing', () => {
    expect(publishVersionOf({ local: '1.8.0', asked: '' })).toEqual({
      kind: 'missing',
      asked: '',
      local: '1.8.0',
    });
  });

  it('bump 关键字按本地版本升档', () => {
    expect(publishVersionOf({ local: '1.8.0', asked: 'patch' })).toEqual({
      kind: 'resolved',
      source: 'bump',
      version: '1.8.1',
    });
    expect(publishVersionOf({ local: '1.8.0', asked: 'minor' })).toEqual({
      kind: 'resolved',
      source: 'bump',
      version: '1.9.0',
    });
    expect(publishVersionOf({ local: '1.8.0', asked: 'major' })).toEqual({
      kind: 'resolved',
      source: 'bump',
      version: '2.0.0',
    });
  });

  it('预发布基线的 patch 落到同核正式版', () => {
    expect(publishVersionOf({ local: '1.8.1-alpha.0', asked: 'patch' })).toEqual({
      kind: 'resolved',
      source: 'bump',
      version: '1.8.1',
    });
    expect(
      publishVersionOf({ local: '1.9.0-alpha.0', latestPublished: '1.9.0-alpha.0', asked: 'patch' }),
    ).toEqual({ kind: 'resolved', source: 'bump', version: '1.9.0' });
  });

  it('bump 关键字以本地版本与已发布最高版本中较高者为基线', () => {
    expect(publishVersionOf({ local: '1.8.0', latestPublished: '1.9.0', asked: 'minor' })).toEqual({
      kind: 'resolved',
      source: 'bump',
      version: '1.10.0',
    });
    expect(publishVersionOf({ local: '1.0.0', latestPublished: '2.0.0', asked: 'patch' })).toEqual({
      kind: 'resolved',
      source: 'bump',
      version: '2.0.1',
    });
    expect(publishVersionOf({ local: '2.0.0', latestPublished: '1.8.0', asked: 'patch' })).toEqual({
      kind: 'resolved',
      source: 'bump',
      version: '2.0.1',
    });
  });

  it('绝对版本严格高于已发布最高版本且不低于本地版本', () => {
    expect(publishVersionOf({ local: '1.8.0', latestPublished: '1.9.0', asked: '1.9.1' })).toEqual({
      kind: 'resolved',
      source: 'absolute',
      version: '1.9.1',
    });
    expect(publishVersionOf({ local: '1.9.0', latestPublished: '1.8.0', asked: '1.9.0' })).toEqual({
      kind: 'resolved',
      source: 'absolute',
      version: '1.9.0',
    });
    expect(
      publishVersionOf({
        local: '1.8.1-alpha.0',
        latestPublished: '1.8.1-alpha.0',
        asked: '1.8.1-alpha.1',
      }),
    ).toEqual({ kind: 'resolved', source: 'absolute', version: '1.8.1-alpha.1' });
  });

  it('绝对版本等于或低于已发布最高版本时拒绝', () => {
    expect(publishVersionOf({ local: '1.8.0', latestPublished: '1.9.0', asked: '1.9.0' })).toEqual({
      kind: 'not-above-published',
      asked: '1.9.0',
      local: '1.8.0',
      latestPublished: '1.9.0',
      source: 'absolute',
    });
    expect(publishVersionOf({ local: '1.8.0', latestPublished: '1.9.0', asked: '1.8.5' })).toEqual({
      kind: 'not-above-published',
      asked: '1.8.5',
      local: '1.8.0',
      latestPublished: '1.9.0',
      source: 'absolute',
    });
  });

  it('绝对版本低于本地版本时拒绝', () => {
    expect(publishVersionOf({ local: '2.0.0', latestPublished: '1.8.0', asked: '1.9.0' })).toEqual({
      kind: 'below-local',
      asked: '1.9.0',
      local: '2.0.0',
      latestPublished: '1.8.0',
      source: 'absolute',
    });
  });

  it('非法版本给 invalid；关键字在本地版本非法时也判 invalid', () => {
    expect(publishVersionOf({ local: '1.8.0', asked: 'abc' })).toEqual({
      kind: 'invalid',
      asked: 'abc',
      local: '1.8.0',
      source: 'absolute',
    });
    expect(publishVersionOf({ local: 'abc', asked: 'patch' })).toEqual({
      kind: 'invalid',
      asked: 'patch',
      local: 'abc',
      source: 'bump',
    });
  });

  it('缺已发布最高版本时按没有已发布约束处理', () => {
    expect(publishVersionOf({ local: '1.8.0', latestPublished: '', asked: '1.9.0' })).toEqual({
      kind: 'resolved',
      source: 'absolute',
      version: '1.9.0',
    });
    expect(publishVersionOf({ local: '1.8.0', asked: '1.8.1' })).toEqual({
      kind: 'resolved',
      source: 'absolute',
      version: '1.8.1',
    });
  });
});

describe('下一个可用发布版本', () => {
  it('没有市场发布记录时用本地版本，本地已发布则试下一档', () => {
    expect(nextPublishVersionOf({ local: '0.0.0', published: [] })).toBe('0.0.0');
    expect(nextPublishVersionOf({ local: '0.0.0', published: ['0.0.0'] })).toBe('0.0.1');
    expect(
      nextPublishVersionOf({ local: '1.0.0', published: ['1.0.0', '2.0.0'] }),
    ).toBe('2.0.1');
  });

  it('本地高于已发布最高版本且未发布时仍以本地为建议', () => {
    expect(nextPublishVersionOf({ local: '2.0.0', published: ['1.0.0'] })).toBe('2.0.0');
    expect(nextPublishVersionOf({ local: '1.0.0', published: ['not-a-version'] })).toBe('1.0.0');
  });

  it('预发布基线给 patch 落到同核正式版', () => {
    expect(
      nextPublishVersionOf({ local: '1.8.1-alpha.0', published: ['1.8.1-alpha.0'] }),
    ).toBe('1.8.1');
  });

  it('已发布最高版本比本地高时从已发布最高版本起算', () => {
    expect(
      nextPublishVersionOf({ local: '1.0.0', published: ['1.0.0', '1.1.0-beta.0'] }),
    ).toBe('1.1.0');
  });

  it('taken 让基线或候选被占用时继续试下一档', () => {
    expect(
      nextPublishVersionOf({
        local: '1.0.0',
        published: ['2.0.0'],
        taken: (version) => version === '2.0.1',
      }),
    ).toBe('2.1.0');
    expect(
      nextPublishVersionOf({ local: '2.0.0', published: ['1.0.0'], taken: (version) => version === '2.0.0' }),
    ).toBe('2.0.1');
  });

  it('候选都被占用或本地版本非法时给不出建议', () => {
    expect(
      nextPublishVersionOf({ local: '1.0.0', published: ['1.0.0'], taken: () => true }),
    ).toBeUndefined();
    expect(nextPublishVersionOf({ local: 'abc', published: ['1.0.0'] })).toBeUndefined();
  });
});
