import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { BrowserBridgePort, RuntimeCommandSurface } from '@dsh-workbench/shared/host-internal/adapters';
import type { BrowserCaptureRow } from '@dsh-workbench/shared/host-internal/base';
import { WORKBENCH_ADAPTERS, browserBridgeOfAdapter } from '@dsh-workbench/shared/host-internal/adapters';
import { portOf } from '@/kernel/host/host-ports';

export function surfaceOf(ctx: DshHostContext): RuntimeCommandSurface | undefined {
  const adapters = portOf(ctx, WORKBENCH_ADAPTERS, false);
  return adapters?.runtime.commandSurface?.(ctx);
}

function surfaceReaderOf<T>(
  ctx: DshHostContext,
  pick: (surface: RuntimeCommandSurface) => ((text: string) => T) | undefined,
): ((text: string) => T) | undefined {
  const surface = surfaceOf(ctx);
  if (surface === undefined) return undefined;
  const read = pick(surface);
  return read === undefined ? undefined : (text: string) => read.call(surface, text);
}

export function browserReadOf(ctx: DshHostContext): ((stdout: string) => unknown) | undefined {
  return surfaceReaderOf<unknown>(ctx, (surface) => surface.commandResult);
}

export function browserRowsOf(ctx: DshHostContext): ((text: string) => readonly BrowserCaptureRow[]) | undefined {
  return surfaceReaderOf<readonly BrowserCaptureRow[]>(ctx, (surface) => surface.browserCapture);
}

export function browserBridgeOf(ctx: DshHostContext): BrowserBridgePort | undefined {
  const adapters = portOf(ctx, WORKBENCH_ADAPTERS, false);
  return adapters === undefined ? undefined : browserBridgeOfAdapter(adapters, ctx);
}
