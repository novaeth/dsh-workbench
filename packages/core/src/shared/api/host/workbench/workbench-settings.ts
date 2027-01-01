import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import type { PostResource, RouteTable } from '@dsh-workbench/shared/host-internal/runtime';
import { text } from '@dsh-workbench/shared/host-internal/guards';
import { writeJsonFile } from '@dsh-workbench/shared/host-internal/runtime';
import type {
  PrereleaseChannel,
  WorkbenchModelChoice,
  WorkbenchSettings,
  WorkbenchSettingsApplied,
} from '@dsh-workbench/shared/contract/protocol/workbench-settings';
import { PRERELEASE_CHANNELS } from '@dsh-workbench/shared/contract/protocol/workbench-settings';
import { WORKBENCH_SETTINGS_RESOURCE, WORKBENCH_SETTINGS_ROUTE } from '@dsh-workbench/shared/contract/protocol/workbench-settings';
import { DIY_PRESET_SOURCE_DEFAULT } from '@dsh-workbench/shared/contract/protocol/diy';
import { providePort } from '@/kernel/host/host-ports';

export { WORKBENCH_SETTINGS_ROUTE } from '@dsh-workbench/shared/contract/protocol/workbench-settings';

export const WORKBENCH_SETTINGS_SERVICE = 'workbenchSettingsStore';

export const DEFAULT_WORKBENCH_SETTINGS: WorkbenchSettings = {
  mcpOnDemand: false,
  includePrerelease: false,
  prereleaseChannels: [],
  moduleModel: null,
  diyPresetSource: DIY_PRESET_SOURCE_DEFAULT,
};

export interface WorkbenchSettingsStore {
  read(): WorkbenchSettings;
  apply(payload: unknown): WorkbenchSettingsApplied;
  watch(listener: (settings: WorkbenchSettings) => void): () => void;
}

declare module '@/kernel/host/host-ports' {
  interface HostPorts {
    [WORKBENCH_SETTINGS_SERVICE]: WorkbenchSettingsStore;
  }
}

