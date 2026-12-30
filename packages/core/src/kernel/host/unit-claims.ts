import type { RouteTable } from '@dsh-workbench/shared/host-internal/runtime';
import type { ContextRenderer } from '@dsh-workbench/shared/host-internal/unit';
import type { MountedUnit } from './mount-units';

export type UnitClaimKind = 'route' | 'pref' | 'action' | 'context' | 'gate' | 'provision';

export interface UnitClaim {
  readonly kind: UnitClaimKind;
  readonly key: string;
  readonly reject?: string | undefined;
  conflict?(owner: string): string;
  apply(): void;
  undo(): void;
}

export interface ClaimPlaces {
  readonly routes: RouteTable;
  readonly renderers: Map<string, ContextRenderer>;
}

export interface ClaimTable {
  conflictOf(claims: readonly UnitClaim[]): string | undefined;
  apply(unit: string, claims: readonly UnitClaim[]): void;
  release(unit: string): void;
  ownerOf(resource: string): string | undefined;
}

const GATE_KEY = 'gate';

const PROVISION_KEY = 'provision';

function slotOf(kind: UnitClaimKind, key: string): string {
  return `${kind}\u0000${key}`;
}

function namedByResource(kind: UnitClaimKind): boolean {
  return kind === 'route' || kind === 'pref' || kind === 'action';
}

function idleClaim(input: {
  readonly kind: UnitClaimKind;
  readonly key: string;
  readonly conflict: (owner: string) => string;
}): UnitClaim {
  return {
    kind: input.kind,
    key: input.key,
    conflict: input.conflict,
    apply: () => undefined,
    undo: () => undefined,
  };
}

export function claimsOf(item: MountedUnit, places: ClaimPlaces): readonly UnitClaim[] {
  const unit = item.host.manifest.id;
  const result = item.result;
  const claims: UnitClaim[] = [];
  for (const [key, handler] of Object.entries(result.routes)) {
    const misplaced = key !== unit && !key.startsWith(`${unit}/`);
    claims.push({
      kind: 'route',
      key,
      ...(misplaced
        ? {
            reject:
              `路由名要住在自己那一格的命名空间里（${unit} 或 ${unit}/…）：${key} 不属于 ${unit} —— ` +
              `装 / 升 / 卸时点名不到它，那个模块的数据会停在旧值`,
          }
        : {}),
      conflict: (owner) => `路由名冲突：${key} 由模块 ${owner} 与 ${unit} 同时声明`,
      apply: () => {
        places.routes[key] = handler;
      },
      undo: () => {
        delete places.routes[key];
      },
    });
  }
  if (result.prefs !== undefined) {
    const resource = result.prefs.resource;
    claims.push(
      idleClaim({
        kind: 'pref',
        key: resource,
        conflict: (owner) => `偏好资源名冲突：${resource} 由模块 ${owner} 与 ${unit} 同时声明`,
      }),
    );
  }
  for (const entry of result.actions ?? []) {
    const resource = entry.resource;
    claims.push(
      idleClaim({
        kind: 'action',
        key: resource,
        conflict: (owner) => `动作资源名冲突：${resource} 由模块 ${owner} 与 ${unit} 同时声明`,
      }),
    );
  }
  if (result.gate !== undefined) {
    claims.push(
      idleClaim({
        kind: 'gate',
        key: GATE_KEY,
        conflict: (owner) => `启停闸门只能有一个提供者，现在是：${owner}、${unit}`,
      }),
    );
  }
  if (result.provision !== undefined) {
    claims.push(
      idleClaim({
        kind: 'provision',
        key: PROVISION_KEY,
        conflict: (owner) => `机器供给只能有一个提供者，现在是：${owner}、${unit}`,
      }),
    );
  }
  const context = result.context;
  if (context !== undefined) {
    for (const kind of context.kinds) {
      claims.push({
        kind: 'context',
        key: kind,
        conflict: (owner) => `对话引用的 kind 冲突：${kind} 由模块 ${owner} 与 ${unit} 同时认领`,
        apply: () => {
          places.renderers.set(kind, (ref) => context.render(ref));
        },
        undo: () => {
          places.renderers.delete(kind);
        },
      });
    }
  }
  return claims;
}

export function createClaimTable(): ClaimTable {
  const slots = new Map<string, string>();
  const owners = new Map<string, string>();
  const held = new Map<string, UnitClaim[]>();

  function conflictOf(claims: readonly UnitClaim[]): string | undefined {
    for (const claim of claims) {
      if (claim.reject !== undefined) return claim.reject;
      if (claim.conflict === undefined) continue;
      const owner = slots.get(slotOf(claim.kind, claim.key));
      if (owner !== undefined) return claim.conflict(owner);
    }
    return undefined;
  }

  function apply(unit: string, claims: readonly UnitClaim[]): void {
    const mine = held.get(unit);
    const list = mine ?? [];
    if (mine === undefined) held.set(unit, list);
    for (const claim of claims) {
      claim.apply();
      slots.set(slotOf(claim.kind, claim.key), unit);
      if (namedByResource(claim.kind)) owners.set(claim.key, unit);
      list.push(claim);
    }
  }

  function release(unit: string): void {
    const list = held.get(unit);
    if (list === undefined) return;
    held.delete(unit);
    for (const claim of [...list].reverse()) {
      const slot = slotOf(claim.kind, claim.key);
      if (slots.get(slot) === unit) {
        slots.delete(slot);
        claim.undo();
      }
      if (namedByResource(claim.kind) && owners.get(claim.key) === unit) owners.delete(claim.key);
    }
  }

  function ownerOf(resource: string): string | undefined {
    return owners.get(resource);
  }

  return { conflictOf, apply, release, ownerOf };
}