import { hostSurface } from '@dsh-workbench/shared/host';

const STEP_NEXT: Readonly<Record<string, string>> = {
  probe: '站点探完后提交 { sites }：读取到的站点 / 表',
  scan: '检查录制结果后提交 { needsSupplement, gaps }',
  build: '写界面前先查 workbench_diy_surface（组件与令牌），完成后提交 { unit }',
  install: '安装完成后提交 { unit, installed }',
  verify: '验证一遍后提交 { passed, unverified }',
  ledger: '提交 { design }：本次设计保存的文件名',
};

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
  if (step === 'install' && destination === 'tweak') {
    return '确认新产物已热换后提交 { unit, installed }（不重复安装；只有安装声明变化或明确要求重启时才重启）（workbench_diy_step）';
  }
  if (step === 'verify' && !hostSurface().capabilities.pageDebug) {
    return '本机没有页面调试能力：按只读取证逐条验证，再提交 { passed, unverified }（workbench_diy_step）';
  }
  return `${STEP_NEXT[step] ?? step}（workbench_diy_step）`;
}
