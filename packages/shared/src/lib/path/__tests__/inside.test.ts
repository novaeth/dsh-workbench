import { describe, expect, it } from 'vitest';
import { comparablePathOf, pathInside } from '../inside.js';

describe('comparablePathOf', () => {
  it('统一分隔符并去掉末尾斜杠，空串给空串', () => {
    expect(comparablePathOf('/a/b/', false)).toBe('/a/b');
    expect(comparablePathOf('C:\\w\\ws\\', false)).toBe('C:/w/ws');
    expect(comparablePathOf('', false)).toBe('');
    expect(comparablePathOf('/', false)).toBe('/');
  });

  it('fold 打开时去首尾空白并把盘符 / UNC 前缀转小写', () => {
    expect(comparablePathOf('  C:\\W\\WS  ', true)).toBe('c:/w/ws');
    expect(comparablePathOf('\\\\Server\\Share\\A', true)).toBe('//server/share/a');
    expect(comparablePathOf('/a/b ', true)).toBe('/a/b');
    expect(comparablePathOf('C:\\W\\WS', false)).toBe('C:/W/WS');
  });
});

describe('pathInside', () => {
  it('同一路径与子路径在根内，前缀撞名不算', () => {
    expect(pathInside('/a/b', '/a/b')).toBe(true);
    expect(pathInside('/a/b', '/a/b/c')).toBe(true);
    expect(pathInside('/a/b/', '/a/b/c')).toBe(true);
    expect(pathInside('/a/b', '/a/bc')).toBe(false);
    expect(pathInside('/a/b', '/a')).toBe(false);
  });

  it('equal: false 时根与目标相等不算在内', () => {
    expect(pathInside('/a/b', '/a/b', { equal: false })).toBe(false);
    expect(pathInside('/a/b', '/a/b/c', { equal: false })).toBe(true);
  });

  it('fold 打开时盘符与 UNC 路径按大小写不敏感比', () => {
    expect(pathInside('c:\\w\\ws', 'C:\\W\\WS\\pkg', { fold: true })).toBe(true);
    expect(pathInside('C:\\w\\ws', 'C:/w/ws/pkg', { fold: true })).toBe(true);
    expect(pathInside('C:\\w\\ws', 'C:\\w\\ws2', { fold: true })).toBe(false);
    expect(pathInside('C:\\w\\ws', 'C:\\W\\WS\\pkg')).toBe(false);
    expect(pathInside('\\\\Server\\Share', '\\\\server\\share\\x', { fold: true })).toBe(true);
  });

  it('空路径不算在内，根目录容纳一切绝对路径', () => {
    expect(pathInside('', '/a')).toBe(false);
    expect(pathInside('/a', '')).toBe(false);
    expect(pathInside('  ', '/a')).toBe(false);
    expect(pathInside('/', '/x/y')).toBe(true);
    expect(pathInside('/', '/', { equal: false })).toBe(false);
  });
});