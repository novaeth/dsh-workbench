import { describe, expect, it } from 'vitest';
import { createRecordSession, evalPayloadOf, recordEval } from '../diy-record/diy-record-tab';

describe('录制的 eval 指名目标页：页 id 只在这一场里活着', () => {
  it('★★ 记住页 id 之后，每条 eval 都带 --tab；清掉就退回不带', () => {
    const record = createRecordSession();
    record.remember('P1');
    expect(recordEval('1+1', record)).toEqual({
      op: { kind: 'eval', script: evalPayloadOf('1+1') },
      tab: 'P1',
    });

    record.remember(undefined);
    expect(recordEval('1+1', record)).toEqual({ op: { kind: 'eval', script: evalPayloadOf('1+1') } });
  });

  it('★ 空白页 id 当没给（不拿一个空格去指名）', () => {
    const record = createRecordSession();
    record.remember('   ');
    expect(recordEval('1+1', record)).toEqual({ op: { kind: 'eval', script: evalPayloadOf('1+1') } });

    record.remember(' P2 ');
    expect(recordEval('1+1', record)).toEqual({
      op: { kind: 'eval', script: evalPayloadOf('1+1') },
      tab: 'P2',
    });
  });

  it('★ 保留的窗口连站点一起记着：补录时认得出是不是同一站（清掉就一起没）', () => {
    const record = createRecordSession();
    record.remember('P3', 'https://site.example/form');
    expect(record.retained()).toEqual({ tab: 'P3', site: 'https://site.example/form' });

    record.forget();
    expect(record.retained()).toBeNull();
  });
});
