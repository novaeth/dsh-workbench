import { describe, expect, it } from 'vitest';
import type { DshRequest, DshResponse } from '@dsh-workbench/shared/host-internal/base';
import {
  capabilityOf,
  installedModule,
  panelUnit,
  workspacePanel,
  world,
} from '@dsh-workbench/testkit';
import { createFixtureHost, marketActionStateOf } from '../host';
import type { ActivityEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { TAKEOVER_ROUTES, pathOf, validateTakeover } from '../takeover';

function fakeResponse(): { res: DshResponse; read(): { status: number; body: unknown } } {
  const state: { status: number; body: string } = { status: 0, body: '' };
  const res = {
    statusCode: 0,
    setHeader: () => undefined,
    end: (body: string) => {
      state.status = res.statusCode;
      state.body = body;
    },
  } as unknown as DshResponse;
  return {
    res,
    read: () => ({ status: state.status, body: state.body === '' ? null : JSON.parse(state.body) }),
  };
}

function request(url: string): DshRequest {
  return { url } as DshRequest;
}

function writeRequest(body: unknown): DshRequest {
  return {
    method: 'POST',
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(JSON.stringify(body));
    },
  } as unknown as DshRequest;
}

function brokenRequest(): DshRequest {
  return {
    method: 'POST',
    async *[Symbol.asyncIterator]() {
      yield Buffer.from('{"action":"install",');
      throw new Error('aborted');
    },
  } as unknown as DshRequest;
}

function controlRequest(body: unknown): DshRequest {
  return {
    method: 'POST',
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(JSON.stringify(body));
    },
  } as unknown as DshRequest;
}

function sample() {
  return world({
    modules: [installedModule('issues')],
    capabilities: [capabilityOf('issues')],
    workspaces: [workspacePanel('w1', [panelUnit('issues')], { path: '/repo' })],
  });
}

