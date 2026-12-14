export const WRITE_TOOL_API = {
  since: '1.8.0',
  enforceAt: '1.9.0',
};

export const WRITE_TOOL_API_ENFORCED = false;

export function writeToolLegacyNotes(name, toolName) {
  const what =
    `写工具 ${toolName} 没有由 writeTool 构建（${WRITE_TOOL_API.since} 起）——` +
    ' 参数解析与审批口径分成两处，审批前判不出这次能不能执行';
  const fix =
    `改法：用 writeTool({ approval, parse, run }) 声明，mount() 返回 defineTools(tools, { register }) 的 ` +
    `{ registerTools, needsApproval, approvalDetail }`;
  const until = `兼容期到 ${WRITE_TOOL_API.enforceAt} 为止，那一版起这条算未通过`;
  if (WRITE_TOOL_API_ENFORCED) return { problem: `${name}: ${what}。${fix}。${until}` };
  return { warning: `${name}: ${what}。${fix}。${until}` };
}
