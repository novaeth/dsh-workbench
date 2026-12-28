import { describe, expect, it } from 'vitest';
import { ensurePreflightRoute } from '../workbench/preflight-fallback';

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('启动页预检兜底', () => {
  it('没有适配器预检时注册一个 ready 路由', async () => {
    const routes: Record<string, (search: URLSearchParams) => unknown> = {};
    expect(ensurePreflightRoute(routes, {})).toBe(true);
    const reply = (await routes['preflight']?.(new URLSearchParams())) as Record<string, unknown>;
    expect(reply).toMatchObject({ ok: true, phase: 'ready', steps: [] });
  });

  it('适配器已经注册了预检就不覆盖', () => {
    const existing = (): { ok: true; custom: true } => ({ ok: true, custom: true });
    const routes: Record<string, (search: URLSearchParams) => unknown> = { preflight: existing };
    expect(ensurePreflightRoute(routes, {})).toBe(false);
    expect(routes['preflight']).toBe(existing);
  });

  it('给了 runtime.check 就把它显示成 runtime 步骤，并真的跑一次', async () => {
    let calls = 0;
    const routes: Record<string, (search: URLSearchParams) => unknown> = {};
    ensurePreflightRoute(routes, {
      label: 'Demo',
      check: async () => {
        calls += 1;
        return { ok: true, detail: '连上了' };
      },
    });
    const first = (await routes['preflight']?.(new URLSearchParams())) as Record<string, unknown>;
    expect(first).toMatchObject({ phase: 'checking' });
    await tick();
    const second = (await routes['preflight']?.(new URLSearchParams())) as Record<string, unknown>;
    expect(calls).toBe(1);
    expect(second).toMatchObject({
      ok: true,
      phase: 'ready',
      steps: [{ id: 'runtime', label: 'Demo', status: 'ok', detail: '连上了' }],
    });
  });
});
