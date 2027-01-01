import { describe, expect, it } from 'vitest';
import type { DshWebRoute } from '../../../api/dsh.js';
import { PROVISION_PREFIX } from '../../../config/constants.js';
import { WorkbenchDataError } from '../../data/data-error.js';
import { registerProvision } from '../http.js';
import { createFakeResponse, createFakeRouteHost, postRequest } from '../../../testing/route-fake.js';




describe('供给通道：handler 抛了要在日志里留痕', () => {
  it('★ 抛异常：响应照旧 ok:false，日志记下是哪个动作、哪个目标、什么原因', async () => {
    const { ctx, routes: registered, warnings } = createFakeRouteHost();
    registerProvision(
      ctx,
      {
        handle: () => {
          throw new WorkbenchDataError('install-failed', '命令失败（退出码 1）：ERR_PNPM_FETCH_401');
        },
      },
      { bump: () => {} },
    );

    const { res, state } = createFakeResponse();
    await (registered[0] as DshWebRoute).handler(
      postRequest(PROVISION_PREFIX, { action: 'install-bundle', spec: 'opencli-plugin-grafana' }),
      res,
    );

    expect(state.statusCode).toBe(200);
    expect(JSON.parse(state.body)).toMatchObject({ ok: false });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('provision install-bundle opencli-plugin-grafana');
    expect(warnings[0]).toContain('ERR_PNPM_FETCH_401');
  });

  it('带 requestId 的失败回执标 journaled，供客户端区分 display / 本地卡', async () => {
    const { ctx, routes: registered } = createFakeRouteHost();
    registerProvision(
      ctx,
      {
        handle: () => {
          throw new WorkbenchDataError('install-failed', '命令失败');
        },
      },
      { bump: () => {} },
    );

    const { res, state } = createFakeResponse();
    await (registered[0] as DshWebRoute).handler(
      postRequest(PROVISION_PREFIX, { action: 'install-bundle', spec: '@a/b', requestId: 'req-1' }),
      res,
    );

    expect(JSON.parse(state.body)).toMatchObject({ ok: false, journaled: true, requestId: 'req-1' });
  });

  it('成了就不该有这条日志（否则日志里全是噪音）', async () => {
    const { ctx, routes: registered, warnings } = createFakeRouteHost();
    registerProvision(ctx, { handle: () => ({ ok: true }) }, { bump: () => {} });

    const { res } = createFakeResponse();
    await (registered[0] as DshWebRoute).handler(postRequest(PROVISION_PREFIX, { action: 'install', unit: 'hello' }), res);

    expect(warnings).toEqual([]);
  });
});