describe('夹具宿主：只接管清单里的精确路由', () => {
  it('★ 清单本身合法，且每条路径都在工作台 API 前缀下', () => {
    expect(validateTakeover(TAKEOVER_ROUTES)).toEqual([]);
    expect(TAKEOVER_ROUTES.map((item) => pathOf(item.route))).toContain('/workbench/api/unit-manifests');
    expect(TAKEOVER_ROUTES.every((item) => pathOf(item.route).startsWith('/workbench/api/'))).toBe(true);
  });

  it('读口按世界投影作答', async () => {
    const host = createFixtureHost(sample());
    const { res, read } = fakeResponse();

    await host.handle('unit-manifests', request('/workbench/api/unit-manifests'), res);

    const reply = read();
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ manifests: [{ id: 'issues' }] });
  });

  it('★ preflight 也走读口信封：客户端按 ok 判断，不能收到裸快照', async () => {
    const host = createFixtureHost();
    const { res, read } = fakeResponse();

    await host.handle('preflight', request('/workbench/api/preflight'), res);

    expect(read().body).toMatchObject({ ok: true, phase: 'ready' });
  });

  it('panels 按 path 选中工作区', async () => {
    const host = createFixtureHost(sample());
    const { res, read } = fakeResponse();

    await host.handle('panels', request('/workbench/api/panels?path=%2Frepo'), res);

    expect(read().body).toMatchObject({ units: [{ id: 'issues' }] });
  });

  it('★ HTTP 故障返回真实状态码，不改写成 200 信封', async () => {
    const host = createFixtureHost(world({ faults: { 'unit-manifests': { kind: 'http', status: 503 } } }));
    const { res, read } = fakeResponse();

    await host.handle('unit-manifests', request('/workbench/api/unit-manifests'), res);

    expect(read().status).toBe(503);
  });

  it('适配器故障由宿主侧信封表达', async () => {
    const host = createFixtureHost(
      world({ faults: { 'unit-manifests': { kind: 'adapter-error', error: '注册表连不上' } } }),
    );
    const { res, read } = fakeResponse();

    await host.handle('unit-manifests', request('/workbench/api/unit-manifests'), res);

    expect(read()).toMatchObject({ status: 500, body: { ok: false, error: { code: 'read-failed' } } });
  });

  it('★ 快照路由也吃夹具故障：回了错误就回真实状态码', async () => {
    const host = createFixtureHost(
      world({ faults: { 'panels/market/snapshot': { kind: 'http', status: 503 } } }),
    );
    const { res, read } = fakeResponse();

    await host.handle('panels/market/snapshot', request('/workbench/api/panels/market/snapshot'), res);

    expect(read().status).toBe(503);
  });

  it('★ 写请求体读到一半断了：不抛，回到 ok 响应', async () => {
    const host = createFixtureHost(world({ writes: { provision: { kind: 'live', ms: 5 } } }));
    const { res, read } = fakeResponse();

    await host.handleWrite('provision', brokenRequest(), res);

    expect(read()).toEqual({ status: 200, body: { ok: true, route: 'provision' } });
  });

  it('★ 挂起的写请求在页面断开后释放：不抛，场景照常切过去', async () => {
    const host = createFixtureHost(world({ writes: { provision: { kind: 'hang' } } }));
    const held = fakeResponse();
    await host.handleWrite('provision', brokenRequest(), held.res);
    const control = fakeResponse();

    await host.control(controlRequest({ scene: 'real' }), control.res);

    expect(control.read().body).toMatchObject({ ok: true, scene: 'real' });
    expect(host.scene().id).toBe('real');
  });

  it('★ 挂起时页面断开：切场景不往死响应里写，也不抛', async () => {
    const host = createFixtureHost(world({ faults: { 'panels/market/snapshot': { kind: 'hang' } } }));
    const { res, read } = fakeResponse();
    (res as unknown as { destroyed: boolean }).destroyed = true;
    await host.handle('panels/market/snapshot', request('/workbench/api/panels/market/snapshot'), res);
    const control = fakeResponse();

    await host.control(controlRequest({ scene: 'real' }), control.res);

    expect(read().body).toBeNull();
  });

  it('★ 快照回一段非 JSON 文本：客户端按连不上处理', async () => {
    const host = createFixtureHost(
      world({
        faults: {
          'panels/market/snapshot': { kind: 'text', status: 200, body: '<html>502 Bad Gateway</html>' },
        },
      }),
    );
    const seen: { status: number; body: string } = { status: 0, body: '' };
    const res = {
      statusCode: 0,
      setHeader: () => undefined,
      end: (chunk: string) => {
        seen.status = res.statusCode;
        seen.body = chunk;
      },
    } as unknown as DshResponse;

    await host.handle('panels/market/snapshot', request('/workbench/api/panels/market/snapshot'), res);

    expect(seen).toEqual({ status: 200, body: '<html>502 Bad Gateway</html>' });
  });

  it('★ 真慢动作：写请求在跑时快照里是 working，跑完世界真的变了', async () => {
    const host = createFixtureHost(
      world({
        catalog: {
          manifests: [{ id: 'fixture-argocd', titleKey: 'fixture-argocd.title', card: { order: 1 }, tools: [], host: { inject: [] } }],
          installable: ['fixture-argocd'],
          refusals: [],
        },
        writes: { provision: { kind: 'live', ms: 40 } },
      }),
    );
    const write = fakeResponse();
    const pending = host.handleWrite(
      'provision',
      writeRequest({ action: 'install', unit: 'fixture-argocd' }),
      write.res,
    );
    await new Promise((resolve) => setTimeout(resolve, 5));
    const during = fakeResponse();
    await host.handle(
      'panels/market/snapshot',
      request('/workbench/api/panels/market/snapshot'),
      during.res,
    );
    expect(during.read().body).toMatchObject({
      activity: [{ target: 'unit:fixture-argocd', status: 'working', kind: 'installing' }],
    });
    await pending;
    expect(write.read().body).toMatchObject({
      ok: true,
      change: { application: 'applied' },
      module: { kind: 'module', unit: 'fixture-argocd' },
    });
    expect(host.world().machine.modules.map((module) => module.unit)).toContain('fixture-argocd');
    const after = fakeResponse();
    await host.handle(
      'panels/market/snapshot',
      request('/workbench/api/panels/market/snapshot'),
      after.res,
    );
    expect(after.read().body).toMatchObject({
      activity: [{ target: 'unit:fixture-argocd', status: 'succeeded', result: 'installed' }],
    });
  });

  it('★ 真慢动作：install-version 带 spec 时按已装更新走，版本落到 spec', async () => {
    const host = createFixtureHost(
      world({
        modules: [installedModule('fixture-cmdb', { installed: '1.1.10', latest: '1.1.12' })],
        capabilities: [capabilityOf('fixture-cmdb')],
        writes: { provision: { kind: 'live', ms: 40 } },
      }),
    );
    const write = fakeResponse();
    const pending = host.handleWrite(
      'provision',
      writeRequest({ action: 'install-version', spec: '@acme/fixture-cmdb@1.1.12' }),
      write.res,
    );
    await new Promise((resolve) => setTimeout(resolve, 5));
    const during = fakeResponse();
    await host.handle(
      'panels/market/snapshot',
      request('/workbench/api/panels/market/snapshot'),
      during.res,
    );
    expect(during.read().body).toMatchObject({
      activity: [{ target: 'unit:fixture-cmdb', status: 'working', kind: 'updating' }],
    });
    await pending;
    expect(write.read().body).toMatchObject({
      ok: true,
      change: { application: 'restart-required' },
      module: { kind: 'module', unit: 'fixture-cmdb', version: '1.1.12' },
    });
    expect(host.world().machine.modules.find((module) => module.unit === 'fixture-cmdb')?.installed).toBe(
      '1.1.12',
    );
  });

  it('★ 真慢动作：自更新跑完是 pending-restart，世界上的版本真的换了', async () => {
    const host = createFixtureHost(
      world({
        workbench: { pkg: '@dsh-workbench/core', installed: '1.5.5', latest: '1.5.6' },
        writes: { provision: { kind: 'live', ms: 40 } },
      }),
    );
    const write = fakeResponse();
    const pending = host.handleWrite(
      'provision',
      writeRequest({ action: 'update-workbench', name: '@dsh-workbench/core' }),
      write.res,
    );
    await new Promise((resolve) => setTimeout(resolve, 5));
    const during = fakeResponse();
    await host.handle(
      'panels/market/snapshot',
      request('/workbench/api/panels/market/snapshot'),
      during.res,
    );
    expect((during.read().body as { facts: { selfUpdate?: { state?: string } } }).facts.selfUpdate).toMatchObject({
      state: 'running',
    });
    await pending;
    expect(write.read().body).toMatchObject({ ok: true, change: { application: 'restart-required' } });
    expect(host.world().machine.workbench.installed).toBe('1.5.6');
    expect(host.world().machine.selfUpdate).toMatchObject({ state: 'pending-restart' });
  });

  it('★ 真慢动作：卸载跑完世界没有这个模块，能力标成已卸载', async () => {
    const host = createFixtureHost(
      world({
        modules: [installedModule('fixture-jenkins')],
        capabilities: [capabilityOf('fixture-jenkins')],
        writes: { provision: { kind: 'live', ms: 30 } },
      }),
    );
    const write = fakeResponse();
    await host.handleWrite(
      'provision',
      writeRequest({ action: 'uninstall', unit: 'fixture-jenkins' }),
      write.res,
    );
    expect(write.read().body).toMatchObject({ ok: true, change: { application: 'applied' } });
    expect(host.world().machine.modules.map((module) => module.unit)).not.toContain('fixture-jenkins');
    expect(host.world().machine.capabilities).toContainEqual(
      expect.objectContaining({ unit: 'fixture-jenkins', status: 'missing', released: true }),
    );
  });

  it('★ 已装模块清单也吃夹具故障：挂住就不回包', async () => {
    const host = createFixtureHost(world({ faults: { 'panels/market-installed': { kind: 'hang' } } }));
    let ended = false;
    const res = {
      statusCode: 0,
      setHeader: () => undefined,
      end: () => {
        ended = true;
      },
    } as unknown as DshResponse;

    await host.handle('panels/market-installed', request('/workbench/api/panels/market-installed'), res);

    expect(ended).toBe(false);
  });

  it('★ 快照挂住：宿主不回包，页面等 2 分钟超时', async () => {
    const host = createFixtureHost(world({ faults: { 'panels/market/snapshot': { kind: 'hang' } } }));
    let ended = false;
    const res = {
      statusCode: 0,
      setHeader: () => undefined,
      end: () => {
        ended = true;
      },
    } as unknown as DshResponse;

    await host.handle('panels/market/snapshot', request('/workbench/api/panels/market/snapshot'), res);

    expect(ended).toBe(false);
  });

  it('prefs/panels 用更深的 exact 路径盖住 core 的 prefs 前缀', async () => {
    const host = createFixtureHost(sample());
    const { res, read } = fakeResponse();

    await host.handleWrite('prefs/panels', request('/workbench/api/prefs/panels'), res);

    expect(read().body).toMatchObject({ ok: true, route: 'prefs/panels' });
  });

  it('★★ 卸载修复后：按 unit 记、行消失后能落到 succeeded，不留幽灵行', async () => {
    const host = createFixtureHost();
    host.setScene('audit-uninstall-lock');
    const write = fakeResponse();
    const pending = host.handleWrite(
      'provision',
      writeRequest({ action: 'remove-bundle', name: '@acme/fixture-jenkins' }),
      write.res,
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
    const during = fakeResponse();
    await host.handle('panels/market/snapshot', request('/workbench/api/panels/market/snapshot'), during.res);
    expect(during.read().body).toMatchObject({
      activity: [{ target: 'unit:fixture-jenkins', status: 'working', kind: 'removing' }],
    });

    await pending;
    expect(write.read().body).toMatchObject({ ok: true, change: { application: 'applied' } });
    expect(host.world().machine.modules.map((module) => module.unit)).not.toContain('fixture-jenkins');

    await new Promise((resolve) => setTimeout(resolve, 1100));
    const after = fakeResponse();
    await host.handle('panels/market/snapshot', request('/workbench/api/panels/market/snapshot'), after.res);
    expect(after.read().body).toMatchObject({
      activity: [{ target: 'unit:fixture-jenkins', status: 'succeeded', result: 'removed' }],
    });
  });

  it('★★ 审计复现的流程：点取消会走到 onCancel 那一步，回包写成 cancelled', async () => {
    const host = createFixtureHost();
    host.setScene('audit-cancel-install');
    const install = fakeResponse();
    const running = host.handleWrite(
      'provision',
      writeRequest({ action: 'install-bundle', spec: '@acme/module-hello@1.0.0', requestId: 'r-cancel' }),
      install.res,
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    const cancel = fakeResponse();
    await host.handleWrite(
      'provision',
      writeRequest({ action: 'cancel-install', requestId: 'r-cancel' }),
      cancel.res,
    );
    await running;
    expect(install.read().body).toMatchObject({
      ok: true,
      change: { application: 'cancelled' },
      module: { unit: 'fixture-hello' },
    });
    expect(host.world().machine.modules.map((module) => module.unit)).not.toContain('fixture-hello');
  });

  it('★★ 取消比安装先到：不丢，等 run 登记上再应用', async () => {
    const host = createFixtureHost();
    host.setScene('audit-cancel-install');
    const cancel = fakeResponse();
    await host.handleWrite(
      'provision',
      writeRequest({ action: 'cancel-install', requestId: 'r-early' }),
      cancel.res,
    );
    const install = fakeResponse();
    const running = host.handleWrite(
      'provision',
      writeRequest({ action: 'install-bundle', spec: '@acme/module-hello@1.0.0', requestId: 'r-early' }),
      install.res,
    );
    await running;
    expect(install.read().body).toMatchObject({ ok: true, change: { application: 'cancelled' } });
  });

  it('★★ 审计复现的流程：写不返回就真的不回包，谁也没给它超时', async () => {
    const host = createFixtureHost();
    host.setScene('audit-working-forever');
    let ended = false;
    const res = {
      statusCode: 0,
      setHeader: () => undefined,
      end: () => {
        ended = true;
      },
    } as unknown as DshResponse;
    void host.handleWrite(
      'provision',
      writeRequest({ action: 'update', unit: 'fixture-cmdb' }),
      res,
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(ended).toBe(false);
    const snapshot = fakeResponse();
    await host.handle('panels/market/snapshot', request('/workbench/api/panels/market/snapshot'), snapshot.res);
    expect(snapshot.read().body).toMatchObject({
      activity: [{ target: 'unit:fixture-cmdb', status: 'working' }],
    });
  });

  it('★★ bundle-inspect 走 ok 信封：缺 ok 时添加模块会卡在「正在检查」', async () => {
    const host = createFixtureHost();
    host.setScene('audit-cancel-install');
    const { res, read } = fakeResponse();
    await host.handle('bundle-inspect', request('/workbench/api/bundle-inspect?spec=%40acme%2Fmodule-hello'), res);
    expect(read().body).toMatchObject({ ok: true, inspection: { status: 'accepted' } });
  });

  it('★★ 客户端更新的动作是 install-version：{unit} 从 spec 里解出来，失败就记 failed', async () => {
    const host = createFixtureHost();
    host.setScene('audit-failed-success');
    const write = fakeResponse();
    const pending = host.handleWrite(
      'provision',
      writeRequest({ action: 'install-version', spec: '@acme/fixture-cmdb@1.1.12', requestId: 'r-up' }),
      write.res,
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
    const during = fakeResponse();
    await host.handle('panels/market/snapshot', request('/workbench/api/panels/market/snapshot'), during.res);
    expect(during.read().body).toMatchObject({
      activity: [{ target: 'unit:fixture-cmdb', status: 'working', kind: 'updating' }],
    });
    await pending;
    expect(write.read().body).toMatchObject({ ok: true, change: { application: 'failed' } });
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const after = fakeResponse();
    await host.handle('panels/market/snapshot', request('/workbench/api/panels/market/snapshot'), after.res);
    expect(after.read().body).toMatchObject({
      activity: [{ target: 'unit:fixture-cmdb', status: 'failed', failure: expect.stringContaining('ERR_PNPM') }],
    });
  });

  it('★★ 事实帧用事实名（market）而不是路由名：否则市场快照根本不会重取', () => {
    const host = createFixtureHost();
    host.setScene('audit-uninstall-lock');
    const frames: string[] = [];
    const res = {
      statusCode: 0,
      setHeader: () => undefined,
      writeHead: () => undefined,
      write: (chunk: string) => {
        frames.push(chunk);
        return true;
      },
      end: () => undefined,
      on: () => undefined,
    } as unknown as DshResponse;
    host.events(request('/workbench/events?since=0'), res);
    const frame = frames.map((one) => one.trim()).find((one) => one.startsWith('data: '));
    const payload = JSON.parse((frame ?? 'data: {}').slice('data: '.length)) as { facts?: string[] };
    expect(payload.facts).toContain('market');
    expect(payload.facts).not.toContain('panels/market/snapshot');
  });

  it('★ 夹具的快照事实与真实宿主同形：只有装了什么，没有源上最新', async () => {
    const host = createFixtureHost(
      world({
        modules: [installedModule('fixture-jenkins', { installed: '1.0.0', latest: '1.1.0' })],
        workbench: { pkg: '@dsh-workbench/core', installed: '1.5.6', latest: '1.5.7' },
      }),
    );
    const { res, read } = fakeResponse();
    await host.handle('panels/market/snapshot', request('/workbench/api/panels/market/snapshot'), res);
    const facts = (read().body as { facts: { versions?: readonly unknown[]; workbenchVersion?: unknown } }).facts;

    expect(facts.workbenchVersion).toEqual({ pkg: '@dsh-workbench/core', installed: '1.5.6' });
    expect(facts.versions).toEqual([
      { unit: 'fixture-jenkins', pkg: '@fixture/fixture-jenkins', installed: '1.0.0' },
    ]);
  });

  it('★ 市场已装清单与快照的 installed 行都取 installed 版本，不取 latest', async () => {
    const host = createFixtureHost(
      world({
        modules: [
          installedModule('fixture-jenkins', {
            installed: '1.0.0',
            latest: '1.1.0',
            sourceId: 'registry',
          }),
        ],
        market: { sources: [{ id: 'registry', label: 'registry', kind: 'npm' }] },
      }),
    );
    const installed = fakeResponse();
    await host.handle('panels/market-installed', request('/workbench/api/panels/market-installed'), installed.res);
    expect(installed.read().body).toMatchObject({
      ok: true,
      modules: [{ unit: 'fixture-jenkins', pkg: '@fixture/fixture-jenkins', version: '1.0.0', sourceId: 'registry' }],
    });

    const snapshot = fakeResponse();
    await host.handle('panels/market/snapshot', request('/workbench/api/panels/market/snapshot'), snapshot.res);
    const facts = (snapshot.read().body as { facts: { installed?: readonly { version?: string }[] } }).facts;
    expect(facts.installed).toMatchObject([{ unit: 'fixture-jenkins', version: '1.0.0' }]);
  });

  it('清单外的路由不会在这里被答成 200', async () => {
    const host = createFixtureHost(sample());
    const { res, read } = fakeResponse();

    await host.handle('not-taken', request('/workbench/api/not-taken'), res);

    expect(read().status).toBe(404);
  });
});

describe('夹具宿主：按 requestId 查市场动作状态', () => {
  function liveWorld() {
    return world({
      catalog: {
        manifests: [
          { id: 'fixture-argocd', titleKey: 'fixture-argocd.title', card: { order: 1 }, tools: [], host: { inject: [] } },
        ],
        installable: ['fixture-argocd'],
        refusals: [],
      },
      writes: { provision: { kind: 'live', ms: 40 } },
    });
  }

  it('★ 在跑 → in-flight，落定 → settled，查无 → unknown', async () => {
    const host = createFixtureHost(liveWorld());
    const write = fakeResponse();
    const pending = host.handleWrite(
      'provision',
      writeRequest({ action: 'install', unit: 'fixture-argocd', requestId: 'req-action-1' }),
      write.res,
    );
    await new Promise((resolve) => setTimeout(resolve, 5));

    const during = fakeResponse();
    await host.handle(
      'panels/market/action',
      request('/workbench/api/panels/market/action?requestId=req-action-1'),
      during.res,
    );
    expect(during.read().body).toMatchObject({
      ok: true,
      state: 'in-flight',
      entry: { requestId: 'req-action-1', status: 'working' },
    });

    await pending;
    const after = fakeResponse();
    await host.handle(
      'panels/market/action',
      request('/workbench/api/panels/market/action?requestId=req-action-1'),
      after.res,
    );
    expect(after.read().body).toMatchObject({
      ok: true,
      state: 'settled',
      entry: { requestId: 'req-action-1', status: 'succeeded' },
    });

    const missing = fakeResponse();
    await host.handle(
      'panels/market/action',
      request('/workbench/api/panels/market/action?requestId=never-started'),
      missing.res,
    );
    expect(missing.read().body).toEqual({ ok: true, state: 'unknown' });
  });

  it('★ 终态集合与 core 一致：interrupted 不是终态', () => {
    expect(marketActionStateOf({ status: 'interrupted' } as unknown as ActivityEntry)).toBe('in-flight');
    expect(marketActionStateOf({ status: 'working' } as unknown as ActivityEntry)).toBe('in-flight');
    expect(marketActionStateOf({ status: 'succeeded' } as unknown as ActivityEntry)).toBe('settled');
    expect(marketActionStateOf({ status: 'unconfirmed' } as unknown as ActivityEntry)).toBe('settled');
    expect(marketActionStateOf(undefined)).toBe('unknown');
  });
});
