import { describe, expect, it } from 'vitest';
import { sessionIdOf, sessionIdOfAgent, sessionWorkspace } from '../tool-kit';

describe('工具执行上下文的会话读取', () => {
  it('会话 id 只读 session.id，trim 后非空才算', () => {
    expect(sessionIdOf({ agent: { session: { id: '  s1  ' } } })).toBe('s1');
    expect(sessionIdOfAgent({ session: { id: 's1' } })).toBe('s1');
    expect(sessionIdOfAgent({ session: { id: '   ' } })).toBeNull();
    expect(sessionIdOfAgent({ session: {} })).toBeNull();
    expect(sessionIdOfAgent(undefined)).toBeNull();
  });

  it('header.id 不是会话 id 的来源', () => {
    expect(sessionIdOfAgent({ session: { id: 'a', header: { id: 'b', cwd: '/w' } } })).toBe('a');
    expect(sessionIdOfAgent({ session: { header: { id: 'b' } } })).toBeNull();
  });

  it('工作区路径读 header.cwd', () => {
    expect(sessionWorkspace({ agent: { session: { id: 's1', header: { cwd: '  /w  ' } } } })).toBe('/w');
    expect(sessionWorkspace({ agent: { session: { id: 's1' } } })).toBeNull();
    expect(sessionWorkspace(undefined)).toBeNull();
  });
});
