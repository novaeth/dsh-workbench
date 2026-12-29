import { join } from 'node:path';
import { generatedFileOf, stringLiteralOf } from './generated-file.mjs';

export const DECLARED_TOOLS_FILE = 'src/declared-tools.ts';

export function declaredToolsPathOf(dir) {
  return join(dir, DECLARED_TOOLS_FILE);
}

function toolsOf(raw) {
  return Array.isArray(raw?.tools) ? raw.tools : [];
}

function keyOf(tool) {
  return typeof tool?.key === 'string' && tool.key.trim() !== '' ? tool.key.trim() : '';
}

export function declaredToolsApplies(raw) {
  return toolsOf(raw).some((tool) => keyOf(tool) !== '');
}

export function declaredToolsWithoutKey(raw) {
  return toolsOf(raw)
    .filter((tool) => keyOf(tool) === '')
    .map((tool) => JSON.stringify(tool?.name));
}

export function renderDeclaredTools(raw) {
  const rows = toolsOf(raw).map(
    (tool) =>
      `  ${keyOf(tool)}: { name: ${stringLiteralOf(tool.name)}, writes: ${tool.writes === true} },`,
  );
  return [
    'export const DECLARED_TOOLS = {',
    ...rows,
    '} as const;',
    '',
    'export type DeclaredToolKey = keyof typeof DECLARED_TOOLS;',
    '',
  ].join('\n');
}

export const declaredToolsFile = generatedFileOf({
  path: DECLARED_TOOLS_FILE,
  header: 'export const DECLARED_TOOLS = {',
  headerText: 'export const DECLARED_TOOLS',
  applies: (raw) => declaredToolsApplies(raw),
  render: (raw) => renderDeclaredTools(raw),
  missing: () => `${DECLARED_TOOLS_FILE} 不存在 —— 清单中提供了 key 就应有生成物，请运行 \`dsh-wb-module sync\` 生成`,
  stale: () =>
    `${DECLARED_TOOLS_FILE} 与清单对不上（生成物过期，或有人手动修改过）—— ` +
    '请运行 `dsh-wb-module sync` 刷新。不要手动修改：该文件是生成的',
});

export function declaredToolsProblemOf(dir, raw) {
  if (!declaredToolsApplies(raw)) return undefined;
  const missing = declaredToolsWithoutKey(raw);
  if (missing.length > 0) {
    return `清单里 ${missing.join(' / ')} 没有 key —— 使用 key 就采用生成物方式，每个工具都必须有一个 key`;
  }
  return declaredToolsFile.problemOf(dir, raw);
}
