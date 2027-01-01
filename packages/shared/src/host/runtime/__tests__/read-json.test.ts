import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readJsonObject, readJsonValue } from '../fs/read-json.js';

const dir = mkdtempSync(join(tmpdir(), 'dsh-wb-read-json-'));

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function fileWith(name: string, content: string): string {
  const file = join(dir, name);
  writeFileSync(file, content);
  return file;
}

describe('readJsonValue / readJsonObject', () => {
  it('任意 JSON 值原样返回，缺文件与坏 JSON 回 undefined', () => {
    expect(readJsonValue(fileWith('object.json', '{"a":1}'))).toEqual({ a: 1 });
    expect(readJsonValue(fileWith('null.json', 'null'))).toBeNull();
    expect(readJsonValue(fileWith('number.json', '7'))).toBe(7);
    expect(readJsonValue(join(dir, 'missing.json'))).toBeUndefined();
    expect(readJsonValue(fileWith('broken.json', '{'))).toBeUndefined();
  });

  it('对象读取只放行非 null 对象，其余回 undefined', () => {
    expect(readJsonObject(fileWith('ok.json', '{"a":1}'))).toEqual({ a: 1 });
    expect(readJsonObject(fileWith('null.json', 'null'))).toBeUndefined();
    expect(readJsonObject(fileWith('number.json', '7'))).toBeUndefined();
    expect(readJsonObject(join(dir, 'missing.json'))).toBeUndefined();
    expect(readJsonObject(fileWith('broken.json', '{'))).toBeUndefined();
  });
});
