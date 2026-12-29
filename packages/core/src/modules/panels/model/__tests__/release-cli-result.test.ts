import { describe, expect, it } from 'vitest';
import { releaseCliResultOf, releaseCliTailOf } from '../publish/release-cli-result';

const resultOf = (exitCode: number | null, stdout = '', stderr = '') => ({ exitCode, stdout, stderr });

describe('release CLI 结果协议：退出码与 JSON 只解一次', () => {
  it('exit 0：成功，带出 JSON 载荷', () => {
    const parsed = releaseCliResultOf(resultOf(0, JSON.stringify({ version: '1.2.0', target: 'team' })));
    expect(parsed.kind).toBe('done');
    expect(parsed.payload).toEqual({ version: '1.2.0', target: 'team' });
  });

  it('exit 0 没有 JSON 也算退出成功（载荷缺省）', () => {
    expect(releaseCliResultOf(resultOf(0)).kind).toBe('done');
    expect(releaseCliResultOf(resultOf(0)).payload).toBeUndefined();
  });

  it('exit 3 + needsUser：待用户，拆出 step / text / command', () => {
    const parsed = releaseCliResultOf(
      resultOf(3, JSON.stringify({ ok: false, needsUser: { step: 'changelog', text: '缺更新日志', command: 'pnpm x' } })),
    );
    expect(parsed).toMatchObject({
      kind: 'needs-user',
      needs: { step: 'changelog', text: '缺更新日志', command: 'pnpm x' },
    });
  });

  it('exit 3 没有 JSON：算失败（不是待用户）', () => {
    expect(releaseCliResultOf(resultOf(3, 'boom')).kind).toBe('failed');
  });

  it('exit 4 + resume：可续，带出阶段', () => {
    const parsed = releaseCliResultOf(resultOf(4, JSON.stringify({ ok: false, text: '断在索引', resume: { phase: 'index' } })));
    expect(parsed).toMatchObject({
      kind: 'resumable',
      resume: { phase: 'index' },
      payload: { text: '断在索引' },
    });
  });

  it('exit 4 没有 JSON：算失败', () => {
    expect(releaseCliResultOf(resultOf(4)).kind).toBe('failed');
  });

  it('其他退出码与非 0 空载荷：失败，保留退出码与原文', () => {
    const parsed = releaseCliResultOf(resultOf(1, 'stdout', 'stderr'));
    expect(parsed.kind).toBe('failed');
    expect(parsed.exitCode).toBe(1);
    expect(parsed.stdout).toBe('stdout');
    expect(parsed.stderr).toBe('stderr');
  });

  it('exit null：失败', () => {
    expect(releaseCliResultOf(resultOf(null)).kind).toBe('failed');
  });

  it('载荷解析沿用从第一个 { 到最后一个 } 的宽容解析', () => {
    const parsed = releaseCliResultOf(resultOf(0, 'log line\n{"json":true}\ntrailing'));
    expect(parsed.payload).toEqual({ json: true });
  });

  it('尾行：按调用点要的行数从 stderr+stdout 取', () => {
    expect(releaseCliTailOf(resultOf(1, 'a\nb\nc\nd\ne\nf\ng', 'x\ny'), 3)).toBe('y | a | b | c | d | e | f | g'.split(' | ').slice(-3).join(' | '));
    expect(releaseCliTailOf(resultOf(1, 'a\nb\nc'), 6)).toBe('a | b | c');
    expect(releaseCliTailOf(resultOf(1, '   '), 3)).toBe('');
  });
});
