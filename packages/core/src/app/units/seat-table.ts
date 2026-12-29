import type { DshClientContext } from '@dsh-workbench/shared';
import { LOCALE_NS } from '@dsh-workbench/shared';
import { MARKET_PANEL_ID } from '@/app/layouts/market/panel';
import {
  DEBUG_FOOTER_ID,
  DEBUG_FOOTER_ORDER,
  LONG_TASK_FOOTER_ID,
  LONG_TASK_FOOTER_ORDER,
} from '@/app/layouts/sidebar/footer/footer-actions';

const WORKBENCH_SETTINGS_SECTION_ID = 'workbench-settings';

export interface ClientSeatSpec {
  readonly slot: ClientSlotName;
  readonly id?: string | undefined;
  readonly key?: string | undefined;
  readonly order?: number | undefined;
  readonly priority?: number | undefined;
  readonly locale?: string | undefined;
  readonly boundary?: string | undefined;
}

export type ClientSlotName =
  | 'sidebar'
  | 'sidebar.panel.icon'
  | 'sidebar.panel.trailing'
  | 'shell.leading'
  | 'sidebar.session.row.leading'
  | 'sidebar.session.row.hover'
  | 'sidebar.panellist'
  | 'main'
  | 'sidebar.footer.action'
  | 'settings.section'
  | 'settings.section.icon'
  | 'rightbar'
  | 'conversation.approval.detail'
  | 'conversation.input.dock'
  | 'conversation.session.header.corner';

export const CLIENT_SEATS: readonly ClientSeatSpec[] = [
  { slot: 'sidebar', priority: -1, locale: LOCALE_NS, boundary: 'sidebar' },
  { slot: 'sidebar.panel.icon', boundary: 'sidebar.panel.icon' },
  { slot: 'sidebar.panel.trailing', boundary: 'sidebar.panel.trailing' },
  { slot: 'shell.leading', priority: 1, locale: LOCALE_NS, boundary: 'shell.leading' },
  { slot: 'sidebar.session.row.leading', id: 'long-task', order: 50, locale: LOCALE_NS, boundary: 'sidebar.session.row.leading' },
  { slot: 'sidebar.session.row.hover', id: 'long-task', order: 50, locale: LOCALE_NS, boundary: 'sidebar.session.row.hover' },
  { slot: 'sidebar.panellist', id: MARKET_PANEL_ID, order: 30, locale: LOCALE_NS },
  { slot: 'main', key: MARKET_PANEL_ID, locale: LOCALE_NS },
  { slot: 'sidebar.footer.action', id: LONG_TASK_FOOTER_ID, order: LONG_TASK_FOOTER_ORDER, locale: LOCALE_NS },
  { slot: 'sidebar.footer.action', id: DEBUG_FOOTER_ID, order: DEBUG_FOOTER_ORDER, locale: LOCALE_NS },
  { slot: 'settings.section', id: WORKBENCH_SETTINGS_SECTION_ID, order: 40, locale: LOCALE_NS },
  { slot: 'settings.section.icon', id: WORKBENCH_SETTINGS_SECTION_ID },
  { slot: 'rightbar', priority: -1, locale: LOCALE_NS, boundary: 'rightbar' },
  { slot: 'conversation.approval.detail', priority: -1, locale: LOCALE_NS, boundary: 'conversation.approval.detail' },
  { slot: 'conversation.input.dock', id: 'workbench-flow', order: 10, locale: LOCALE_NS, boundary: 'conversation.input.dock' },
  { slot: 'conversation.session.header.corner', priority: -1, locale: LOCALE_NS, boundary: 'conversation.session.header.corner' },
];

export function seatOf(
  slot: ClientSlotName,
  marker: { readonly id?: string; readonly key?: string } = {},
): ClientSeatSpec {
  const found = CLIENT_SEATS.find((one) =>
    one.slot === slot &&
    (marker.id === undefined || one.id === marker.id) &&
    (marker.key === undefined || one.key === marker.key));
  if (found === undefined) throw new Error(`客户端座位没声明：${slot}`);
  return found;
}

interface SeatConfig {
  readonly name: string;
  readonly id?: string;
  readonly key?: string;
  readonly order?: number;
  readonly priority?: number;
  readonly locale?: string;
}

export function seatConfigOf(spec: ClientSeatSpec): SeatConfig {
  const out: {
    name: string;
    id?: string;
    key?: string;
    order?: number;
    priority?: number;
    locale?: string;
  } = { name: spec.slot };
  for (const [key, value] of [
    ['id', spec.id],
    ['key', spec.key],
    ['order', spec.order],
    ['priority', spec.priority],
    ['locale', spec.locale],
  ] as const) {
    if (value !== undefined) (out as Record<string, unknown>)[key] = value;
  }
  return out;
}

export function injectSlot(ctx: DshClientContext, slot: ClientSlotName, callback: () => unknown): () => void {
  return ctx.slots.inject(slot as never, callback as never) as () => void;
}

export function registerSeat(
  ctx: DshClientContext,
  spec: ClientSeatSpec,
  extra: Record<string, unknown>,
  component: unknown,
): () => void {
  return ctx.slots.register(
    { ...seatConfigOf(spec), ...extra } as never,
    component as never,
  );
}

export function registerFactory(ctx: DshClientContext, options: Record<string, unknown>, component: unknown): unknown {
  return ctx.slots.registerFactory(options as never, component as never);
}
