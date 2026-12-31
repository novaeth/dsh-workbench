import { describe, expect, it } from 'vitest';
import {
  RELEASE_EXIT_NEEDS_USER,
  RELEASE_EXIT_RESUMABLE,
  needsUserFieldsOf,
  needsUserOutcomeOf,
  releaseOutcomeOf,
  resumableOutcomeOf,
} from '../protocol/release-outcome.js';

describe('release CLI 结果协议：编解码同源', () => {
  it('needsUser 编码字节不变：键顺序、可选 command 与 extra 展开', () => {
    const fields = needsUserFieldsOf('changelog', '缺更新日志', 'pnpm release', { target: 'team', version: '1.2.0' });
    expect(JSON.stringify(needsUserOutcomeOf(fields, 'team'))).toBe(
      '{"ok":false,"target":"team","needsUser":{"step":"changelog","text":"缺更新日志","command":"pnpm release","target":"team","version":"1.2.0"}}',
    );
    expect(needsUserFieldsOf('license', '缺许可证')).toEqual({ step: 'license', text: '缺许可证' });
  });

  it('resumable 编码字节不变', () => {
    const resume = { unit: 'demo', target: 'market', version: '1.0.0', phase: 'index', branch: 'main' };
    expect(JSON.stringify(resumableOutcomeOf('发布中断', resume))).toBe(
      '{"ok":false,"resumable":true,"text":"发布中断","resume":{"unit":"demo","target":"market","version":"1.0.0","phase":"index","branch":"main"}}',
    );
  });

  it('解码：exit 3 拆出归一后的 needs，缺 command 退空串并保留 extra', () => {
    const payload = { ok: false, target: 'team', needsUser: { step: 'login', text: '请登录', registry: 'https://r/' } };
    const outcome = releaseOutcomeOf(RELEASE_EXIT_NEEDS_USER, payload);
    expect(outcome.kind).toBe('needs-user');
    if (outcome.kind !== 'needs-user') return;
    expect(outcome.needs).toEqual({ step: 'login', text: '请登录', command: '', registry: 'https://r/' });
    expect(outcome.payload).toBe(payload);
  });

  it('解码：exit 4 拆出 resume.phase 并保留其他字段', () => {
    const outcome = releaseOutcomeOf(RELEASE_EXIT_RESUMABLE, { ok: false, resumable: true, text: '断在索引', resume: { phase: 'index', unit: 'demo' } });
    expect(outcome.kind).toBe('resumable');
    if (outcome.kind !== 'resumable') return;
    expect(outcome.resume).toEqual({ phase: 'index', unit: 'demo' });
  });

  it('解码：exit 0 / 失败 / 无载荷边界', () => {
    expect(releaseOutcomeOf(0, { ok: true, version: '1.2.0' })).toEqual({ kind: 'done', payload: { ok: true, version: '1.2.0' } });
    expect(releaseOutcomeOf(0, undefined)).toEqual({ kind: 'done' });
    expect(releaseOutcomeOf(RELEASE_EXIT_NEEDS_USER, undefined)).toEqual({ kind: 'failed' });
    expect(releaseOutcomeOf(RELEASE_EXIT_RESUMABLE, undefined)).toEqual({ kind: 'failed' });
    expect(releaseOutcomeOf(1, { ok: false, text: '失败' })).toEqual({ kind: 'failed', payload: { ok: false, text: '失败' } });
  });
});
