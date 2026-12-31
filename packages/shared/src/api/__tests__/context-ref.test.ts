import { describe, expect, it } from 'vitest';
import {
  buildMarker,
  decodeLenient,
  decodeStrict,
  encodeRef,
  markerBody,
  scanMarkers,
} from '../context-ref.js';

const issue = { kind: 'issue', parts: ['example-team', 'DEMO-PROJ', '#1346'] } as const;

describe('context-ref：@工作台 标记的编解码一个 owner', () => {
  it('★ encodeRef / decodeStrict 往返，空段丢掉', () => {
    expect(encodeRef(issue)).toBe('issue:example-team/DEMO-PROJ/#1346');
    expect(decodeStrict(encodeRef(issue))).toEqual(issue);
    expect(decodeStrict('issue:a//b')).toEqual({ kind: 'issue', parts: ['a', 'b'] });
    expect(decodeStrict('Issue:大写不行')).toBeUndefined();
    expect(decodeStrict(':开头')).toBeUndefined();
    expect(decodeStrict('issue:')).toBeUndefined();
    expect(decodeStrict('没有冒号')).toBeUndefined();
  });

  it('★★ 宽松档只切段不校验 kind；严格档拒掉不合法 kind', () => {
    expect(decodeLenient('Issue:大写不行')).toEqual({ kind: 'Issue', parts: ['大写不行'] });
    expect(decodeLenient('issue:a//b')).toEqual({ kind: 'issue', parts: ['a', 'b'] });
    expect(decodeLenient('乱的')).toBeUndefined();
    expect(decodeLenient('issue:')).toBeUndefined();
    expect(decodeStrict('Issue:大写不行')).toBeUndefined();
  });

  it('★ buildMarker / scanMarkers：裁尾标点、去重、拒掉不合法标记', () => {
    expect(buildMarker(issue)).toBe('@工作台:issue:example-team/DEMO-PROJ/#1346');
    expect(markerBody(encodeRef(issue))).toBe('工作台:issue:example-team/DEMO-PROJ/#1346');
    const other = { kind: 'commit', parts: ['abc123'] };
    expect(scanMarkers(`看 ${buildMarker(issue)}，还有 ${buildMarker(other)} 和 ${buildMarker(issue)}.`)).toEqual([
      issue,
      other,
    ]);
    expect(scanMarkers('@工作台:坏的')).toEqual([]);
    expect(scanMarkers('@别的:issue:a/b')).toEqual([]);
    expect(scanMarkers('')).toEqual([]);
  });
});
