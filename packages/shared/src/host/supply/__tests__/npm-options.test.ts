import { describe, expect, it } from 'vitest';
import { cacheFlagOf } from '../npm/npm-cache-flag.js';
import { envValueOf } from '../npm/npm-registry.js';

describe('npm 命令参数与环境变量取值', () => {
  it('cacheFlagOf 缺省为空，有目录时带引号拼 --cache', () => {
    expect(cacheFlagOf(undefined)).toBe('');
    expect(cacheFlagOf('/tmp/cache')).toBe(" --cache '/tmp/cache'");
    expect(cacheFlagOf('/tmp/a b')).toBe(" --cache '/tmp/a b'");
  });

  it('envValueOf 去空白后空值当未设', () => {
    expect(envValueOf({ A: '  v  ' }, 'A')).toEqual({ ok: true, value: 'v' });
    expect(envValueOf({ A: '   ' }, 'A')).toEqual({ ok: false });
    expect(envValueOf({}, 'A')).toEqual({ ok: false });
  });
});
