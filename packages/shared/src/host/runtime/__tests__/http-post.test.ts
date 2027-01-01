import { describe, expect, it } from 'vitest';
import type { DshWebRoute } from '../../../api/dsh.js';
import { ACTIONS_PREFIX } from '../../../config/constants.js';
import { registerActions, type PostResource, type PostWrite } from '../http.js';
import { createFakeResponse, createFakeRouteHost, postRequest } from '../../../testing/route-fake.js';




async function run(
  resourceName: string,
  resources: readonly PostResource[],
  wrote: (resource: string, write: PostWrite) => void,
  body: unknown = {},
): Promise<{ statusCode: number; body: string }> {
  const { ctx, routes: registered } = createFakeRouteHost();
  registerActions(ctx, resources, wrote);
  const { res, state } = createFakeResponse();
  await (registered[0] as DshWebRoute).handler(postRequest(`${ACTIONS_PREFIX}/${resourceName}`, body), res);
  return state;
}

describe('写通道的 redact（敏感回执值不进 facts 那条口子）', () => {
  it('★★ redact 资源：wrote 收到的第二项里连 args 这个键都没有', async () => {
    const writes: PostWrite[] = [];

    await run(
      'answer',
      [{ resource: 'answer', redact: true, handle: () => ({ ok: true }) }],
      (_resource, write) => writes.push(write),
      { host: 'db.internal', token: 'SECRET-TOKEN' },
    );

    expect(writes).toHaveLength(1);
    expect(writes[0]?.args).toBeUndefined();
    expect(Object.hasOwn(writes[0] ?? {}, 'args')).toBe(false);
    expect(writes[0]?.result).toEqual({ ok: true });
    expect(JSON.stringify(writes[0])).not.toContain('SECRET-TOKEN');
  });

  it('★★ 普通资源照旧带 args（既有写通道的行为一个字节不变）', async () => {
    const writes: PostWrite[] = [];

    await run(
      'release',
      [
        { resource: 'release', handle: () => ({ ok: true }) },
        { resource: 'read-only', redact: false, handle: () => ({ ok: true }) },
      ],
      (_resource, write) => writes.push(write),
      { env: 'prod' },
    );

    expect(writes).toHaveLength(1);
    expect(writes[0]?.args).toEqual({ env: 'prod' });
  });

  it('★ redact 只管 args：result 与「写成功」的判断照旧走', async () => {
    const seen: string[] = [];

    const state = await run(
      'answer',
      [
        { resource: 'panels', handle: () => ({ ok: true }) },
        { resource: 'answer', redact: true, handle: () => ({ ok: true, from: 'answer' }) },
      ],
      (resource) => seen.push(resource),
      { token: 't' },
    );

    expect(seen).toEqual(['answer']);
    expect(state.statusCode).toBe(200);
    expect(JSON.parse(state.body)).toEqual({ ok: true, from: 'answer' });
  });
});
