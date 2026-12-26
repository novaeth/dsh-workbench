import { hostSurface } from '@dsh-workbench/shared/host';
import { stepSpecOf } from './step-spec';

function planNextOf(destination: string | null): string {
  if (destination === 'headless') {
    return '补上输出 / 触发 / 批准 / 数据四段 { see, do, agent, data }（workbench_diy_plan）';
  }
  if (destination === 'tweak') {
    return '补上四段变化（新增 / 删除 / 修改）与改后的界面预览 { shots }（workbench_diy_plan）';
  }
  return '补上方案四段 { see, do, agent, data } 与界面预览 { shots }（workbench_diy_plan）';
}

export function nextStepTextOf(step: string, destination: string | null): string {
  if (step === 'plan') return planNextOf(destination);
  if (step === 'record') {
    return '调 workbench_diy_record_prepare 开始录制，用户操作后再调 workbench_diy_record_read 读取并推进';
  }
  if (step === 'supplement') {
    return '上一段结束后调 workbench_diy_record_prepare 开始下一段（上一段仍在录制会被拒），用户操作后再调 workbench_diy_record_read 读取并推进';
  }
  if (step === 'finish') {
    return '读完详情后调 workbench_diy_record_stop 结束录制并完成流程；缺口如实保留';
  }
  const spec = stepSpecOf(step);
  if (spec === undefined) return `${step}（workbench_diy_step）`;
  const pageDebug = step === 'verify' ? hostSurface().capabilities.pageDebug : false;
  return `${spec.nextText({ destination, pageDebug })}（${spec.tool}）`;
}
