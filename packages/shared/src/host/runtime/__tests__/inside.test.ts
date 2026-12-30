import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hostInside } from '../fs/inside.js';

const BASE = mkdtempSync(join(tmpdir(), 'dsh-wb-inside-'));
const REAL = join(BASE, 'real');
const LINK = join(BASE, 'link');
const OTHER = join(BASE, 'other');

beforeAll(() => {
  mkdirSync(join(REAL, 'inner'), { recursive: true });
  mkdirSync(OTHER, { recursive: true });
  symlinkSync(REAL, LINK, 'junction');
});

afterAll(() => {
  rmSync(BASE, { recursive: true, force: true });
});

describe('hostInside', () => {
  it('不碰符号链接时按解析后的字面路径比，等值默认算在内', () => {
    expect(hostInside(REAL, join(REAL, 'inner'))).toBe(true);
    expect(hostInside(REAL, REAL)).toBe(true);
    expect(hostInside(REAL, REAL, { equal: false })).toBe(false);
    expect(hostInside(REAL, join(OTHER, 'x'))).toBe(false);
    expect(hostInside(REAL, join(LINK, 'inner'))).toBe(false);
    expect(hostInside(REAL, join(REAL + '-evil'))).toBe(false);
  });

  it('walk：经过符号链接与还没建的目标都跟着父目录真身走', () => {
    expect(hostInside(REAL, join(LINK, 'inner'), { real: 'walk' })).toBe(true);
    expect(hostInside(LINK, join(REAL, 'inner'), { real: 'walk' })).toBe(true);
    expect(hostInside(REAL, join(REAL, 'not-yet.txt'), { real: 'walk' })).toBe(true);
    expect(hostInside(REAL, join(BASE, 'other.png'), { real: 'walk' })).toBe(false);
  });

  it('leaf：存在的一侧取真身，缺失的一侧只做 resolve', () => {
    const canonical = realpathSync(REAL);
    expect(hostInside(REAL, join(LINK, 'inner'), { real: 'leaf' })).toBe(true);
    expect(hostInside(canonical, join(canonical, 'pending'), { real: 'leaf' })).toBe(true);
    expect(hostInside(LINK, join(LINK, 'inner'), { real: 'leaf' })).toBe(true);
    expect(hostInside(LINK, join(LINK, 'pending'), { real: 'leaf' })).toBe(false);
    expect(hostInside(REAL, join(LINK, 'pending'), { real: 'leaf' })).toBe(false);
  });

  it('require：任一侧缺失直接抛，存在时按真身比', () => {
    expect(hostInside(REAL, join(LINK, 'inner'), { real: 'require' })).toBe(true);
    expect(() => hostInside(REAL, join(REAL, 'missing'), { real: 'require' })).toThrow();
    expect(hostInside(REAL, join(REAL, 'inner'), { real: 'require', equal: true })).toBe(true);
    expect(hostInside(REAL, join(LINK, 'inner'), { real: 'require', equal: false })).toBe(true);
  });
});