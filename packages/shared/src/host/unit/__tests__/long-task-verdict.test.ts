import { describe, expect, it } from 'vitest';
import {
  answerRefusalOf,
  recheckRefusalOf,
  seenRefusalOf,
  stopVerdictOf,
} from '../long-task-verdict.js';

describe('long-task-verdict：四种动作共用一套拒绝文案', () => {
  it('★ 同一批共享 kind 在四种动作里是同一句', () => {
    const stopNotFound = stopVerdictOf({ kind: 'not-found' }, 'user');
    expect(answerRefusalOf({ kind: 'not-found' })).toEqual({ ok: false, text: stopNotFound.text });
    expect(seenRefusalOf({ kind: 'not-found' })).toEqual({ ok: false, text: stopNotFound.text });

    const stopStopping = stopVerdictOf(
      { kind: 'already-stopping', unit: 'inventory', id: 'run-1', target: 'env-prod' },
      'user',
    );
    expect(recheckRefusalOf({ kind: 'stopping' }, 'check')).toEqual({ ok: false, text: stopStopping.text });
    expect(recheckRefusalOf({ kind: 'stopping' }, 'confirm')).toEqual({ ok: false, text: stopStopping.text });
  });

  it('answer：缺必填项拼接字段名，别的空回执按各自口径', () => {
    expect(
      answerRefusalOf({
        kind: 'missing-fields',
        fields: [
          { key: 'who', label: '谁', required: true },
          { key: 'why', label: '原因', required: true },
        ],
      }),
    ).toEqual({ ok: false, text: '回执未提交，还差必填项：谁、原因。' });
    expect(answerRefusalOf({ kind: 'no-fields' })).toEqual({ ok: false, text: '这一步没有回执表单。' });
  });

  it('recheck / seen：动作词随 intent 变，seen 未结束按自己的句子', () => {
    expect(recheckRefusalOf({ kind: 'settled', status: 'ok' }, 'check')).toEqual({
      ok: false,
      text: '这条任务已经结束，不能再复查。',
    });
    expect(recheckRefusalOf({ kind: 'settled', status: 'ok' }, 'confirm')).toEqual({
      ok: false,
      text: '这条任务已经结束，不能再按「我已处理」。',
    });
    expect(seenRefusalOf({ kind: 'not-settled' })).toEqual({
      ok: false,
      text: '这条任务还在运行，结束后才能标记为已查看。',
    });
  });
});
