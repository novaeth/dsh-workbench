import { describe, expect, it } from 'vitest';
import { canonicalOriginOf, originOfUrl, originProblemOf } from '../site-origin.js';

describe('site-origin', () => {
  it('★ 接受边界：http(s) 站点根，尾斜杠归到同一规则、凭据另报', () => {
    expect(originProblemOf('https://oa.example.com')).toBeUndefined();
    expect(originProblemOf('https://oa.example.com/')).toBeUndefined();
    expect(originProblemOf('https://oa.example.com/oa')).toContain('站点根');
    expect(originProblemOf('https://oa.example.com/?a=1')).toContain('站点根');
    expect(originProblemOf('https://oa.example.com/#x')).toContain('站点根');
    expect(originProblemOf('https://u:p@oa.example.com')).toContain('用户名 / 密码');
    expect(originProblemOf('ftp://oa.example.com')).toContain('http / https');
    expect(originProblemOf('not a url')).toContain('合法 URL');
    expect(originProblemOf('  ')).toBe('origin 不能为空');
  });

  it('★ 规范化：尾斜杠、大小写 host、默认端口与非法形状', () => {
    expect(canonicalOriginOf('https://OA.Example.com:443/')).toBe('https://oa.example.com');
    expect(canonicalOriginOf('http://oa.example.com:80')).toBe('http://oa.example.com');
    expect(canonicalOriginOf('https://oa.example.com/oa')).toBeUndefined();
    expect(canonicalOriginOf('javascript:alert(1)')).toBeUndefined();
    expect(canonicalOriginOf('file:///tmp/x')).toBeUndefined();
    expect(canonicalOriginOf('https://u:p@oa.example.com')).toBeUndefined();
  });

  it('★ 请求 URL 归 origin：带 path 收，非 http(s) 与非法形状拒', () => {
    expect(originOfUrl('https://oa.example.com/api/list?x=1')).toBe('https://oa.example.com');
    expect(originOfUrl('https://oa.example.com/')).toBe('https://oa.example.com');
    expect(originOfUrl('javascript:alert(1)')).toBeUndefined();
    expect(originOfUrl('file:///tmp/x')).toBeUndefined();
    expect(originOfUrl('not a url')).toBeUndefined();
  });
});
