import { probeCallOf } from './approval-plan.mjs';

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function errorText(error) {
  return error instanceof Error ? error.message : String(error);
}

function parseOutcome(spec, args) {
  if (typeof spec?.parse !== 'function') return { kind: 'refuse', reason: '没有参数解析' };
  try {
    return spec.parse(args);
  } catch (error) {
    return { kind: 'refuse', reason: errorText(error) };
  }
}

export function writeToolProbeProblems(name, toolName, definition, spec, mounted) {
  const problems = [];
  const probe = probeCallOf(definition);
  const legal = parseOutcome(spec, probe.arguments);
  if (legal.kind !== 'ok') {
    problems.push(
      `${name}: 写工具 ${toolName} 的解析把合法合成参数 ${JSON.stringify(probe.arguments)} 也拒了 —— ${legal.reason}。` +
        '解析只判参数层能不能执行；执行时才知道的失败留给 preflight 或 run',
    );
  }
  const required = Array.isArray(definition?.parameters?.required) ? definition.parameters.required : [];
  if (required.length === 0) return problems;
  const blanked = parseOutcome(spec, {});
  if (blanked.kind !== 'refuse') {
    problems.push(
      `${name}: 写工具 ${toolName} 的解析在清空必填字段（${required.join(', ')}）之后仍然放行 —— 必填字段没有真正被检查`,
    );
    return problems;
  }
  if (typeof mounted?.needsApproval !== 'function') return problems;
  const verdict = mounted.needsApproval({ name: toolName, arguments: {}, workspace: null });
  const reason = verdict?.kind === 'deny' ? text(verdict.reason) : '';
  if (reason === '') {
    problems.push(
      `${name}: 写工具 ${toolName} 清空必填字段后，审批前没有给出 deny（得到 ${JSON.stringify(verdict)}）—— ` +
        '参数层不通过时要在弹审批之前拒绝，而不是询问',
    );
    return problems;
  }
  if (reason !== blanked.reason.trim()) {
    problems.push(
      `${name}: 写工具 ${toolName} 的拒绝两句不同 —— 解析说「${blanked.reason}」，审批说「${reason}」。` +
        '用 writeTool + defineTools 让两边取同一句',
    );
  }
  return problems;
}
