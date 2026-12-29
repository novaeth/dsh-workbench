import type { DshHostContext } from '@dsh-workbench/shared/host-internal';
import type { AdapterSet, BrowserBridgePort, BrowserCaptureRow, RuntimeCommandSurface } from '@dsh-workbench/shared/host-internal';
import { WORKBENCH_ADAPTERS, browserBridgeOfAdapter } from '@dsh-workbench/shared/host-internal';

export function surfaceOf(ctx: DshHostContext): RuntimeCommandSurface | undefined {
  const adapters = ctx.get(WORKBENCH_ADAPTERS, false) as AdapterSet | undefined;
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
  const adapters = ctx.get(WORKBENCH_ADAPTERS, false) as AdapterSet | undefined;
  return adapters === undefined ? undefined : browserBridgeOfAdapter(adapters, ctx);
}
