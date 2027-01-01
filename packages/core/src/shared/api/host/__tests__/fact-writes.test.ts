import { describe, expect, it } from 'vitest';
import type { DshRequest, DshWebRoute } from '@dsh-workbench/shared/host-internal/base';
import { ACTIONS_PREFIX, PREFS_PREFIX } from '@dsh-workbench/shared';
import { createFakeResponse, createFakeRouteHost } from '@dsh-workbench/shared/testing';
import {
  registerActions,
  registerPrefs,
  type PostResource,
} from '@dsh-workbench/shared/host-internal/runtime';



function post(url: string): DshRequest {
  const chunks = [Buffer.from('{}')];
  return {
    method: 'POST',
    url,
    [Symbol.asyncIterator]: () => {
      let index = 0;
      return {
        next: async () =>
          index < chunks.length
            ? { value: chunks[index++], done: false }
            : { value: undefined, done: true },
      };
    },
  } as unknown as DshRequest;
}

describe('写通道 → 事实账本', () => {
  it('★ 偏好写（面板配置）写成功之后记一笔，点名那个资源', async () => {
    const { ctx, routes: registered } = createFakeRouteHost();
    const bumped: string[] = [];
    const table: readonly PostResource[] = [{ resource: 'panels', handle: () => ({ ok: true }) }];
    registerPrefs(ctx, table, (resource: string) => bumped.push(resource));

    const { res } = createFakeResponse();
    await (registered[0] as DshWebRoute).handler(post(`${PREFS_PREFIX}/panels`), res);

    expect(bumped).toEqual(['panels']);
  });

  it('★ 动作（"发到 XX 环境"跑完）也记一笔 —— 卡片据此自己重画', async () => {
    const { ctx, routes: registered } = createFakeRouteHost();
    const bumped: string[] = [];
    registerActions(ctx, [{ resource: 'inventory/release', handle: () => ({ ok: true }) }], (resource: string) =>
      bumped.push(resource),
    );

    const { res } = createFakeResponse();
    await (registered[0] as DshWebRoute).handler(post(`${ACTIONS_PREFIX}/inventory/release`), res);

    expect(bumped).toEqual(['inventory/release']);
  });

  it('**失败的写不记**（没落盘就没有"变了"这回事）—— 与供给路由的口径刻意不同', async () => {
    const { ctx, routes: registered } = createFakeRouteHost();
    const bumped: string[] = [];
    registerPrefs(
      ctx,
      [
        {
          resource: 'panels',
          handle: () => {
            throw new Error('写失败了');
          },
        },
      ],
      (resource: string) => bumped.push(resource),
    );

    const { res, state } = createFakeResponse();
    await (registered[0] as DshWebRoute).handler(post(`${PREFS_PREFIX}/panels`), res);

    expect(JSON.parse(state.body)).toMatchObject({ ok: false });
    expect(bumped).toEqual([]);
  });
});
