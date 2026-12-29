import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function stripGenerated(source) {
  return String(source).replace(/\s+/g, '').replace(/"/g, "'");
}

export function stringLiteralOf(value) {
  return `'${String(value)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')}'`;
}

export function generatedFileOf(descriptor) {
  const { path, header, headerText, applies, render, unused, missing, stale } = descriptor;
  const at = (root) => join(root, path);
  const exists = (root) => existsSync(at(root));
  const textOf = (root) => readFileSync(at(root), 'utf8');
  const problemOf = (root, input) => {
    if (!applies(input)) return exists(root) ? unused?.(input, root) : undefined;
    if (!exists(root)) return missing(input);
    const actual = textOf(root);
    if (stripGenerated(actual) === stripGenerated(render(input))) return undefined;
    return stale(input, actual);
  };
  const assertGeneratedOf = (root, verb = '覆盖') => {
    if (!exists(root)) return;
    if (textOf(root).trimStart().startsWith(header)) return;
    throw new Error(`${path} 不是生成物（开头不是 ${headerText}）—— 请先手动处理，避免 sync ${verb}`);
  };
  return { path, applies, render, problemOf, assertGeneratedOf };
}
