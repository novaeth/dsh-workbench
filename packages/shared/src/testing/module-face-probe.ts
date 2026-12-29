import { messageOf } from '../contract/guards.js';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { HostContext } from '../contract/unit/module-context.js';
import { UNITS_SERVICE } from '../contract/protocol/services.js';
import { createFakeLogger } from './host-fakes.js';

function anyStub(path = 'stub'): unknown {
  const target = function (): unknown {
    return anyStub(`${path}()`);
  };
  return new Proxy(target, {
    get(_target, key) {
      if (key === Symbol.toPrimitive) return () => 0;
      if (key === Symbol.iterator) return function* () {};
      if (key === 'then') return undefined;
      if (key === 'length') return 0;
      if (key === 'toString') return () => path;
      return anyStub(`${path}.${String(key)}`);
    },
    apply() {
      return anyStub(`${path}()`);
    },
  });
}

export function fakeReact(): Record<string, unknown> {
  const element = (type: unknown, props?: Record<string, unknown> | null, ...children: unknown[]): unknown => ({
    type,
    props: props ?? {},
    children,
  });
  const passthrough = (props?: Record<string, unknown> | null, ...children: unknown[]): unknown =>
    element('stub:passthrough', props, ...children);
  const base: Record<string, unknown> = {
    createElement: element,
    createElementNS: (_namespace: unknown, type: unknown, props?: Record<string, unknown> | null, ...children: unknown[]) =>
      element(type, props, ...children),
    Fragment: 'Fragment',
    Component: class {},
    PureComponent: class {},
    createContext: (value: unknown) => ({ Provider: passthrough, Consumer: passthrough, _currentValue: value }),
    useContext: () => anyStub('context'),
    useState: (initial: unknown) => [typeof initial === 'function' ? (initial as () => unknown)() : initial, () => {}],
    useReducer: (_reducer: unknown, initial: unknown) => [initial, () => {}],
    useMemo: (factory: () => unknown) => factory(),
    useCallback: (factory: unknown) => factory,
    useRef: (initial: unknown) => ({ current: initial ?? null }),
    useEffect: () => {},
    useLayoutEffect: () => {},
    useInsertionEffect: () => {},
    useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
    useId: () => 'wb-id',
    useTransition: () => [false, (fn: () => unknown) => fn()],
    useDeferredValue: (value: unknown) => value,
    isValidElement: (value: unknown) => typeof value === 'object' && value !== null && 'type' in value,
    cloneElement: (node: { type?: unknown; props?: Record<string, unknown> }, props?: Record<string, unknown> | null, ...children: unknown[]) =>
      element(node.type, { ...(node.props ?? {}), ...(props ?? {}) }, ...children),
    memo: (fn: unknown) => fn,
    forwardRef: (fn: unknown) => fn,
    Children: {
      toArray: (value: unknown) =>
        Array.isArray(value) ? value : value === undefined || value === null ? [] : [value],
      map: (value: unknown, fn: (one: unknown) => unknown) =>
        (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]).map(fn),
      count: (value: unknown) =>
        Array.isArray(value) ? value.length : value === undefined || value === null ? 0 : 1,
    },
  };
  return new Proxy(base, { get: (target, key) => (key in target ? Reflect.get(target, key) : () => null) });
}

function fakeJsxRuntime(): Record<string, unknown> {
  const react = fakeReact();
  const create = react.createElement as (
    type: unknown,
    props?: Record<string, unknown> | null,
    ...children: unknown[]
  ) => unknown;
  const render = (type: unknown, props?: Record<string, unknown> | null): unknown => {
    const children = (props?.children ?? []) as readonly unknown[];
    return create(type, props, ...children);
  };
  return {
    Fragment: react.Fragment,
    jsx: render,
    jsxs: render,
    jsxDEV: render,
  };
}

export function fakeDshPackage(): Record<string, unknown> {
  const stub = (props?: { children?: unknown } | null) => ({
    type: 'stub:dsh',
    props: props ?? {},
    children:
      props?.children === undefined ? [] : Array.isArray(props.children) ? props.children : [props.children],
  });
  return new Proxy({} as Record<string, unknown>, { get: () => stub });
}

export function fakeKit(): Record<string, unknown> {
  const callable = () => anyStub('result');
  return {
    hooks: new Proxy({} as Record<string, unknown>, { get: () => callable }),
    components: new Proxy({} as Record<string, unknown>, {
      get: (_target, key) => (props?: { children?: unknown } | null) => {
        const kids = props?.children;
        return {
          type: `stub:${String(key)}`,
          props: props ?? {},
          children: kids === undefined ? [] : Array.isArray(kids) ? kids : [kids],
        };
      },
    }),
    api: new Proxy({} as Record<string, unknown>, { get: () => callable }),
    lib: anyStub('lib'),
  };
}

export interface FakeHostContextOptions {
  readonly services?: Readonly<Record<string, unknown>>;
  readonly onEffect?: (cleanup: () => void) => void;
}

export interface FakeHostContext extends HostContext {
  provide?(name: string, value: unknown): void;
}

