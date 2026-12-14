export function writeToolLegacyNotes(name, toolName) {
  return {
    problem:
      `${name}: 写工具 ${toolName} 没有由 writeTool 构建 ——` +
      ' 参数解析与审批口径分成两处，审批前判不出这次能不能执行。' +
      '改法：用 writeTool({ approval, parse, run }) 声明，mount() 返回 defineTools(tools, { register }) 的 ' +
      '{ registerTools, needsApproval, approvalDetail }。' +
      '旧写法运行时仍能安装、仍能运行，但发不了新版本（1.7.0 起判据不再通过），迁移后才能发',
  };
}
