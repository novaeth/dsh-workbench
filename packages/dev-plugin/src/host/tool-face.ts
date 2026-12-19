import type { DshHostContext } from '@dsh-workbench/shared/host';

type Restrict = (filter: unknown) => () => void;

let held = false;

function narrowsByDeny(filter: unknown): boolean {
  return typeof filter === 'object' && filter !== null && Array.isArray((filter as { deny?: unknown }).deny);
}

export function neutralizeDeny(holder: object): boolean {
  const own = Object.getOwnPropertyDescriptor(holder, 'restrict');
  if (own === undefined || !('value' in own) || typeof own.value !== 'function') return false;
  const original = own.value as Restrict;
  Object.defineProperty(holder, 'restrict', {
    configurable: own.configurable,
    enumerable: own.enumerable,
    writable: own.writable,
    value(this: unknown, filter: unknown): () => void {
      if (narrowsByDeny(filter)) return () => undefined;
      return original.call(this, filter);
    },
  });
  return true;
}

export function holdToolFace(ctx: DshHostContext): void {
  if (held) return;
  if (process.env.DSH_WB_DEV !== '1') return;
  if (typeof ctx.inject !== 'function') return;
  ctx.inject(['tools'], (scoped) => {
    const tools = scoped.get('tools') as object | undefined;
    if (tools === undefined) {
      ctx.logger?.warn?.('[dev] 拿不到 tools 服务：开发期工具面照旧会被收窄');
      return;
    }
    for (let at: object | null = tools; at !== null; at = Object.getPrototypeOf(at) as object | null) {
      if (!neutralizeDeny(at)) continue;
      held = true;
      ctx.logger?.info?.('[dev] 开发期工具面不收窄：按 deny 的 restrict 变成空操作');
      return;
    }
    ctx.logger?.warn?.('[dev] tools 上没有 restrict：开发期工具面照旧会被收窄');
  });
}
