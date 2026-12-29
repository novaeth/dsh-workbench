
export interface LibCapability {
  readonly capability: string;
  readonly preferred: string;
  readonly pattern: RegExp;
  readonly why: string;
}


export const LIB_CAPABILITIES: readonly LibCapability[] = [
  {
    capability: 'process-spawn',
    preferred: 'execa',
    pattern: /from\s+['"]node:child_process['"]/,
    why: '自己起进程要用 execa；同步/跨平台差异交给它',
  },
  {
    capability: 'cli-locate',
    preferred: 'which',
    pattern: /\bprocess\.env\.(?:PATH|PATHEXT)\b/,
    why: '自己扫 PATH/PATHEXT 要用 which（它处理 PATHEXT 与 Path 大小写）',
  },
  {
    capability: 'file-lock',
    preferred: 'proper-lockfile',
    pattern: /\bprocess\.kill\([^)]*,\s*0\)|flag:\s*['"]wx['"]/,
    why: '自己抢文件锁要用 proper-lockfile（stale / 重试 / 跨平台）',
  },
  {
    capability: 'atomic-state',
    preferred: 'write-file-atomic',
    pattern: /writeFileSync\([^)]*\.(?:sync\.json|self-update\.json)/,
    why: '自己直写状态文件要用 write-file-atomic（防写一半）',
  },
];


export function importsPreferred(source: string, preferred: string): boolean {
  const escaped = preferred.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:from\\s*|import\\s*\\(\\s*)['"]${escaped}['"]`).test(source);
}
