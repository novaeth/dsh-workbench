import { describe, expect, it } from 'vitest';
import { STEP_SPECS, stepSpecOf } from '../model/flow/definitions';
import { stepGuidanceOf } from '../model/flow/step-guidance';

const STEPS = ['probe', 'scan', 'build', 'install', 'verify', 'ledger'] as const;

const FIELDS = {
  probe: ['sites'],
  scan: ['needsSupplement', 'gaps'],
  build: ['unit'],
  install: ['unit', 'installed'],
  verify: ['passed', 'unverified'],
  ledger: ['design'],
} as const;

describe('步骤提交描述表', () => {
  it('★★ 只收经 workbench_diy_step 提交的六个步骤', () => {
    expect(Object.keys(STEP_SPECS).sort()).toEqual([...STEPS].sort());
    for (const id of STEPS) expect(stepSpecOf(id), id).toBeDefined();
    for (const id of ['plan', 'record', 'supplement', 'finish', 'nope']) {
      expect(stepSpecOf(id), id).toBeUndefined();
    }
  });

  it('★★ 每步的字段、schema 与所属工具一致', () => {
    for (const id of STEPS) {
      const spec = stepSpecOf(id);
      if (spec === undefined) throw new Error(`缺少步骤 ${id}`);
      expect(spec.fields, id).toEqual(FIELDS[id]);
      const schema = spec.schema as { required?: readonly string[]; properties?: Record<string, unknown> };
      expect(schema.required, id).toEqual(FIELDS[id]);
      expect(Object.keys(schema.properties ?? {}), id).toEqual(FIELDS[id]);
      expect(stepGuidanceOf(id)?.tool, id).toBe('workbench_diy_step');
      expect(spec.wrongToolHint, id).toBe('这一步用 workbench_diy_step 提交');
      for (const field of FIELDS[id]) expect(spec.properties[field], `${id}.${field}`).toBeDefined();
    }
  });

  it('★★ 下一步文案按去向与页面调试能力给出', () => {
    expect(stepSpecOf('probe')?.nextText({ destination: 'board', pageDebug: true })).toContain('{ sites }');
    expect(stepSpecOf('scan')?.nextText({ destination: 'write-record', pageDebug: true })).toContain(
      '{ needsSupplement, gaps }',
    );
    expect(stepSpecOf('build')?.nextText({ destination: 'board', pageDebug: true })).toContain(
      'workbench_diy_surface',
    );
    expect(stepSpecOf('build')?.nextText({ destination: 'board', pageDebug: true })).toContain('{ unit }');
    expect(stepSpecOf('install')?.nextText({ destination: 'board', pageDebug: true })).toContain(
      '安装完成后提交 { unit, installed }',
    );
    expect(stepSpecOf('install')?.nextText({ destination: 'tweak', pageDebug: true })).toContain('不重复安装');
    expect(stepSpecOf('verify')?.nextText({ destination: 'board', pageDebug: true })).toContain(
      '验证一遍后提交 { passed, unverified }',
    );
    expect(stepSpecOf('verify')?.nextText({ destination: 'board', pageDebug: false })).toContain(
      '本机没有页面调试能力',
    );
    expect(stepSpecOf('ledger')?.nextText({ destination: 'board', pageDebug: true })).toContain('{ design }');
  });
});
