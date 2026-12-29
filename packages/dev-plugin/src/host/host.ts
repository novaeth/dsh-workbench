import { randomUUID } from 'node:crypto';
import type { DshRequest, DshResponse } from '@dsh-workbench/shared/host-internal';
import {
  capabilityPayloadOf,
  emptyWorld,
  installedPluginsOf,
  READ_ROUTES,
  type FaultMode,
  type Faults,
  type World,
} from '@dsh-workbench/testkit';
import { createFactLog, type FactLog } from '@dsh-workbench/shared/host-internal';
import { factOfRoute } from '@dsh-workbench/shared/contract/facts';
import type { ActivityEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { applyFault, reply, sendJson } from './reply';
import { scaledMs } from './time';
import { REAL_SCENE, SCENES, sceneById, type Scene } from './scenes';
import { MARKET_DISCOVER_TAKEOVER } from './takeover';
import { MARKET_ACTION_TAKEOVER, MARKET_JOURNAL_TAKEOVER, MARKET_SNAPSHOT_TAKEOVER, pathOf, TAKEOVER_ROUTES, validateTakeover, type TakeoverRoute } from './takeover';
import {
  applyFlowWorld,
  applyPhaseMachine,
  applyRunPhase,
  beginLive,
  createLiveState,
  finishLive,
  liveIntentOf,
  liveSnapshotOf,
  recordJournaledFailure,
  resetLive,
  startRun,
  type FlowPhase,
  type LiveAction,
  type LiveFlow,
  type LiveRun,
  type LiveState,
} from './live';

const TERMINAL_ACTIVITY_STATUSES = new Set(['succeeded', 'failed', 'cancelled', 'overridden', 'unconfirmed']);

export function marketActionStateOf(entry: ActivityEntry | undefined): 'in-flight' | 'settled' | 'unknown' {
  if (entry === undefined) return 'unknown';
  return TERMINAL_ACTIVITY_STATUSES.has(entry.status) ? 'settled' : 'in-flight';
}

const CONTROL_ENDPOINT = '/workbench/api/__fixture/scene';
const SCENES_ENDPOINT = '/workbench/api/__fixture/scenes';
const TAKEOVER_ENDPOINT = '/workbench/api/__fixture/takeover';
const EVENTS_PATH = '/workbench/events';

const FACT_ROUTES = READ_ROUTES.filter((route) => route !== 'changes');
const BUMP_ROUTES = [...FACT_ROUTES, MARKET_SNAPSHOT_TAKEOVER.route, MARKET_JOURNAL_TAKEOVER.route].map(factOfRoute);

const FAULT_KINDS: readonly string[] = ['http', 'text', 'adapter-error', 'hang', 'latency', 'envelope'];

function faultsOf(parsed: unknown): Faults | undefined {
  if (parsed === null || typeof parsed !== 'object') return undefined;
  const raw = (parsed as { faults?: unknown }).faults;
  if (raw === null || typeof raw !== 'object') return undefined;
  const faults: Record<string, FaultMode> = {};
  for (const [route, mode] of Object.entries(raw as Record<string, unknown>)) {
    if (mode === null || typeof mode !== 'object') continue;
    const kind = (mode as { kind?: unknown }).kind;
    if (typeof kind !== 'string' || !FAULT_KINDS.includes(kind)) continue;
    faults[route] = mode as FaultMode;
  }
  return Object.keys(faults).length === 0 ? undefined : faults;
}
interface HeldReply {
  readonly route: string;
  readonly req: DshRequest;
  readonly res: DshResponse;
}

interface HeldWrite {
  readonly route: string;
  readonly req: DshRequest;
  readonly res: DshResponse;
}

interface FlowSlot {
  readonly run: LiveRun;
  readonly respond: (payload: Record<string, unknown>) => void;
  readonly timers: Set<ReturnType<typeof setTimeout>>;
}

export interface FixtureHost {
  readonly routes: readonly TakeoverRoute[];
  readonly paths: readonly string[];
  readonly endpoints: readonly string[];
  world(): World;
  scene(): Scene;
  setScene(id: string): Scene | undefined;
  handle(route: string, req: DshRequest, res: DshResponse): Promise<void>;
  handleWrite(route: string, req: DshRequest, res: DshResponse): Promise<void>;
  control(req: DshRequest, res: DshResponse): Promise<void>;
  scenes(req: DshRequest, res: DshResponse): void;
  events(req: DshRequest, res: DshResponse): void;
  close(): void;
}

function queryOf(req: DshRequest): URLSearchParams {
  const raw = req.url ?? '/';
  const cut = raw.indexOf('?');
  return new URLSearchParams(cut === -1 ? '' : raw.slice(cut + 1));
}

async function bodyOf(req: DshRequest): Promise<string> {
  if (typeof req[Symbol.asyncIterator] !== 'function') return '';
  const chunks: Uint8Array[] = [];
  try {
    for await (const chunk of req as AsyncIterable<Uint8Array>) chunks.push(chunk);
  } catch (error) {
    console.warn('[fixture] 请求体读到一半断了', error);
    return '';
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function jsonBodyOf(req: DshRequest | undefined): Promise<Record<string, unknown> | undefined> {
  if (req === undefined) return undefined;
  const text = await bodyOf(req);
  if (text === '') return undefined;
  try {
    const parsed = JSON.parse(text) as unknown;
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : undefined;
  } catch (error) {
    console.warn('[fixture] 写请求体不是 JSON', error);
    return undefined;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function modulesOf(world: World) {
  return world.machine.modules.filter((module) => module.packageModule !== false);
}

function versionsOf(world: World) {
  return modulesOf(world).map((module) => ({
    unit: module.unit,
    pkg: module.pkg ?? '',
    installed: module.installed,
    ...(module.local === true ? { local: true } : {}),
  }));
}

function workbenchOf(world: World) {
  const workbench = world.machine.workbench;
  if (workbench.broken === true) return null;
  return {
    pkg: workbench.pkg,
    installed: workbench.installed,
    ...(workbench.local === true ? { local: true } : {}),
  };
}

function installedOf(world: World): readonly Record<string, unknown>[] {
  return modulesOf(world).map((module) => ({
      pkg: module.pkg ?? '',
      unit: module.unit,
      version: module.latest ?? module.installed,
      sourceId: module.sourceId ?? 'registry',
      sourceLabel: 'registry',
      source: { type: 'npm' },
    }));
}

function snapshotOf(
  world: World,
  configured: Record<string, unknown> | undefined,
  live: LiveState,
): Record<string, unknown> {
  const base = {
    revision: 1,
    epoch: 'e0',
    serverNow: Date.now(),
    facts: {
      installed: installedOf(world),
      versions: versionsOf(world),
      plugins: installedPluginsOf(world).plugins,
      workbenchVersion: workbenchOf(world),
      selfUpdate: world.machine.selfUpdate ?? null,
      capabilities: Object.fromEntries(capabilityPayloadOf(world).units.map((unit) => [unit.unit, unit])),
    },
    activity: [],
    reads: [],
    restartRequired: [],
  };
  const liveSnapshot = liveSnapshotOf(live);
  const activity = [...(Array.isArray(configured?.activity) ? configured.activity : []), ...liveSnapshot.activity];
  const reads = [...(Array.isArray(configured?.reads) ? configured.reads : []), ...liveSnapshot.reads];
  const restartRequired = [
    ...(Array.isArray(configured?.restartRequired) ? configured.restartRequired : []),
    ...liveSnapshot.restartRequired,
  ];
  return {
    ...base,
    ...configured,
    serverNow:
      liveSnapshot.serverNow === 0
        ? (typeof configured?.serverNow === 'number' ? configured.serverNow : Date.now())
        : liveSnapshot.serverNow,
    activity,
    reads,
    restartRequired,
  };
}

function journalOfSnapshot(snapshot: Record<string, unknown>): Record<string, unknown> {
  return {
    revision: snapshot.revision,
    epoch: snapshot.epoch,
    serverNow: snapshot.serverNow,
    activity: snapshot.activity,
    reads: snapshot.reads,
    restartRequired: snapshot.restartRequired,
    ...(typeof snapshot.journalError === 'string' ? { journalError: snapshot.journalError } : {}),
  };
}

function resolveFlow(flow: LiveFlow, body: Record<string, unknown> | undefined): LiveFlow {
  if (!flow.target.includes('{')) return flow;
  const spec = typeof body?.spec === 'string' ? body.spec : undefined;
  const specPkg = spec === undefined ? undefined : spec.slice(0, spec.lastIndexOf('@'));
  const unit =
    typeof body?.unit === 'string' && body.unit !== ''
      ? body.unit
      : specPkg === undefined
        ? ''
        : (specPkg.split('/').pop() ?? '');
  const name = typeof body?.name === 'string' ? body.name : '';
  const resolve = (value: string): string => value.replaceAll('{unit}', unit).replaceAll('{name}', name);
  return {
    ...flow,
    target: resolve(flow.target),
    phases: flow.phases.map((phase) =>
      phase.restart === undefined || phase.restart === null
        ? phase
        : { ...phase, restart: { ...phase.restart, target: resolve(phase.restart.target) } },
    ),
  };
}

function flowKeyOf(action: string, body: Record<string, unknown> | undefined): readonly string[] {
  const name = typeof body?.name === 'string' ? body.name : undefined;
  const unit = typeof body?.unit === 'string' ? body.unit : undefined;
  const id = typeof body?.id === 'string' ? body.id : undefined;
  const spec = typeof body?.spec === 'string' ? body.spec : undefined;
  const extra = name ?? unit ?? id ?? spec;
  return extra === undefined ? [action] : [`${action}:${extra}`, action];
}

function responseOf(route: string, phase: FlowPhase): Record<string, unknown> {
  const response = phase.respond as NonNullable<FlowPhase['respond']>;
  return {
    ok: true,
    route,
    change: {
      application: response.application,
      ...(response.errorCode === undefined ? {} : { errorCode: response.errorCode }),
      ...(response.errorDetail === undefined ? {} : { errorDetail: response.errorDetail }),
    },
    ...(response.unit === undefined
      ? {}
      : {
          module: {
            kind: 'module',
            ...(response.pkg === undefined ? {} : { pkg: response.pkg }),
            unit: response.unit,
            ...(response.version === undefined ? {} : { version: response.version }),
          },
          supply: { state: 'no-needs' },
        }),
  };
}

export interface FixtureHostOptions {
  readonly onScene?: (id: string) => void;
}

export function createFixtureHost(
  initial: World = emptyWorld(),
  options: FixtureHostOptions = {},
): FixtureHost {
  const problems = validateTakeover(TAKEOVER_ROUTES);
  if (problems.length > 0) {
    throw new Error(`夹具接管清单不合法：${problems.join('；')}`);
  }
  const log: FactLog = createFactLog();
  const held = new Set<HeldReply>();
  const heldWrites = new Set<HeldWrite>();
  const streams = new Set<DshResponse>();
  const slots = new Map<string, FlowSlot>();
  const cancelledEarly = new Set<string>();
  const cancelPhaseOf = (slot: FlowSlot): FlowPhase | undefined =>
    slot.run.flow.phases.find((phase) => phase.onCancel === true);
  const scheduleCancel = (slot: FlowSlot, phase: FlowPhase): void => {
    for (const timer of slot.timers) clearTimeout(timer);
    slot.timers.clear();
    const timer = setTimeout(() => {
      slot.timers.delete(timer);
      applyPhase(slot, phase);
    }, scaledMs(phase.at));
    slot.timers.add(timer);
  };
  let current: Scene = REAL_SCENE;
  let world = initial;
  let faultUses = new Map<string, number>();
  const live = createLiveState();

  const clearFlows = (): void => {
    for (const slot of slots.values()) {
      for (const timer of slot.timers) clearTimeout(timer);
      slot.timers.clear();
    }
    slots.clear();
  };

  const releaseHeld = async (): Promise<void> => {
    for (const item of [...held]) {
      held.delete(item);
      try {
        await reply(world, item.route, item.req, item.res);
      } catch (error) {
        console.warn('[fixture] 释放挂起的读回复失败', error);
      }
    }
    for (const item of [...heldWrites]) {
      heldWrites.delete(item);
      try {
        await writeTo(item.route, item.req, item.res);
      } catch (error) {
        console.warn('[fixture] 释放挂起的写回复失败', error);
      }
    }
  };

  const applyPhase = (slot: FlowSlot, phase: FlowPhase): void => {
    applyRunPhase(slot.run, phase, Date.now());
    if (phase.world !== undefined) world = applyFlowWorld(world, phase.world);
    world = applyPhaseMachine(world, phase);
    if (phase.respond !== undefined) slot.respond(responseOf('provision', phase));
    log.bump(BUMP_ROUTES);
  };

  const startFlow = (flow: LiveFlow, action: string, requestId: string, startedAt: number): Promise<Record<string, unknown>> => {
    const run = startRun({ requestId, action, flow, startedAt });
    live.runs.push(run);
    let settle: (payload: Record<string, unknown>) => void = () => undefined;
    const response = new Promise<Record<string, unknown>>((resolve) => {
      settle = resolve;
    });
    const slot: FlowSlot = { run, respond: settle, timers: new Set() };
    slots.set(requestId, slot);
    for (const phase of flow.phases) {
      if (phase.onCancel === true) continue;
      const timer = setTimeout(() => {
        slot.timers.delete(timer);
        applyPhase(slot, phase);
      }, scaledMs(phase.at));
      slot.timers.add(timer);
    }
    const cancelPhase = cancelPhaseOf(slot);
    if (cancelledEarly.delete(requestId) && cancelPhase !== undefined) scheduleCancel(slot, cancelPhase);
    log.bump(BUMP_ROUTES);
    return response;
  };

  const cancelFlow = (body: Record<string, unknown> | undefined): void => {
    const requestId = typeof body?.requestId === 'string' ? body.requestId : undefined;
    const slot =
      (requestId === undefined ? undefined : slots.get(requestId)) ??
      [...slots.values()].find((one) => one.run.status === 'working');
    if (slot === undefined) {
      if (requestId !== undefined) cancelledEarly.add(requestId);
      return;
    }
    const cancelPhase = cancelPhaseOf(slot);
    if (cancelPhase !== undefined) scheduleCancel(slot, cancelPhase);
  };

  const writeTo = async (route: string, req: DshRequest, res: DshResponse): Promise<void> => {
    const mode = world.writes?.[route] ?? { kind: 'ok' as const };
    if (mode.kind === 'hang') {
      heldWrites.add({ route, req, res });
      return;
    }
    if (mode.kind === 'fail') {
      if (mode.journaled === true) {
        const body = await jsonBodyOf(req);
        const intent = liveIntentOf(world, body);
        if (intent !== undefined) {
          const startedAt = Date.now();
          recordJournaledFailure(live, {
            intent,
            requestId: mode.requestId ?? (typeof body?.requestId === 'string' && body.requestId !== '' ? body.requestId : randomUUID()),
            startedAt,
            failure: mode.message,
            ...(typeof body?.verb === 'string' ? { verb: body.verb as never } : {}),
            ...(typeof body?.origin === 'string' ? { origin: body.origin } : {}),
          });
          log.bump(BUMP_ROUTES);
        }
      }
      sendJson(res, mode.status ?? 500, {
        ok: false,
        error: {
          code: mode.code,
          message: mode.message,
          ...(mode.detail === undefined ? {} : { detail: mode.detail }),
          ...(mode.pendingBuilds === undefined ? {} : { pendingBuilds: mode.pendingBuilds }),
        },
        ...(mode.journaled === true ? { journaled: true } : {}),
        ...(mode.requestId === undefined ? {} : { requestId: mode.requestId }),
      });
      return;
    }
    if (mode.kind === 'respond') {
      const body = await jsonBodyOf(req);
      if (mode.body === 'echo-request') {
        sendJson(res, mode.status ?? 200, { ok: true, route, ...body });
        return;
      }
      sendJson(res, mode.status ?? 200, typeof mode.body === 'object' && mode.body !== null ? mode.body : { ok: true, route });
      return;
    }
    if (mode.kind === 'live') {
      const body = await jsonBodyOf(req);
      const action = typeof body?.action === 'string' ? body.action : '';
      if (action === 'cancel-install') {
        cancelFlow(body);
        sendJson(res, 200, { ok: true, route });
        return;
      }
      const flow =
        current.flows === undefined
          ? undefined
          : flowKeyOf(action, body)
              .map((key) => current.flows?.[key])
              .find((one) => one !== undefined);
      if (flow !== undefined) {
        const requestId =
          typeof body?.requestId === 'string' && body.requestId !== '' ? body.requestId : randomUUID();
        const startedAt = Date.now();
        const payload = await startFlow(resolveFlow(flow, body), action, requestId, startedAt);
        sendJson(res, 200, payload);
        return;
      }
      const intent = liveIntentOf(world, body);
      if (intent === undefined) {
        log.bump(BUMP_ROUTES);
        sendJson(res, 200, { ok: true, route });
        return;
      }
      const requestId =
        typeof body?.requestId === 'string' && body.requestId !== '' ? body.requestId : randomUUID();
      const liveAction: LiveAction = { ...intent, requestId, startedAt: Date.now(), ms: mode.ms };
      live.pending.set(requestId, liveAction);
      world = beginLive(world, liveAction);
      log.bump(BUMP_ROUTES);
      await sleep(scaledMs(mode.ms));
      const finished = finishLive(world, liveAction);
      world = finished.world;
      live.pending.delete(requestId);
      live.recent.push(finished.done);
      if (live.recent.length > 10) live.recent.splice(0, live.recent.length - 10);
      log.bump(BUMP_ROUTES);
      const unit = finished.done.unit;
      const pkg = unit === undefined ? undefined : world.machine.modules.find((module) => module.unit === unit)?.pkg;
      sendJson(res, 200, {
        ok: true,
        route,
        change: { application: finished.done.application },
        ...(unit === undefined || pkg === undefined
          ? {}
          : { module: { kind: 'module', pkg, unit, version: finished.done.version } }),
      });
      return;
    }
    log.bump((mode.facts ?? FACT_ROUTES).map(factOfRoute));
    sendJson(res, 200, { ok: true, route });
  };

  const withoutFault = (target: World, route: string): World => ({
    ...target,
    faults: Object.fromEntries(Object.entries(target.faults).filter(([key]) => key !== route)),
  });

  const faultWorld = (route: string): World => {
    const fault = world.faults[route];
    if (fault === undefined || fault.times === undefined) return world;
    const used = faultUses.get(route) ?? 0;
    if (used >= fault.times) return withoutFault(world, route);
    faultUses.set(route, used + 1);
    return world;
  };

  const answered = async (route: string, req: DshRequest, res: DshResponse): Promise<boolean> => {
    const outcome = await applyFault(faultWorld(route), route, res);
    if (outcome === 'held') {
      held.add({ route, req, res });
      return true;
    }
    return outcome === 'responded';
  };

  const switchTo = async (
    scene: Scene,
    switchOptions: { readonly quiet?: boolean; readonly faults?: Faults } = {},
  ): Promise<void> => {
    current = scene;
    world =
      switchOptions.faults === undefined
        ? scene.world
        : { ...scene.world, faults: { ...scene.world.faults, ...switchOptions.faults } };
    faultUses = new Map();
    clearFlows();
    resetLive(live);
    if (switchOptions.quiet !== true) log.bump(BUMP_ROUTES);
    options.onScene?.(scene.id);
    await releaseHeld();
  };

  return {
    routes: TAKEOVER_ROUTES,
    paths: TAKEOVER_ROUTES.map((item) => pathOf(item.route)),
    endpoints: [CONTROL_ENDPOINT, SCENES_ENDPOINT, TAKEOVER_ENDPOINT, EVENTS_PATH],
    world: () => world,
    scene: () => current,
    setScene(id) {
      const scene = sceneById(id);
      if (scene === undefined) return undefined;
      void switchTo(scene).catch((error: unknown) => {
        console.warn('[fixture] 切场景失败', error);
      });
      return scene;
    },
    async handle(route, req, res) {
      if (route === 'changes') {
        const since = Number(queryOf(req).get('since') ?? 0) || 0;
        sendJson(res, 200, { ok: true, ...log.since(since) });
        return;
      }
      if (route === 'panels/market-installed') {
        if (await answered(route, req, res)) return;
        sendJson(res, 200, { ok: true, modules: installedOf(world) });
        return;
      }
      if (route === MARKET_SNAPSHOT_TAKEOVER.route || route === MARKET_JOURNAL_TAKEOVER.route) {
        if (await answered(route, req, res)) return;
        const snapshot = snapshotOf(world, current.snapshot, live);
        sendJson(res, 200, {
          ok: true,
          ...(route === MARKET_JOURNAL_TAKEOVER.route ? journalOfSnapshot(snapshot) : snapshot),
        });
        return;
      }
      if (route === MARKET_ACTION_TAKEOVER.route) {
        if (await answered(route, req, res)) return;
        const requestId = queryOf(req).get('requestId') ?? '';
        const snapshot = snapshotOf(world, current.snapshot, live);
        const activity = journalOfSnapshot(snapshot).activity as readonly ActivityEntry[] | undefined;
        const entry = (activity ?? []).find((one) => one.requestId === requestId);
        const state = marketActionStateOf(entry);
        sendJson(res, 200, { ok: true, state, ...(entry === undefined ? {} : { entry }) });
        return;
      }
      if (route === MARKET_DISCOVER_TAKEOVER.route) {
        if (await answered(route, req, res)) return;
        if (current.discover !== undefined) {
          sendJson(res, 200, { ok: true, ...current.discover });
          return;
        }
      }
      const result = await reply(faultWorld(route), route, req, res);
      if (result.held) held.add({ route, req, res });
    },
    async handleWrite(route, req, res) {
      await writeTo(route, req, res);
    },
    async control(req, res) {
      if (req.method !== undefined && req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: { code: 'method-not-allowed', message: '只支持 POST' } });
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(await bodyOf(req));
      } catch (error) {
        console.warn('[fixture] 控制面请求体不是 JSON', error);
        sendJson(res, 400, { ok: false, error: { code: 'invalid-json', message: '请求体不是 JSON' } });
        return;
      }
      const id = parsed !== null && typeof parsed === 'object' ? (parsed as { scene?: unknown }).scene : undefined;
      const quiet = parsed !== null && typeof parsed === 'object' && (parsed as { quiet?: unknown }).quiet === true;
      const faults = faultsOf(parsed);
      if (typeof id !== 'string') {
        sendJson(res, 400, { ok: false, error: { code: 'invalid-scene', message: '缺 scene' } });
        return;
      }
      const scene = sceneById(id);
      if (scene === undefined) {
        sendJson(res, 404, { ok: false, error: { code: 'unknown-scene', message: `没有这个场景：${id}` } });
        return;
      }
      await switchTo(scene, { quiet, ...(faults === undefined ? {} : { faults }) });
      sendJson(res, 200, {
        ok: true,
        scene: scene.id,
        quiet,
        faults: faults === undefined ? [] : Object.keys(faults),
        epoch: log.epoch(),
        rev: log.revision(),
        facts: log.since(0).facts,
      });
    },
    scenes(_req, res) {
      sendJson(res, 200, {
        ok: true,
        current: current.id,
        scenes: SCENES.map((scene) => ({
          id: scene.id,
          label: scene.label,
          note: scene.note ?? '',
          group: scene.group ?? '',
          detail: scene.detail ?? null,
        })),
        routes: TAKEOVER_ROUTES,
        paths: TAKEOVER_ROUTES.map((item) => pathOf(item.route)),
      });
    },
    events(req, res) {
      if (req.method !== undefined && req.method !== 'GET') {
        res.statusCode = 405;
        res.end();
        return;
      }
      const opening = log.since(Number(queryOf(req).get('since') ?? 0) || 0);
      if (typeof res.write !== 'function') {
        sendJson(res, 200, { ok: true, ...opening });
        return;
      }
      const headers = [
        ['content-type', 'text/event-stream; charset=utf-8'],
        ['cache-control', 'no-store, no-transform'],
        ['connection', 'keep-alive'],
      ] as const;
      if (typeof res.writeHead === 'function') res.writeHead(200, Object.fromEntries(headers));
      else {
        res.statusCode = 200;
        for (const [name, value] of headers) res.setHeader(name, value);
      }
      const frame = (payload: unknown): string => `data: ${JSON.stringify(payload)}\n\n`;
      res.write(': connected\n\n');
      res.write(frame({ type: 'sync', ...opening }));
      streams.add(res);
      const off = log.subscribe((change) => {
        if (res.writableEnded === true || res.destroyed === true) return;
        res.write?.(frame({ type: 'bump', ...change }));
      });
      res.on?.('close', () => {
        off();
        streams.delete(res);
      });
    },
    close() {
      clearFlows();
      for (const res of [...streams]) {
        streams.delete(res);
        res.end?.();
      }
      for (const item of [...held]) {
        held.delete(item);
        item.res.end?.();
      }
    },
  };
}

export { CONTROL_ENDPOINT, EVENTS_PATH, SCENES_ENDPOINT, TAKEOVER_ENDPOINT };
