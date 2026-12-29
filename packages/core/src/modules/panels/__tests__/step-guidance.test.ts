import { describe, expect, it } from 'vitest';
import { flowPacksOf, stepGuidanceOf } from '../model/flow/step-guidance';

describe('step-guidance：步骤到下一步动作 / 工具 / pack 的判定只在这里', () => {
  it('plan / record / supplement / finish 各自给出动作、工具与后续工具', () => {
    expect(stepGuidanceOf('plan')).toEqual({ action: 'plan', tool: 'workbench_diy_plan' });
    expect(stepGuidanceOf('record')).toEqual({
      action: 'record-prepare',
      tool: 'workbench_diy_record_prepare',
      followUpTool: 'workbench_diy_record_read',
    });
    expect(stepGuidanceOf('supplement')).toEqual({
      action: 'record-prepare',
      tool: 'workbench_diy_record_prepare',
      followUpTool: 'workbench_diy_record_read',
    });
    expect(stepGuidanceOf('finish')).toEqual({
      action: 'record-stop',
      tool: 'workbench_diy_record_stop',
    });
  });

  it('六个 step 工具步骤的动作是 step，需要工具包的三个步骤带 pack', () => {
    for (const step of ['scan', 'install', 'ledger']) {
      expect(stepGuidanceOf(step)).toEqual({ action: 'step', tool: 'workbench_diy_step' });
    }
    expect(stepGuidanceOf('probe')).toEqual({
      action: 'step',
      tool: 'workbench_diy_step',
      pack: 'diy-probe',
    });
    expect(stepGuidanceOf('build')).toEqual({
      action: 'step',
      tool: 'workbench_diy_step',
      pack: 'diy-build',
    });
    expect(stepGuidanceOf('verify')).toEqual({
      action: 'step',
      tool: 'workbench_diy_step',
      pack: 'diy-page',
    });
  });

  it('null 与未知步骤没有指导', () => {
    expect(stepGuidanceOf(null)).toBeUndefined();
    expect(stepGuidanceOf('nope')).toBeUndefined();
  });

  it('flowPacksOf 从同一份 pack 映射给出 0 或 1 个工具包', () => {
    expect(flowPacksOf('probe')).toEqual(['diy-probe']);
    expect(flowPacksOf('build')).toEqual(['diy-build']);
    expect(flowPacksOf('verify')).toEqual(['diy-page']);
    for (const step of ['plan', 'record', 'scan', 'supplement', 'install', 'finish', 'ledger', 'nope', null]) {
      expect(flowPacksOf(step)).toEqual([]);
    }
  });
});
