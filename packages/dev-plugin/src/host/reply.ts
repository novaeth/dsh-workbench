import type { DshRequest, DshResponse } from '@dsh-workbench/shared/host-internal/dsh';
import type { FaultMode, World } from '@dsh-workbench/testkit';
import { faultOf, projectRoute } from '@dsh-workbench/testkit';
import { systemTimers } from '@dsh-workbench/shared/host-internal/runtime';
import { scaledMs } from './time';

function writable(res: DshResponse): boolean {
  return res.writableEnded !== true && res.destroyed !== true;
}

export function sendJson(res: DshResponse, status: number, payload: unknown): void {
  if (!writable(res)) return;
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function sendText(res: DshResponse, status: number, body: string): void {
  if (!writable(res)) return;
  res.statusCode = status;
  res.setHeader('content-type', 'text/plain; charset=utf-8');
  res.end(body);
}

function failureOf(route: string, fault: FaultMode): { readonly status: number; readonly payload: unknown } {
  if (fault.kind === 'http') {
    return {
      status: fault.status,
      payload: fault.body ?? {
        ok: false,
        error: { code: 'fixture-http', message: `夹具把 ${route} 回成 HTTP ${fault.status}` },
      },
    };
  }
  return {
    status: 500,
    payload: { ok: false, error: { code: 'read-failed', message: fault.kind === 'adapter-error' ? fault.error : '夹具故障' } },
  };
}

export type FaultOutcome = 'none' | 'responded' | 'held';

export async function applyFault(world: World, route: string, res: DshResponse): Promise<FaultOutcome> {
  const fault = faultOf(world, route);
  if (fault?.kind === 'envelope') {
    sendJson(res, 200, fault.body);
    return 'responded';
  }
  if (fault?.kind === 'text') {
    sendText(res, fault.status, fault.body);
    return 'responded';
  }
  if (fault?.kind === 'http' || fault?.kind === 'adapter-error') {
    const failure = failureOf(route, fault);
    sendJson(res, failure.status, failure.payload);
    return 'responded';
  }
  if (fault?.kind === 'latency') {
    await new Promise<void>((resolve) => {
      systemTimers.setTimeout(() => resolve(), scaledMs(fault.ms));
    });
    return 'none';
  }
  if (fault?.kind === 'hang') return 'held';
  return 'none';
}

export interface ReplyResult {
  readonly held: boolean;
}

export async function reply(
  world: World,
  route: string,
  req: DshRequest,
  res: DshResponse,
): Promise<ReplyResult> {
  const outcome = await applyFault(world, route, res);
  if (outcome !== 'none') return { held: outcome === 'held' };
  const raw = req.url ?? '/';
  const cut = raw.indexOf('?');
  const query = new URLSearchParams(cut === -1 ? '' : raw.slice(cut + 1));
  const payload = projectRoute(world, route, query);
  if (payload === undefined) {
    sendJson(res, 404, { ok: false, error: { code: 'not-found', message: `夹具没有这条投影：${route}` } });
    return { held: false };
  }
  const enveloped =
    route === 'bundle-inspect' || route === 'bundle-registries'
      ? { ...(payload as Record<string, unknown>), ok: true }
      : payload;
  sendJson(res, 200, enveloped);
  return { held: false };
}
