import { describe, expect, it } from 'vitest';
import { adapterContractGaps, adapterContractProblems } from '../../host/adapters/adapter-contract.js';
import { ADAPTER_SET_API_VERSION } from '../../host/adapters/adapters.js';
import { BROWSER_TOOL_KINDS } from '../../host/adapters/browser-bridge.js';
import { fakeAdapterSet } from '../fake-adapter-set.js';

const ctx = { get: () => undefined } as never;

describe('假集合：证明协议是闭合的', () => {
  it('一个最小的外来实现（不含任何具体运行时）也能过整份契约', () => {
    expect(adapterContractGaps(fakeAdapterSet(), ctx)).toEqual([]);
  });

  it('它声明的能力与所给端口自洽 —— 外壳不该能从它身上猜到任何具体运行时', () => {
    expect(fakeAdapterSet().runtime.capabilities(ctx)).toEqual({
      console: true,
      pluginMarket: true,
      browserBridge: false,
    });
  });

  it('只覆盖一个端口成员，其余默认值保持原样', () => {
    const set = fakeAdapterSet({
      runtime: {
        capabilities: () => ({ console: true, pluginMarket: false, browserBridge: false }),
      },
    });

    expect(set.runtime.capabilities(ctx).console).toBe(true);
    expect(set.runtime.commandSurface?.(ctx)?.name).toBe('fake');
    expect(set.runtime.profile?.(ctx)?.label).toBe('fake');
    expect(set.apiVersion).toBe(ADAPTER_SET_API_VERSION);
    expect(set.id).toBe('fake-adapter-set');
  });

  it('只覆盖 supply 的一个成员，其余供应端口成员照旧', async () => {
    const set = fakeAdapterSet({ supply: { env: { latestVersion: async () => '1.2.3' } } });

    expect(await set.supply.env.latestVersion({ seam: {} as never, name: 'x', registry: 'https://registry.invalid/' })).toBe('1.2.3');
    expect(set.supply.modules.isolatedRoot()).toBe(fakeAdapterSet().supply.modules.isolatedRoot());
    expect(set.supply.env.resolvePluginSource(undefined, {}, { mode: 'update', plugin: 'demo' })).toMatchObject({ ok: true });
  });

  it('默认假行为：DataReader 回标记、profile / probe 的回执与空端口一致', async () => {
    const set = fakeAdapterSet();

    expect(await set.data.read({ kind: 'http', url: 'https://example.com/x' })).toEqual({
      ok: true,
      data: { adapterSet: 'fake' },
    });
    expect(set.profile?.dirOf(ctx)).toBeNull();
    expect(await set.probe?.probeUnits({ seam: {} as never, runtimeCommands: {}, units: [] })).toEqual([]);
  });

  it('浏览器桥能力开着但端口没给，契约要点出来', () => {
    const set = fakeAdapterSet({
      runtime: {
        capabilities: () => ({ console: false, pluginMarket: false, browserBridge: true }),
      },
    });

    expect(adapterContractGaps(set, ctx)).toContain(
      'runtime.capabilities().browserBridge 为真，但没给浏览器桥端口（AdapterSet.browserBridge 或 runtime.browserBridge(ctx)）',
    );
  });

  it('浏览器桥端口给了，但工具面缺一种或参数说明为空，契约要点出来', () => {
    const set = fakeAdapterSet({
      runtime: {
        capabilities: () => ({ console: false, pluginMarket: false, browserBridge: true }),
        browserBridge: () => ({
          tools: () =>
            BROWSER_TOOL_KINDS.filter((kind) => kind !== 'dialog').map((kind) => ({
              kind,
              argsHelp: kind === 'click' ? '' : '参数说明',
            })),
          run: async () => ({
            ok: true,
            stdout: '',
            stderr: '',
            exitCode: 0,
            timedOut: false,
            truncated: false,
          }),
        }),
      },
    });
    const gaps = adapterContractGaps(set, ctx);

    expect(gaps).toContain('browserBridge.tools() 缺 dialog 的参数说明');
    expect(gaps).toContain('browserBridge.tools() 的 click 没有参数说明');
  });

  it('顶层浏览器桥声明不支持 tools → 不要求 14 种工具，也不再看 runtime 的能力位', () => {
    const set = fakeAdapterSet({
      browserBridge: {
        tools: () => [],
        run: async () => ({ ok: true, stdout: '', stderr: '', exitCode: 0, timedOut: false, truncated: false }),
        capabilities: () => ({ tools: false, record: true }),
      },
    });

    expect(adapterContractGaps(set, ctx)).toEqual([]);
  });

  it('契约检查自己抛错时收成一条 problem，不让装载过程炸掉', () => {
    const set = fakeAdapterSet({
      runtime: {
        capabilities: () => {
          throw new Error('boom');
        },
      },
    });

    expect(adapterContractProblems(set, ctx)).toEqual(['检查适配器契约时抛错：boom']);
  });

  it('品牌标给了空串，契约要点出来', () => {
    const profile = fakeAdapterSet().runtime.profile?.(ctx);
    if (profile === undefined) throw new Error('假集合没给 profile');
    const set = fakeAdapterSet({
      runtime: {
        profile: () => ({ ...profile, brandIcon: '' }),
      },
    });

    expect(adapterContractGaps(set, ctx)).toContain('runtime.profile().brandIcon 给了但不是非空字符串');
  });

  it('测试替身的默认命令是中性名字，命令面不再带 browser', () => {
    const set = fakeAdapterSet();
    const surface = set.runtime.commandSurface?.(ctx);
    expect(surface?.name).toBe('fake');
    expect(surface).not.toHaveProperty('browser');

    const resolved = set.supply.env.resolvePluginSource(undefined, {}, { mode: 'update', plugin: 'demo' });
    expect(resolved.ok).toBe(true);
    if (resolved.ok) expect(resolved.line).toContain('fake-runtime');
  });
});