function booleanOf(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function isChannel(value: unknown): value is PrereleaseChannel {
  return typeof value === 'string' && (PRERELEASE_CHANNELS as readonly string[]).includes(value);
}

function channelsOf(value: unknown): readonly PrereleaseChannel[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const picked = new Set<PrereleaseChannel>();
  for (const one of value) {
    if (!isChannel(one)) return undefined;
    picked.add(one);
  }
  return PRERELEASE_CHANNELS.filter((channel) => picked.has(channel));
}

function modelChoiceOf(value: unknown): WorkbenchModelChoice | null | undefined {
  if (value === null) return null;
  const record = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
  if (record === undefined) return undefined;
  const provider = (text(record['provider']) || undefined);
  const model = (text(record['model']) || undefined);
  return provider === undefined || model === undefined ? undefined : { provider, model };
}

function sameChoice(left: WorkbenchModelChoice | null, right: WorkbenchModelChoice | null): boolean {
  if (left === null || right === null) return left === right;
  return left.provider === right.provider && left.model === right.model;
}

type SettingValues = Omit<WorkbenchSettings, 'includePrerelease'>;

interface SettingField {
  readonly read: (record: Record<string, unknown>) => unknown;
  readonly resolve: (request: Record<string, unknown>, current: unknown) => unknown;
  readonly same: (left: unknown, right: unknown) => boolean;
  readonly toStored: (value: unknown) => Record<string, unknown>;
}

function typedField<V>(spec: {
  readonly read: (record: Record<string, unknown>) => V;
  readonly resolve: (request: Record<string, unknown>, current: V) => V;
  readonly same: (left: V, right: V) => boolean;
  readonly toStored: (value: V) => Record<string, unknown>;
}): SettingField {
  return {
    read: spec.read,
    resolve: (request, current) => spec.resolve(request, current as V),
    same: (left, right) => spec.same(left as V, right as V),
    toStored: (value) => spec.toStored(value as V),
  };
}

function resolvedRequestOf<V>(
  request: Record<string, unknown>,
  key: string,
  current: V,
  parse: (raw: unknown) => V | undefined,
  error: string,
): V {
  const raw = request[key];
  if (raw === undefined) return current;
  const value = parse(raw);
  if (value === undefined) throw new Error(error);
  return value;
}

export const WORKBENCH_SETTING_FIELDS: Readonly<Record<keyof SettingValues, SettingField>> = {
  moduleModel: typedField<WorkbenchModelChoice | null>({
    read: (record) => modelChoiceOf(record['moduleModel']) ?? DEFAULT_WORKBENCH_SETTINGS.moduleModel,
    resolve: (request, current) =>
      resolvedRequestOf(
        request,
        'moduleModel',
        current,
        modelChoiceOf,
        'moduleModel 要是 { provider, model }，或者 null',
      ),
    same: sameChoice,
    toStored: (value) =>
      value === null ? {} : { moduleModel: { provider: value.provider, model: value.model } },
  }),
  mcpOnDemand: typedField<boolean>({
    read: (record) => booleanOf(record['mcpOnDemand']) ?? DEFAULT_WORKBENCH_SETTINGS.mcpOnDemand,
    resolve: (request, current) =>
      resolvedRequestOf(request, 'mcpOnDemand', current, booleanOf, 'mcpOnDemand 要是 true / false'),
    same: (left, right) => left === right,
    toStored: (value) => ({ mcpOnDemand: value }),
  }),
  prereleaseChannels: typedField<readonly PrereleaseChannel[]>({
    read: (record) => {
      const channels = channelsOf(record['prereleaseChannels']);
      if (channels !== undefined) return channels;
      return booleanOf(record['includePrerelease']) === true ? ['rc'] : [];
    },
    resolve: (request, current) => {
      const legacy = request['includePrerelease'];
      if (legacy !== undefined && booleanOf(legacy) === undefined) {
        throw new Error('includePrerelease 要是 true / false');
      }
      const rawChannels = request['prereleaseChannels'];
      if (rawChannels !== undefined) {
        const channels = channelsOf(rawChannels);
        if (channels === undefined) {
          throw new Error(`预发布通道只能是 ${PRERELEASE_CHANNELS.join(' / ')}`);
        }
        return channels;
      }
      if (legacy !== undefined) return booleanOf(legacy) === true ? ['rc'] : [];
      return current;
    },
    same: (left, right) =>
      left.length === right.length && left.every((channel, index) => channel === right[index]),
    toStored: (value) => ({ includePrerelease: value.length > 0, prereleaseChannels: value }),
  }),
  diyPresetSource: typedField<string>({
    read: (record) =>
      (text(record['diyPresetSource']) || undefined) ?? DEFAULT_WORKBENCH_SETTINGS.diyPresetSource,
    resolve: (request, current) => {
      if (request['diyPresetSource'] === undefined) return current;
      const value = text(request['diyPresetSource']) || undefined;
      if (value === undefined) throw new Error('无法保存设置：DIY 模式必须从一个模式继承。');
      return value;
    },
    same: (left, right) => left === right,
    toStored: (value) => ({ diyPresetSource: value }),
  }),
};

const FIELD_KEYS = Object.keys(WORKBENCH_SETTING_FIELDS) as readonly (keyof SettingValues)[];

function primaryOf(record: Record<string, unknown>): SettingValues {
  const values: Record<string, unknown> = {};
  for (const key of FIELD_KEYS) values[key] = WORKBENCH_SETTING_FIELDS[key].read(record);
  return values as unknown as SettingValues;
}

function fullOf(values: SettingValues): WorkbenchSettings {
  return {
    mcpOnDemand: values.mcpOnDemand,
    includePrerelease: values.prereleaseChannels.length > 0,
    prereleaseChannels: values.prereleaseChannels,
    moduleModel: values.moduleModel,
    diyPresetSource: values.diyPresetSource,
  };
}

function settingsOf(raw: unknown): WorkbenchSettings {
  const record = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return fullOf(primaryOf(record));
}

function storedOf(settings: WorkbenchSettings): Record<string, unknown> {
  let stored: Record<string, unknown> = {};
  for (const key of FIELD_KEYS) {
    stored = { ...stored, ...WORKBENCH_SETTING_FIELDS[key].toStored(settings[key]) };
  }
  return stored;
}

export function createWorkbenchSettingsStore(options: { readonly root: string }): WorkbenchSettingsStore {
  const file = join(options.root, 'settings.json');
  const listeners = new Set<(settings: WorkbenchSettings) => void>();
  let cached: WorkbenchSettings | undefined;

  const read = (): WorkbenchSettings => {
    if (cached !== undefined) return cached;
    try {
      cached = settingsOf(JSON.parse(readFileSync(file, 'utf8')) as unknown);
    } catch {
      cached = DEFAULT_WORKBENCH_SETTINGS;
    }
    return cached;
  };

  return {
    read,
    apply(payload) {
      const request = (typeof payload === 'object' && payload !== null ? payload : {}) as Record<string, unknown>;
      const current = read();
      const nextValues: Record<string, unknown> = {};
      for (const key of FIELD_KEYS) {
        nextValues[key] = WORKBENCH_SETTING_FIELDS[key].resolve(request, current[key]);
      }
      const next = fullOf(nextValues as unknown as SettingValues);
      const changed = FIELD_KEYS.some((key) => !WORKBENCH_SETTING_FIELDS[key].same(next[key], current[key]));
      if (changed) writeJsonFile(file, storedOf(next));
      cached = next;
      if (changed) for (const listener of [...listeners]) listener(next);
      return { ok: true, settings: next };
    },
    watch(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function mountWorkbenchSettings(options: {
  readonly ctx: DshHostContext;
  readonly routes: RouteTable;
  readonly root: string;
}): WorkbenchSettingsStore {
  const store = createWorkbenchSettingsStore({ root: options.root });
  providePort(options.ctx, WORKBENCH_SETTINGS_SERVICE, store);
  options.routes[WORKBENCH_SETTINGS_ROUTE] = () => ({ ok: true, settings: store.read() });
  return store;
}

export function workbenchSettingsAction(store: WorkbenchSettingsStore): PostResource {
  return {
    resource: WORKBENCH_SETTINGS_RESOURCE,
    handle: (payload: unknown) => store.apply(payload),
  };
}
