import { afterEach, beforeEach, vi } from 'vitest';
import { fakeAdapterSet } from '@dsh-workbench/shared/testing';

type Set = ReturnType<typeof fakeAdapterSet>;

let fallback = fakeAdapterSet();

beforeEach(() => {
  fallback = fakeAdapterSet();
  vi.stubGlobal('fetch', async () => ({ ok: true, status: 200 }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function withFallback(got: Set): Set {
  const merged = { ...fallback, ...got } as Record<string, unknown>;
  for (const key of ['supply', 'modules', 'profile', 'probe', 'runtime', 'plugins', 'actions', 'data']) {
    if (merged[key] === undefined) merged[key] = (fallback as unknown as Record<string, unknown>)[key];
  }
  return merged as unknown as Set;
}

function providedOf(ctx?: { get?: (key: string, optional?: boolean) => unknown }): Set {
  const got = (() => {
    try {
      return ctx?.get?.('workbenchAdapters', false) as Set | undefined;
    } catch {
      return undefined;
    }
  })();
  if (got === undefined) return fallback;
  return withFallback(got);
}

vi.mock('@dsh-workbench/shared/host-internal/adapters', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dsh-workbench/shared/host-internal/adapters')>();
  return {
    ...actual,
    adaptersOf: (ctx?: never) => providedOf(ctx),
  };
});

vi.mock('@dsh-workbench/shared/host-internal/profile', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dsh-workbench/shared/host-internal/profile')>();
  return {
    ...actual,
    profilePortOf: (ctx?: never) => (providedOf(ctx) as unknown as { profile: unknown }).profile,
  };
});

vi.mock('@dsh-workbench/shared/host-internal/runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dsh-workbench/shared/host-internal/runtime')>();
  return {
    ...actual,
    cliCommandOf: (ctx?: { get?: (key: string, optional?: boolean) => unknown }) => {
      const runtime = (providedOf(ctx) as unknown as { runtime: { commandSurface?: (c?: unknown) => { name?: string } | undefined } }).runtime;
      return runtime.commandSurface?.(ctx)?.name ?? 'runtime';
    },
  };
});
