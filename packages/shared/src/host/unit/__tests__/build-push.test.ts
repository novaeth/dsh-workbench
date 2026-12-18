import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildPushDirOf,
  buildPushOf,
  buildPushPathOf,
  buildPushRecordOf,
  writeBuildPush,
} from '../tool/build-push';

const dirs: string[] = [];

function workbench(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-push-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('buildPushOf（读投放记录）', () => {
  it('只认有 unit 的记录', () => {
    expect(buildPushOf({ unit: 'demo', dir: '/w/demo' })).toEqual({ unit: 'demo', dir: '/w/demo' });
    expect(buildPushOf({ unit: '  ' })).toBeUndefined();
    expect(buildPushOf({ dir: '/w/demo' })).toBeUndefined();
    expect(buildPushOf(null)).toBeUndefined();
  });

  it('产物时间戳要成对出现，坏的行直接丢掉', () => {
    expect(
      buildPushOf({
        unit: 'demo',
        files: [{ path: 'client.js', mtimeMs: 42 }, { path: '', mtimeMs: 1 }, { path: 'x.js' }, 7],
      }),
    ).toEqual({ unit: 'demo', files: [{ path: 'client.js', mtimeMs: 42 }] });
  });

  it('进程号只在是数字时带上', () => {
    expect(buildPushOf({ unit: 'demo', pid: 12 })).toEqual({ unit: 'demo', pid: 12 });
    expect(buildPushOf({ unit: 'demo', pid: '12' })).toEqual({ unit: 'demo' });
  });
});

describe('buildPushRecordOf / writeBuildPush（写投放记录）', () => {
  it('时间与进程号缺省按当下拿', () => {
    const record = buildPushRecordOf({ unit: 'demo', dir: '/w/demo', files: [] });

    expect(record.unit).toBe('demo');
    expect(record.dir).toBe('/w/demo');
    expect(Number.isNaN(Date.parse(record.at ?? ''))).toBe(false);
    expect(record.files).toEqual([]);
    expect('pid' in record).toBe(false);
  });

  it('写进 diy/outbox：文件名里的怪字符换成下划线，读回来是同一份', () => {
    const root = workbench();
    const record = buildPushRecordOf({
      unit: 'acme/demo:v2',
      dir: '/w/demo',
      files: [{ path: 'client.js', mtimeMs: 42 }],
      at: '2026-01-02T03:04:05.000Z',
      pid: 7,
    });

    const target = writeBuildPush(root, record);

    expect(target).toBe(join(buildPushDirOf(root), 'acme_demo_v2.json'));
    expect(buildPushPathOf(root, 'acme/demo:v2')).toBe(target);
    expect(JSON.parse(readFileSync(target, 'utf8'))).toEqual(record);
  });
});
