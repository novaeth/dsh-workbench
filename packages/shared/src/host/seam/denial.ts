import type { DenialScope } from './intent.js';

const DENIAL_MARKER = /\[sandbox: file access denied under [a-z-]+ mode\]/i;

function scopeText(scope: DenialScope): string {
  if (scope === 'product') return '工作台自己的目录';
  if (scope === 'workspace') return '会话工作区';
  if (scope === 'external') return '工作区之外的路径';
  return '没认出来的路径';
}

export function denialMessageOf(scope: DenialScope, path: string | undefined, output: string): string {
  const where = path === undefined ? '' : `：${path}`;
  const marker = DENIAL_MARKER.test(output) ? '' : '（输出里没有沙箱标记，按拒绝处理）';
  const next =
    scope === 'external'
      ? '写入工作区外的路径需要用户批准。下一步：把目标改到工作区，或让工具补充审批后重试。'
      : '这是工作台自己的声明问题，不是用户的配置问题：把命令、域与路径一起记下来交给维护者';
  return `被沙箱挡住了（${scopeText(scope)}${where}）${marker}。${next}`;
}
const PATTERNS: readonly RegExp[] = [
  /npm (?:error|ERR!) path (.+)$/m,
  /(?:EPERM|EACCES):[^,\n]*, (?:open|unlink|mkdir|scandir|rename|access|stat|lstat|read|write|copyfile|rmdir|opendir|utimes|chmod|chown) '([^']+)'/i,
  /(?:Operation not permitted|Permission denied)[^\n]*?'([^']+)'/i,
  /fatal: could not create work tree dir '([^']+)'/i,
  /mkdir: cannot create directory '([^']+)'/i,
  /cannot (?:create|mkdir) (?:directory )?'([^']+)'/i,
  /(?:Operation not permitted|Permission denied):\s*([^\s'\n]+)/i,
];

function firstMatch(text: string): string | undefined {
  for (const pattern of PATTERNS) {
    const found = pattern.exec(text);
    const value = found?.[1]?.trim();
    if (value !== undefined && value !== '') return value;
  }
  return undefined;
}

export function deniedPathOf(stderr: string, stdout = ''): string | undefined {
  return firstMatch(stderr) ?? firstMatch(stdout);
}

export function sandboxDeniedOf(facts: { readonly denied?: boolean | undefined } | undefined): boolean {
  return facts?.denied === true;
}