export function createFakeHostContext(options: FakeHostContextOptions = {}): FakeHostContext {
  const services: Record<string, unknown> = { ...(options.services ?? {}) };
  const logger = { ...createFakeLogger().logger, error: () => {} };
  return {
    get<T = unknown>(name: string): T | undefined {
      return services[name] as T | undefined;
    },
    effect(effect, _label) {
      const cleanup = effect();
      if (typeof cleanup === 'function' && options.onEffect !== undefined) options.onEffect(cleanup);
      return undefined;
    },
    provide(name: string, value: unknown): void {
      services[name] = value;
    },
    logger,
  };
}

export type FaceProbeProblemKind = 'missing' | 'import' | 'load' | 'export' | 'apply' | 'register';

export interface FaceProbeProblem {
  readonly kind: FaceProbeProblemKind;
  readonly message: string;
}

export interface HostFaceProbe {
  readonly face: unknown;
  readonly problems: readonly FaceProbeProblem[];
}

export interface ClientFaceProbe {
  readonly registered: unknown;
  readonly problems: readonly FaceProbeProblem[];
}

export interface ClientFaceProbeOptions {
  readonly kit?: () => unknown;
  readonly location?: { readonly search: string; readonly href: string };
}

function errorText(error: unknown): string {
  return messageOf(error);
}

export async function probeHostApply(hostFile: string): Promise<HostFaceProbe> {
  if (!existsSync(hostFile)) return { face: undefined, problems: [{ kind: 'missing', message: '' }] };
  let mod: { apply?: unknown };
  try {
    mod = (await import(pathToFileURL(hostFile).href)) as { apply?: unknown };
  } catch (error) {
    return { face: undefined, problems: [{ kind: 'import', message: errorText(error) }] };
  }
  if (typeof mod.apply !== 'function') {
    return { face: undefined, problems: [{ kind: 'export', message: '' }] };
  }
  const faces: unknown[] = [];
  const ctx = createFakeHostContext({
    services: {
      [UNITS_SERVICE]: {
        register: (face: unknown) => {
          faces.push(face);
          return () => {};
        },
      },
    },
  });
  try {
    (mod.apply as (ctx: HostContext) => void)(ctx);
  } catch (error) {
    return { face: undefined, problems: [{ kind: 'apply', message: errorText(error) }] };
  }
  if (faces.length === 0) return { face: undefined, problems: [{ kind: 'register', message: '' }] };
  return { face: faces[0], problems: [] };
}

interface LoadedClientEntry {
  readonly id?: unknown;
  readonly factory: (require: (id: string) => unknown) => unknown;
}

function loadClientExports(clientFile: string, makeKit: () => unknown, location: { readonly search: string; readonly href: string }): unknown {
  let captured: LoadedClientEntry | undefined;
  const fakeWindow = {
    location,
    __ModuleLoader__: {
      load: (entry: LoadedClientEntry) => {
        captured = entry;
      },
    },
  };
  const source = readFileSync(clientFile, 'utf8');
  const factoryOf = new Function('window', `${source}\nreturn undefined;`) as (window: unknown) => unknown;
  factoryOf(fakeWindow);
  if (captured === undefined) throw new Error('client.js 没有调用 __ModuleLoader__.load()');
  const module = { exports: {} as unknown };
  const fakeRequire = (id: string): unknown => {
    if (id === 'react') return fakeReact();
    if (id === 'react/jsx-runtime' || id === 'react/jsx-dev-runtime') return fakeJsxRuntime();
    if (id === '@dsh-workbench/core/client') return { kit: makeKit() };
    if (id.startsWith('@deepseek-ai/')) return fakeDshPackage();
    throw new Error(`产物 require 了没有桩的外部依赖：${id}`);
  };
  const produced = captured.factory(fakeRequire);
  return produced ?? module.exports;
}

export function probeClientApply(clientFile: string, options: ClientFaceProbeOptions = {}): ClientFaceProbe {
  const makeKit = options.kit ?? fakeKit;
  const location = options.location ?? { search: '', href: '' };
  let exports: unknown;
  try {
    exports = loadClientExports(clientFile, makeKit, location);
  } catch (error) {
    return { registered: undefined, problems: [{ kind: 'load', message: errorText(error) }] };
  }
  const face = exports as { apply?: unknown; default?: { apply?: unknown } } | undefined;
  const apply = face?.apply ?? face?.default?.apply;
  if (typeof apply !== 'function') {
    return { registered: undefined, problems: [{ kind: 'export', message: '' }] };
  }
  let registered: unknown;
  const ctx = createFakeHostContext({
    services: {
      [UNITS_SERVICE]: {
        registerUnit: (value: unknown) => {
          registered = value;
          return () => {};
        },
      },
    },
  });
  try {
    (apply as (ctx: HostContext) => void)(ctx);
  } catch (error) {
    return { registered: undefined, problems: [{ kind: 'apply', message: errorText(error) }] };
  }
  if (registered === undefined) {
    return { registered: undefined, problems: [{ kind: 'register', message: '' }] };
  }
  return { registered, problems: [] };
}
