import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { jsonAt } from '../json-file.js';

const dirs: string[] = [];

function fileWith(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-json-file-'));
  dirs.push(dir);
  const file = join(dir, 'value.json');
  writeFileSync(file, content);
  return file;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('jsonAt', () => {
  it('缺文件与坏 JSON 回 undefined，对象原样返回，非对象回 undefined', () => {
    expect(jsonAt(fileWith('{}').replace('value.json', 'missing.json'))).toBeUndefined();
    expect(jsonAt(fileWith('{'))).toBeUndefined();
    expect(jsonAt(fileWith('{"a":1}'))).toEqual({ a: 1 });
    expect(jsonAt(fileWith('null'))).toBeUndefined();
    expect(jsonAt(fileWith('7'))).toBeUndefined();
  });
});
