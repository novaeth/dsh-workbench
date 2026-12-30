import { describe, expect, it } from 'vitest';
import { placeInjectionLines, scriptFrame, urlTokenHelperLines } from '../script-frame';

const ORIGIN = 'https://oa.example.com';

describe('scriptFrame：页内探针脚本外框', () => {
  it('包好同源守卫、运行时与 token 行，再接主体与收尾', () => {
    const script = scriptFrame(
      {
        origin: ORIGIN,
        auth: {
          source: { kind: 'meta', name: 'csrf' },
          place: { in: 'header', name: 'x-csrf' },
        },
        authLoss: { path: 'code', equals: '002', messagePath: 'msg' },
        headers: { accept: 'application/json' },
      },
      ['  const got = 1;'],
    );
    expect(script.startsWith('(async () => {\n')).toBe(true);
    expect(script).toContain(
      'if (location.origin !== "https://oa.example.com") return { ok: false, code: "not-on-site" };',
    );
    expect(script).toContain('const pick =');
    expect(script).toContain('authLostOf');
    expect(script).toContain('const token = meta === null');
    expect(script).toContain('  const headers = {"accept":"application/json"};');
    expect(script).toContain('  headers["x-csrf"] = "" + token;');
    expect(script.indexOf('const headers')).toBeLessThan(script.indexOf('const got = 1;'));
    expect(script.endsWith('\n  const got = 1;\n})()')).toBe(true);
  });

  it('不带 headers 时不写 headers 行（计划脚本只借外框）', () => {
    const script = scriptFrame({ origin: ORIGIN }, ['  const clock = () => 1;']);
    expect(script).not.toContain('  const headers = {};');
    expect(script).toContain('  const clock = () => 1;');
  });
});

describe('placeInjectionLines / urlTokenHelperLines：凭据放哪', () => {
  it('header / query / body（json 与 form）各给对应的注入行', () => {
    expect(placeInjectionLines({ in: 'header', name: 'authorization', prefix: 'Bearer ' }, true, 'json')).toEqual([
      '  headers["authorization"] = "Bearer " + token;',
    ]);
    expect(placeInjectionLines({ in: 'query', name: 'access_token' }, true, 'json')).toEqual([
      '  url += (url.indexOf("?") === -1 ? "?" : "&") + "access_token=" + encodeURIComponent(token);',
    ]);
    expect(placeInjectionLines({ in: 'body', field: 'csrf' }, true, 'json')).toEqual([
      '  set(body, "csrf", token);',
    ]);
    expect(placeInjectionLines({ in: 'body', field: 'csrf' }, true, 'form')).toEqual(['  body.set("csrf", token);']);
  });

  it('不需要 token 或没有位置时什么也不注入', () => {
    expect(placeInjectionLines(undefined, true, 'json')).toEqual([]);
    expect(placeInjectionLines({ in: 'cookie' }, true, 'json')).toEqual([]);
    expect(placeInjectionLines({ in: 'header', name: 'x' }, false, 'json')).toEqual([]);
    expect(urlTokenHelperLines({ in: 'query', name: 'access_token' }, true)).toEqual([
      '  const withToken = (url) => url + (url.indexOf("?") === -1 ? "?" : "&") + "access_token=" + encodeURIComponent(token);',
    ]);
    expect(urlTokenHelperLines({ in: 'query', name: 'access_token' }, false)).toEqual([
      '  const withToken = (url) => url;',
    ]);
    expect(urlTokenHelperLines(undefined, true)).toEqual(['  const withToken = (url) => url;']);
  });
});