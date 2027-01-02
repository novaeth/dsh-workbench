import { escapeRegExp } from './text.js';

export interface SlotShape {
  readonly kind: string;
  readonly scope: string;
  readonly inline?: boolean;
}

const SINGLE = { kind: 'single', scope: 'root' } as const;
const LIST = { kind: 'list', scope: 'root' } as const;
const LIST_INLINE = { kind: 'list', scope: 'root', inline: true } as const;
const HOC = { kind: 'hoc', scope: 'root' } as const;

export const SIDEBAR_CHILD_SLOTS = {
  'sidebar.brand.mark': SINGLE, 'sidebar.brand.name': SINGLE, 'sidebar.toggle.badge': SINGLE,
  'sidebar.panellist.actions': LIST, 'sidebar.settings': SINGLE, 'sidebar.footer.action': LIST,
  'sidebar.workspaces.header.action': LIST, 'sidebar.workspaces.session.row.action': LIST, 'sidebar.session.row.leading': LIST_INLINE,
  'sidebar.session.row.trailing': LIST_INLINE,
  'sidebar.session.row.hover': LIST, 'sidebar.session.action': HOC,
} as const;

export const SIDEBAR_FACTORY_CHILD_SLOTS = {
  'sidebar.panel.icon': { 'sidebar.panellist': { kind: 'list', scope: 'root' } },
  'sidebar.panel.trailing': { 'sidebar.panellist.trailing': { kind: 'list', scope: 'root', inline: true } },
} as const;

export type SidebarChildSlot = keyof typeof SIDEBAR_CHILD_SLOTS;

export type SidebarRenderedSlot =
  | SidebarChildSlot
  | keyof (typeof SIDEBAR_FACTORY_CHILD_SLOTS)['sidebar.panel.icon']
  | keyof (typeof SIDEBAR_FACTORY_CHILD_SLOTS)['sidebar.panel.trailing'];

export interface SidebarContract {
  readonly locales: readonly string[];
  readonly root: Readonly<Record<string, SlotShape>>;
  readonly factories: Readonly<Record<string, Readonly<Record<string, SlotShape>>>>;
}

export interface SidebarContractDrift {
  readonly missing: readonly string[];
  readonly extra: readonly string[];
  readonly shape: readonly string[];
  readonly factories: readonly string[];
}

function matchBlock(source: string, from: number): { readonly body: string; readonly end: number } | null {
  const open = source.indexOf('{', from);
  if (open === -1) return null;
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return { body: source.slice(open + 1, index), end: index };
    }
  }
  return null;
}

function shapesOf(body: string): Record<string, SlotShape> {
  const out: Record<string, SlotShape> = {};
  const entry = /['"]([A-Za-z0-9_.-]+)['"]\s*:\s*\{([^}]*)\}/gu;
  for (const found of body.matchAll(entry)) {
    const name = found[1];
    const spec = found[2] ?? '';
    const kind = /kind\s*:\s*['"]([a-z]+)['"]/u.exec(spec)?.[1];
    const scope = /scope\s*:\s*['"]([a-z]+)['"]/u.exec(spec)?.[1];
    if (name === undefined || kind === undefined || scope === undefined) continue;
    out[name] = /inline\s*:\s*true/u.test(spec) ? { kind, scope, inline: true } : { kind, scope };
  }
  return out;
}

function childrenAfter(source: string, at: number, span = 600): Record<string, SlotShape> {
  const window = source.slice(at, at + span);
  const found = /children\s*:\s*\{/u.exec(window);
  if (found === null) return {};
  const block = matchBlock(source, at + found.index + found[0].length - 1);
  return block === null ? {} : shapesOf(block.body);
}

export function parseSidebarContract(source: string, owner = 'sidebar'): SidebarContract | null {
  const escapedOwner = escapeRegExp(owner);
  const root = new RegExp(`name\\s*:\\s*['"]${escapedOwner}['"]\\s*,`, 'u').exec(source);
  if (root === null) return null;
  const children = /children\s*:\s*\{/u.exec(source.slice(root.index, root.index + 400));
  if (children === null) return null;
  const block = matchBlock(source, root.index + children.index + children[0].length - 1);
  if (block === null) return null;
  const factories: Record<string, Record<string, SlotShape>> = {};
  if (owner === 'sidebar') {
    const factory = /name\s*:\s*['"]([A-Za-z0-9_.-]*)['"]/gu;
    for (const found of source.matchAll(factory)) {
      const name = found[1];
      if (name === undefined || !name.includes('.') || name === 'sidebar.panellist') continue;
      if (!/registerFactory/u.test(source.slice(Math.max(0, found.index - 200), found.index))) continue;
      factories[name] = childrenAfter(source, found.index);
    }
  }
  const declared = /const\s+NS\s*=\s*['"]([A-Za-z0-9_.-]+)['"]/u.exec(source);
  const localeCall = /locale\.register\(\s*['"]([A-Za-z0-9_.-]+)['"]/u.exec(source);
  const namespace = declared?.[1] ?? localeCall?.[1];
  return {
    locales: namespace === undefined ? [] : [namespace],
    root: shapesOf(block.body),
    factories,
  };
}

function missingFactories(upstream: SidebarContract, ours: SidebarContract): string[] {
  const problems: string[] = [];
  for (const [name, children] of Object.entries(upstream.factories)) {
    const mine = ours.factories[name];
    if (mine === undefined) {
      problems.push(name);
      continue;
    }
    for (const key of Object.keys(children)) if (!(key in mine)) problems.push(`${name}.${key}`);
  }
  return problems;
}

export function diffSidebarContract(
  upstream: SidebarContract,
  ours: SidebarContract,
  waivers: readonly string[] = [],
): SidebarContractDrift {
  const missing: string[] = [];
  const shape: string[] = [];
  const extra: string[] = [];
  for (const [key, expected] of Object.entries(upstream.root)) {
    if (waivers.includes(key)) continue;
    const mine = ours.root[key];
    if (mine === undefined) {
      missing.push(key);
      continue;
    }
    if (mine.kind !== expected.kind || mine.scope !== expected.scope || Boolean(mine.inline) !== Boolean(expected.inline)) {
      shape.push(`${key}: ${expected.kind}/${expected.scope}/${String(Boolean(expected.inline))} → ${mine.kind}/${mine.scope}/${String(Boolean(mine.inline))}`);
    }
  }
  for (const key of Object.keys(ours.root)) if (!(key in upstream.root)) extra.push(key);
  return { missing, extra, shape, factories: missingFactories(upstream, ours) };
}
