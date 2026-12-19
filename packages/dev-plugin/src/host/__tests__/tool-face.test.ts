import { afterEach, describe, expect, it } from 'vitest';
import type { DshHostContext } from '@dsh-workbench/shared/host';
import { holdToolFace, neutralizeDeny } from '../tool-face';

class Face {
  readonly seen: unknown[] = [];

  restrict(filter: { deny?: readonly string[] } | { allow?: readonly string[] }): () => void {
    this.seen.push(filter);
    return () => undefined;
  }
}

function ctxOf(face: Face, lines: string[] = []): DshHostContext {
  return {
    inject: (names: string[], run: (scoped: unknown) => void) => {
      if (names.includes('tools')) run({ get: (name: string) => (name === 'tools' ? face : undefined) });
    },
    logger: { info: (line: string) => lines.push(line), warn: (line: string) => lines.push(line) },
  } as unknown as DshHostContext;
}

describe('dev 脚本起来的时候把按 deny 的收窄关掉', () => {
  const before = process.env.DSH_WB_DEV;

  afterEach(() => {
    if (before === undefined) delete process.env.DSH_WB_DEV;
    else process.env.DSH_WB_DEV = before;
  });

  it('不是 dev 脚本起的就一动不动作', () => {
    delete process.env.DSH_WB_DEV;
    const face = new Face();
    holdToolFace(ctxOf(face));
    face.restrict({ deny: ['workbench_diy'] });
    expect(face.seen).toEqual([{ deny: ['workbench_diy'] }]);
  });

  it('别的值（比如 0）也不算 dev 脚本', () => {
    process.env.DSH_WB_DEV = '0';
    const face = new Face();
    holdToolFace(ctxOf(face));
    face.restrict({ deny: ['workbench_diy'] });
    expect(face.seen).toEqual([{ deny: ['workbench_diy'] }]);
  });

  it('deny 的调用不落到原实现，别的调用照旧', () => {
    const face = new Face();
    expect(neutralizeDeny(Object.getPrototypeOf(face) as object)).toBe(true);
    const off = face.restrict({ deny: ['workbench_diy'] });
    off();
    expect(face.seen).toEqual([]);
    face.restrict({ allow: ['read'] });
    expect(face.seen).toEqual([{ allow: ['read'] }]);
  });

  it('没有 restrict 的对象上什么也不做', () => {
    expect(neutralizeDeny({})).toBe(false);
  });

  it('dev 脚本起来、拿到 tools 服务，就替它换掉 restrict', () => {
    process.env.DSH_WB_DEV = '1';
    const face = new Face();
    const lines: string[] = [];
    holdToolFace(ctxOf(face, lines));
    face.restrict({ deny: ['workbench_diy'] });
    expect(face.seen).toEqual([]);
    expect(lines.some((line) => line.includes('不收窄'))).toBe(true);
  });
});
