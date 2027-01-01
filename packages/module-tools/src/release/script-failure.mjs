import { outputTailOf } from '@dsh-workbench/shared/host-internal/platform';

const STARTUP = [
  /Cannot find native binding/,
  /ERR_DLOPEN_FAILED/,
  /ERR_MODULE_NOT_FOUND/,
  /Cannot find module/,
  /Cannot find package/,
  /Unsupported engine/,
  /The engine "node" is incompatible/,
  /different Team IDs/,
  /not valid for use in process/,
  /not recognized as an internal or external command/,
  /EACCES/,
  /ENOENT/,
];

function linesOf(text) {
  return String(text ?? '')
    .split('\n')
    .map((one) => one.trim())
    .filter((one) => one !== '');
}

export function startupLineOf(text) {
  for (const line of linesOf(text)) {
    for (const pattern of STARTUP) if (pattern.test(line)) return line;
  }
  return undefined;
}

function commandOf(pm, script, node) {
  return `${pm} run ${script}（node ${node.version}：${node.path}）`;
}

export function scriptFailureText({ pm, script, status, stdout, stderr, captured, node, engineProblem }) {
  const tail = outputTailOf(`${stdout ?? ''}\n${stderr ?? ''}`, {
    lines: 6,
    joiner: ' | ',
    trim: 'lines',
    dropEmpty: true,
  });
  const command = commandOf(pm, script, node);
  const facts = [...(engineProblem === undefined ? [] : [engineProblem]), ...(tail === '' ? [] : [`输出末几行：${tail}`])];
  if (!captured) {
    return [`${pm} run ${script} 失败（exit ${status}）`, `命令：${command}`, ...facts, '先修这一项，再发布。'].join(
      '\n',
    );
  }
  const startup = startupLineOf(`${stdout ?? ''}\n${stderr ?? ''}`);
  if (startup !== undefined) {
    return [
      `${script === 'test' ? '测试' : script}启动失败（依赖 / 环境）：${startup}`,
      `命令：${command}`,
      ...facts,
      '这不是用例失败：先让这个仓库的 node / 依赖可用，再发布。',
    ].join('\n');
  }
  if (linesOf(`${stdout ?? ''}\n${stderr ?? ''}`).length === 0) {
    return [
      `${script} 没有启动（没有拿到输出，exit ${status}）`,
      `命令：${command}`,
      ...facts,
      '先确认这条命令能在这个目录运行，再发布。',
    ].join('\n');
  }
  return [`${pm} run ${script} 失败（exit ${status}）`, `命令：${command}`, ...facts, '先修用例，再发布。'].join('\n');
}
