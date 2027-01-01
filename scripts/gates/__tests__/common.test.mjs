import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  fail,
  finding,
  graphProbeOf,
  inProbe,
  isSharedHostSpec,
  pass,
  tempImportTest,
  verdictOf,
  withGate,
} from '../rules/common.mjs';

describe('common', () => {
  it('finding / pass / fail 形状', () => {
    const one = finding('a.ts', 3, 'x', 'y');
    expect(one).toEqual({ file: 'a.ts', line: 3, text: 'x', fix: 'y' });
    expect(pass('ok')).toEqual({ status: 'pass', findings: [], note: 'ok' });
    expect(pass()).toEqual({ status: 'pass', findings: [], note: '' });
    expect(fail([one], 'no')).toEqual({ status: 'fail', findings: [one], note: 'no' });
    expect(fail([one])).toEqual({ status: 'fail', findings: [one], note: '' });
  });

  it('verdictOf 绿与红', () => {
    expect(verdictOf([], 'ok')).toEqual(pass('ok'));
    const one = finding('a', 1, 't', 'f');
    expect(verdictOf([one], 'ok')).toEqual(fail([one]));
  });

  it('inProbe 建临时树并在结束后删掉', () => {
    let seen = '';
    const ok = inProbe({ 'a/b.txt': 'hi' }, ({ tmp, at }) => {
      seen = tmp;
      return existsSync(at('a/b.txt')) && existsSync(tmp);
    });
    expect(ok).toBe(true);
    expect(seen === '' ? false : existsSync(seen)).toBe(false);
  });

  it('inProbe 按传给 run 的 at 写文件', () => {
    const content = inProbe({ 'x/y.txt': 'hello' }, ({ at }) => {
      return existsSync(at('x/y.txt'));
    });
    expect(content).toBe(true);
  });

  it('tempImportTest 只认匹配 spec 的 import', () => {
    expect(tempImportTest('src/a.ts', "import { x } from 'node:fs';\nexport const a = x;\n", /^node:/)).toBe(true);
    expect(tempImportTest('src/a.ts', "import { x } from 'node:fs';\nexport const a = x;\n", /^react/)).toBe(false);
    expect(tempImportTest('src/a.ts', "import { x } from './b';\nexport const a = x;\n", /^node:/)).toBe(false);
  });

  it('graphProbeOf 用真图跑判据', () => {
    const hit = graphProbeOf(
      { 'src/a.ts': "import './b';\nexport const a = 1;\n", 'src/b.ts': 'export const b = 1;\n' },
      (graph) => [...graph].some((file) => file.split(/[\\/]/).pop() === 'b.ts'),
    );
    expect(hit).toBe(true);
    const miss = graphProbeOf(
      { 'src/a.ts': 'export const a = 1;\n' },
      (graph) => [...graph].some((file) => file.split(/[\\/]/).pop() === 'b.ts'),
    );
    expect(miss).toBe(false);
  });

  it('isSharedHostSpec 认三种 host spec，不误认其它', () => {
    expect(isSharedHostSpec('@dsh-workbench/shared/host')).toBe(true);
    expect(isSharedHostSpec('@dsh-workbench/shared/host-internal')).toBe(true);
    expect(isSharedHostSpec('@dsh-workbench/shared/host-internal/supply')).toBe(true);
    expect(isSharedHostSpec('@dsh-workbench/shared/host-internalx')).toBe(false);
    expect(isSharedHostSpec('@dsh-workbench/shared')).toBe(false);
    expect(isSharedHostSpec('@dsh-workbench/shared/contract')).toBe(false);
  });

  it('withGate 收成 { run, selfTest }', () => {
    const run = () => pass();
    const selfTest = () => true;
    expect(withGate(run, selfTest)).toEqual({ run, selfTest });
  });
});
