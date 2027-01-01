import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type {
  DshAgentPresetDefinition,
  DshAgentPresetDocument,
  DshAgentPresetRegistry,
  DshAgentPresetUnregister,
  DshHostContext,
} from '@dsh-workbench/shared/host-internal/base';
import {
  diyPresetFallbackDescriptionOf,
  diyPresetFrom,
  presetPluginsOf,
  presetRosterOf,
  presetSourceNameOf,
} from '@dsh-workbench/shared/host-internal/diy';
import { createLifetime, type LifetimeTicket } from '@dsh-workbench/shared/host';
import { systemTimers, now } from '@dsh-workbench/shared/host-internal/runtime';
import { warnDiyPresetProblem } from './diy-preset-sources';
import { DIY_PRESET_SOURCE_DEFAULT } from '@dsh-workbench/shared/contract/protocol/diy';

const RETRY_MS = 250;
const DEADLINE_MS = 15_000;

export interface DiyPresetSourcePort {
  readonly current: () => string;
  readonly watch: (listener: () => void) => () => void;
}

type Derived =
  | { readonly ok: true; readonly definition: DshAgentPresetDefinition; readonly source: string }
  | { readonly ok: false; readonly retry: boolean };

function skillsDirOf(): string | null {
  try {
    const manifest = createRequire(import.meta.url).resolve('@dsh-workbench/core/package.json');
    return join(dirname(manifest), 'skills');
  } catch (error) {
    return null;
  }
}

export function registerDiyPreset(ctx: DshHostContext, port: DiyPresetSourcePort): void {
  const skillsDir = skillsDirOf();
  if (skillsDir === null) {
    ctx.logger?.warn?.(
      '[dsh-workbench] 读不到自己的包根：DIY 的 skills 目录定不下来，本次不注册「工作台 DIY 模式」',
    );
    return;
  }
  const dir = skillsDir;

  let timer: unknown | undefined;
  const lifetime = createLifetime();
  let gaveUp = false;
  let active: { readonly source: string; readonly off: DshAgentPresetUnregister } | undefined;
  let chain: Promise<void> = Promise.resolve();
  const until = now() + DEADLINE_MS;

  function schedule(): void {
    if (lifetime.disposed || gaveUp || timer !== undefined) return;
    if (now() >= until) {
      gaveUp = true;
      ctx.logger?.warn?.(
        `[dsh-workbench] 等了 ${DEADLINE_MS}ms 仍没有可用的 dsh 模式声明 —— ` +
          '本次不注册「工作台 DIY 模式」',
      );
      return;
    }
    timer = systemTimers.setTimeout(() => {
      timer = undefined;
      request();
    }, RETRY_MS);
  }

  async function derive(registry: DshAgentPresetRegistry, source: string): Promise<Derived> {
    let document: DshAgentPresetDocument;
    try {
      document = await registry.readDocument(source);
    } catch (error) {
      ctx.logger?.warn?.(`[dsh-workbench] 读 dsh 的「${source}」声明失败：${String(error)}`);
      return { ok: false, retry: true };
    }
    try {
      return {
        ok: true,
        definition: diyPresetFrom(
          {
            id: document.agentPreset,
            name: document.name,
            description: document.description,
            plugins: presetPluginsOf(document),
          },
          dir,
          document.agentPreset,
          presetSourceNameOf(document.agentPreset, document.name),
        ),
        source,
      };
    } catch (error) {
      ctx.logger?.warn?.(`[dsh-workbench] 从「${source}」派生「工作台 DIY 模式」失败：${String(error)}`);
      return { ok: false, retry: false };
    }
  }

  async function alternateSourcesOf(
    registry: DshAgentPresetRegistry,
    skip: ReadonlySet<string>,
  ): Promise<string[]> {
    const roster = await presetRosterOf(registry, { useOffered: true, skip });
    for (const problem of roster.problems) warnDiyPresetProblem(ctx, problem, 'alternate');
    return roster.ok ? [...roster.usableIds] : [];
  }

  async function definitionFor(registry: DshAgentPresetRegistry, source: string): Promise<Derived> {
    const wanted = await derive(registry, source);
    if (wanted.ok) return wanted;
    const reason = wanted.retry ? '原来源不可用' : '原来源无法派生';
    const tried = new Set([source]);
    const candidates: string[] = [];
    if (source !== DIY_PRESET_SOURCE_DEFAULT) {
      tried.add(DIY_PRESET_SOURCE_DEFAULT);
      candidates.push(DIY_PRESET_SOURCE_DEFAULT);
    }
    candidates.push(...(await alternateSourcesOf(registry, tried)));
    for (const fallbackSource of candidates) {
      const fallback = await derive(registry, fallbackSource);
      if (!fallback.ok) continue;
      ctx.logger?.warn?.(
        wanted.retry
          ? `[dsh-workbench] dsh 里没有「${source}」这个模式；DIY 模式改为从「${fallbackSource}」派生`
          : `[dsh-workbench] 「${source}」无法派生 DIY 模式；改为从「${fallbackSource}」派生`,
      );
      const base = fallback.definition.description ?? '';
      return {
        ok: true,
        source: fallback.source,
        definition: {
          ...fallback.definition,
          description: diyPresetFallbackDescriptionOf(base, fallbackSource, reason),
        },
      };
    }
    return wanted;
  }

  async function reconcile(mine: LifetimeTicket, registry: DshAgentPresetRegistry): Promise<void> {
    if (!mine.current()) return;
    const source = port.current() || DIY_PRESET_SOURCE_DEFAULT;
    if (active?.source === source) return;
    const derived = await definitionFor(registry, source);
    if (!mine.current()) return;
    if (!derived.ok) {
      if (derived.retry) schedule();
      return;
    }
    if (active !== undefined) {
      const previous = active;
      active = undefined;
      await previous.off();
    }
    if (!mine.current()) return;
    const off = await registry.register(derived.definition);
    if (!mine.current()) {
      await off();
      return;
    }
    active = { source, off };
    ctx.logger?.info?.(
      `[dsh-workbench] 「工作台 DIY 模式」从「${derived.source}」派生（${derived.definition.plugins.length} 行）`,
    );
  }

  function request(): void {
    if (lifetime.disposed || gaveUp) return;
    const registry = ctx.get('agentPresets');
    if (typeof registry?.register !== 'function' || typeof registry?.readDocument !== 'function') {
      schedule();
      return;
    }
    const mine = lifetime.latest();
    chain = chain.then(() => reconcile(mine, registry)).catch((error: unknown) => {
      ctx.logger?.warn?.(`[dsh-workbench] 注册「工作台 DIY 模式」失败：${String(error)}`);
    });
  }

  ctx.effect(() => {
    request();
    const offWatch = port.watch(() => request());
    lifetime.onDispose(() => {
      offWatch();
      if (timer !== undefined) systemTimers.clearTimeout(timer);
      const current = active;
      active = undefined;
      if (current !== undefined) void current.off();
    });
    return () => {
      lifetime.dispose();
    };
  }, 'dsh-workbench: DIY 模式按用户选中的模式从 dsh 当前声明派生（无生成物）');
}
