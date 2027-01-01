import type { PackId } from '../tools/toolbox';
import {
  DIY_PLAN_TOOL,
  DIY_RECORD_PREPARE_TOOL,
  DIY_RECORD_READ_TOOL,
  DIY_RECORD_STOP_TOOL,
  DIY_STEP_TOOL,
} from '../../unit';

export type StepGuidance =
  | { readonly action: 'plan'; readonly tool: string }
  | { readonly action: 'record-prepare'; readonly tool: string; readonly followUpTool: string }
  | { readonly action: 'record-stop'; readonly tool: string }
  | { readonly action: 'step'; readonly tool: string; readonly pack?: PackId };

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

export function stepGuidanceFor(step: string): StepGuidance {
  const guidance = stepGuidanceOf(step);
  if (guidance === undefined) throw new Error(`流程步骤没有指引：${step}`);
  return guidance;
}

export function stepToolOf(step: string): string {
  return stepGuidanceFor(step).tool;
}

export function stepFollowUpToolOf(step: string): string {
  const guidance = stepGuidanceFor(step);
  if (guidance.action !== 'record-prepare') throw new Error(`流程步骤没有下一步工具：${step}`);
  return guidance.followUpTool;
}

export function flowPacksOf(step: string | null): readonly PackId[] {
  const guidance = stepGuidanceOf(step);
  if (guidance?.action !== 'step' || guidance.pack === undefined) return [];
  return [guidance.pack];
}
