import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { readJsonAttempt, readJsonObject, readJsonValue } from '../fs/read-json.js';

const dir = mkdtempSync(join(tmpdir(), 'dsh-wb-read-json-'));

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function fileWith(name: string, content: string): string {
  const file = join(dir, name);
  writeFileSync(file, content);
  return file;
}

describe('readJsonAttempt / readJsonValue / readJsonObject', () => {
  it('带原因读取：成功回 ok 与原值，缺文件与坏 JSON 回 ok:false 并保留 error', () => {
    expect(readJsonAttempt(fileWith('attempt-ok.json', '{"a":1}'))).toEqual({ ok: true, value: { a: 1 } });
    const missing = readJsonAttempt(join(dir, 'missing-attempt.json'));
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toBeInstanceOf(Error);
    const broken = readJsonAttempt(fileWith('attempt-broken.json', '{'));
    expect(broken.ok).toBe(false);
    if (!broken.ok) expect(broken.error).toBeInstanceOf(SyntaxError);
  });

  it('任意 JSON 值原样返回，缺文件与坏 JSON 回 undefined', () => {
    expect(readJsonValue(fileWith('object.json', '{"a":1}'))).toEqual({ a: 1 });
    expect(readJsonValue(fileWith('null.json', 'null'))).toBeNull();
    expect(readJsonValue(fileWith('number.json', '7'))).toBe(7);
    expect(readJsonValue(join(dir, 'missing.json'))).toBeUndefined();
    expect(readJsonValue(fileWith('broken.json', '{'))).toBeUndefined();
    expect(readJsonValue(pathToFileURL(fileWith('url.json', '[1,2]')))).toEqual([1, 2]);
  });

  it('对象读取只放行非 null 对象，其余回 undefined', () => {
    expect(readJsonObject(fileWith('ok.json', '{"a":1}'))).toEqual({ a: 1 });
    expect(readJsonObject(fileWith('null.json', 'null'))).toBeUndefined();
    expect(readJsonObject(fileWith('number.json', '7'))).toBeUndefined();
    expect(readJsonObject(fileWith('array.json', '[1,2]'))).toEqual([1, 2]);
    expect(readJsonObject(join(dir, 'missing.json'))).toBeUndefined();
    expect(readJsonObject(fileWith('broken.json', '{'))).toBeUndefined();
  });
});
