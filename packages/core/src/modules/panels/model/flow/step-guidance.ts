import type { PackId } from '../tools/toolbox';
import {
  DIY_PLAN_TOOL,
  DIY_RECORD_PREPARE_TOOL,
  DIY_RECORD_READ_TOOL,
  DIY_RECORD_STOP_TOOL,
  DIY_STEP_TOOL,
} from '../../unit';

export type StepNextAction = 'plan' | 'step' | 'record-prepare' | 'record-stop';

export interface StepGuidance {
  readonly action: StepNextAction;
  readonly tool: string;
  readonly followUpTool?: string;
  readonly pack?: PackId;
}

export function stepGuidanceOf(step: string | null): StepGuidance | undefined {
  switch (step) {
    case 'plan':
      return { action: 'plan', tool: DIY_PLAN_TOOL };
    case 'record':
    case 'supplement':
      return { action: 'record-prepare', tool: DIY_RECORD_PREPARE_TOOL, followUpTool: DIY_RECORD_READ_TOOL };
    case 'finish':
      return { action: 'record-stop', tool: DIY_RECORD_STOP_TOOL };
    case 'probe':
      return { action: 'step', tool: DIY_STEP_TOOL, pack: 'diy-probe' };
    case 'build':
      return { action: 'step', tool: DIY_STEP_TOOL, pack: 'diy-build' };
    case 'verify':
      return { action: 'step', tool: DIY_STEP_TOOL, pack: 'diy-page' };
    case 'scan':
    case 'install':
    case 'ledger':
      return { action: 'step', tool: DIY_STEP_TOOL };
    default:
      return undefined;
  }
}

export function flowPacksOf(step: string | null): readonly PackId[] {
  const pack = stepGuidanceOf(step)?.pack;
  return pack === undefined ? [] : [pack];
}
