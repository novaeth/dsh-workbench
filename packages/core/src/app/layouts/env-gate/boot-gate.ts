import type { RuntimeProfile, Translate } from '@dsh-workbench/shared';
import type { PreflightSnapshot, PreflightStepId } from '@dsh-workbench/shared/host-internal';
import styles from './BootGate.module.css';
import { WAKE_BROWSER_ROUTE, type WakeBrowserReply } from '@dsh-workbench/shared/contract/protocol/preflight-wake';
import { apiGet } from '@dsh-workbench/shared';
import { LOCALE_NS } from '@dsh-workbench/shared';
import { runtimeProfileValue } from '@/shared/hooks/runtime/use-runtime-capabilities';
import { readRuntimeCapabilities } from '@/shared/hooks/data/runtime-queries';
import { brandMarkIcon, createFixCard, el, spinnerIcon, type FixCardView } from './gate-dom';
import { gateViewOf, type GateStepView, type GateViewEnv } from './gate-view';
import { deploymentOf, hostLabel } from '@/app/layouts/host-requirement';
import { openDataReadGate } from '@/shared/hooks/data/data-read-gate';

const POLL_MS = 400;
const BOTTOM_SLACK_PX = 2;

function nullOnFailure<T>(promise: Promise<T>): Promise<T | null> {
  return promise.catch(() => null);
}

function applyCard(card: FixCardView, value: Parameters<FixCardView['set']>[0] | undefined): void {
  if (value === undefined) card.root.hidden = true;
  else card.set(value);
}

function logAtBottom(viewport: { readonly scrollTop: number; readonly scrollHeight: number; readonly clientHeight: number }): boolean {
  const rest = viewport.scrollHeight - viewport.clientHeight;
  if (rest <= BOTTOM_SLACK_PX) return true;
  return rest - viewport.scrollTop <= BOTTOM_SLACK_PX;
}

function createForcePlan(): {
  next(): { hard?: 1; only?: string };
  again(only?: string | undefined): void;
} {
  let asked: string | undefined;
  let hard = false;
  return {
    next() {
      const query = hard ? { hard: 1 as const } : asked === undefined ? {} : { only: asked };
      hard = false;
      asked = undefined;
      return query;
    },
    again(only?: string | undefined) {
      if (only === undefined) hard = true;
      else asked = only;
    },
  };
}

export interface BootGate {
  close(): void;
}

export function createBootGate(
  ctx: { locale: { bind(namespace: string): Translate } },
  options: { request?: typeof apiGet; onReleased?: () => void } = {},
): BootGate {
  const t = ctx.locale.bind(LOCALE_NS);
  const request = options.request ?? apiGet;
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function' || document.body === undefined) {
    openDataReadGate();
    return { close: () => {} };
  }
  const root = document.getElementById('root');

  const overlay = el('div', styles.gate);
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', t('env.title'));
  const card = el('div', styles.card);
  const title = el('h1', styles.title, t('env.title'));
  const brandHead = el('div', styles.brandHead);
  brandHead.append(brandMarkIcon(), title);
  const bootHint = el('p', styles.hint, t('env.checking'));
  const list = el('ul', styles.steps);

  let openExtensionsAllowed = false;

  const wiring = {
    retry: () => retryNow(),
    skip: () => {
      close();
      options.onReleased?.();
    },
    wake: () => void wakeBrowserNow(),
    openExtensions: () => void openExtensionsNow(),
    canOpenExtensions: () => openExtensionsAllowed,
  };
  const failureCard = createFixCard(t, wiring);
  const bridgeCard = createFixCard(t, wiring);
  const diyCard = createFixCard(t, wiring);
  const hostCard = createFixCard(t, wiring);
  const cards: readonly FixCardView[] = [failureCard, bridgeCard, diyCard, hostCard];

  card.append(brandHead, bootHint, list, failureCard.root, bridgeCard.root, diyCard.root, hostCard.root);
  overlay.append(card);
  document.body.append(overlay);

  const previousInert = root?.inert ?? false;
  if (root !== null) root.inert = true;

  let bootHintShown = true;
  let closed = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancelled = false;
  const forcePlan = createForcePlan();
  let lastSnapshot: PreflightSnapshot | null = null;
  let lastRetryTarget: string | undefined;
  let runtimeProfile: RuntimeProfile | undefined;
  let retried = 0;
  const unreachable = (message: string | undefined): PreflightSnapshot => ({
    phase: 'failed',
    at: Date.now(),
    steps: [{ id: 'bridge', status: 'failed', ...(message === undefined ? {} : { detail: message }) }],
    ...(message === undefined ? {} : { error: message }),
    guidance: 'retry',
  });

  function close(): void {
    if (closed) return;
    closed = true;
    cancelled = true;
    if (timer !== undefined) clearTimeout(timer);
    overlay.remove();
    if (root !== null) root.inert = previousInert;
    openDataReadGate();
  }

  interface StepRow {
    readonly item: HTMLElement;
    readonly head: HTMLElement;
    readonly mark: HTMLElement;
    readonly detail: HTMLElement;
    readonly arrow: HTMLElement;
    readonly log: HTMLElement;
    status: string;
    expandable: boolean;
    expanded: boolean;
    follow: boolean;
  }

  const rows = new Map<PreflightStepId, StepRow>();
  let renderedOrder = '';

  function ensureRow(stepView: GateStepView): StepRow {
    const existing = rows.get(stepView.id);
    if (existing !== undefined) return existing;
    const item = el('li', styles.step);
    const head = el('div', styles.head);
    head.setAttribute('role', 'button');
    head.setAttribute('tabindex', '0');
    head.setAttribute('aria-expanded', 'false');
    const mark = el('span', styles.mark);
    mark.setAttribute('aria-hidden', 'true');
    const row: StepRow = {
      item,
      head,
      mark,
      detail: el('span', styles.detail),
      arrow: el('span', styles.arrow, '›'),
      log: el('pre', styles.stepLog),
      status: '',
      expandable: false,
      expanded: false,
      follow: true,
    };
    row.arrow.setAttribute('aria-hidden', 'true');
    row.arrow.hidden = true;
    row.log.hidden = true;
    head.append(mark, el('span', styles.label, stepView.label), row.detail, row.arrow);
    item.append(head, row.log);
    const toggle = (): void => {
      if (!row.expandable) return;
      row.expanded = !row.expanded;
      row.log.hidden = !row.expanded;
      head.setAttribute('aria-expanded', row.expanded ? 'true' : 'false');
      item.dataset.expanded = row.expanded ? 'true' : 'false';
      if (!row.expanded) return;
      row.follow = true;
      row.log.scrollTop = row.log.scrollHeight;
    };
    row.log.addEventListener('scroll', () => {
      row.follow = logAtBottom(row.log);
    });
    head.addEventListener('click', toggle);
    head.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      toggle();
    });
    rows.set(stepView.id, row);
    return row;
  }

  function envOf(): GateViewEnv {
    return {
      deployment: deploymentOf(),
      retried,
      host: hostLabel(),
      bridgeFixes: runtimeProfile?.bridge ?? runtimeProfileValue()?.bridge,
    };
  }

  function render(snapshot: PreflightSnapshot): 'close' | 'hold' | 'wait' {
    lastSnapshot = snapshot;
    const view = gateViewOf(snapshot, envOf(), t);
    lastRetryTarget = view.retryTarget;
    bridgeCard.status(undefined);
    bridgeCard.openStatus(undefined);
    const installing = snapshot.phase === 'installing';
    if (installing) {
      bootHint.textContent = view.hint;
      bootHint.hidden = false;
    } else {
      if (bootHintShown && (snapshot.phase !== 'idle' || snapshot.steps.length > 0)) bootHintShown = false;
      bootHint.hidden = !bootHintShown;
    }

    const items = view.steps.map((stepView) => {
      const row = ensureRow(stepView);
      const wasStatus = row.status;
      row.item.dataset.status = stepView.status;
      if (row.status !== stepView.status) {
        row.status = stepView.status;
        row.mark.replaceChildren();
        if (stepView.status === 'running') {
          row.mark.append(spinnerIcon(14));
        } else {
          row.mark.textContent = stepView.mark;
        }
      }
      row.detail.textContent = stepView.detail;
      row.expandable = stepView.expandable;
      row.item.dataset.expandable = row.expandable ? 'true' : 'false';
      row.arrow.hidden = !row.expandable;
      if (row.log.textContent !== stepView.log) row.log.textContent = stepView.log;
      if (!row.expandable && row.expanded) {
        row.expanded = false;
        row.log.hidden = true;
        row.head.setAttribute('aria-expanded', 'false');
        row.item.dataset.expanded = 'false';
      }
      if (stepView.status === 'failed' && wasStatus !== 'failed' && row.expandable) {
        row.expanded = true;
        row.follow = false;
        row.log.hidden = false;
        row.head.setAttribute('aria-expanded', 'true');
        row.item.dataset.expanded = 'true';
        row.log.scrollTop = 0;
      }
      if (row.expanded && row.follow) row.log.scrollTop = row.log.scrollHeight;
      return row.item;
    });

    const order = view.steps.map((step) => step.id).join(',');
    if (order !== renderedOrder) {
      renderedOrder = order;
      list.replaceChildren(...items);
    }

    openExtensionsAllowed = snapshot.canWakeBrowser === true;

    applyCard(failureCard, view.cards.failure);
    applyCard(bridgeCard, view.cards.bridge);
    applyCard(diyCard, view.cards.diy);
    applyCard(hostCard, view.cards.host);

    for (const one of cards) one.setBusy(false);
    return view.action;
  }

  async function poll(): Promise<void> {
    if (cancelled) return;
    const response = await nullOnFailure(request<PreflightSnapshot>('preflight', forcePlan.next()));
    if (cancelled) return;

    if (response === null || !response.ok) {
      failures += 1;
      if (failures === 1) {
        try {
          render(unreachable(response === null ? undefined : response.error?.message));
        } catch (error) {
          console.warn('[workbench] 启动页降级卡没画出来', error);
        }
      }
      timer = setTimeout(() => void poll(), POLL_MS);
      return;
    }

    let action: 'close' | 'hold' | 'wait';
    try {
      action = render(response);
    } catch (error) {
      failures += 1;
      console.warn('[workbench] 启动页快照没画出来，继续轮询', error);
      timer = setTimeout(() => void poll(), POLL_MS);
      return;
    }
    failures = 0;
    if (action === 'close') {
      close();
      options.onReleased?.();
      return;
    }
    if (action === 'hold') return;
    timer = setTimeout(() => void poll(), POLL_MS);
  }

  function retryNow(): void {
    retried += 1;
    forcePlan.again(lastRetryTarget);
    for (const one of cards) {
      one.root.hidden = true;
      one.setBusy(true);
    }
    void poll();
  }

  async function wakeBrowserNow(): Promise<void> {
    bridgeCard.status(t('env.wake.opening'));
    const reply = await nullOnFailure(request<WakeBrowserReply>(WAKE_BROWSER_ROUTE));
    if (reply === null || !reply.ok) {
      bridgeCard.status(t('env.wake.failed'));
      return;
    }
    if (reply.status === 'connected') {
      bridgeCard.status(t('env.checking'));
      forcePlan.again();
      void poll();
      return;
    }
    bridgeCard.status(
      reply.status === 'browser-open'
        ? t('env.wake.browserOpen')
        : reply.status === 'no-browser'
          ? t('env.wake.noBrowser')
          : t('env.wake.failed'),
    );
  }

  async function openExtensionsNow(): Promise<void> {
    bridgeCard.openStatus(undefined);
    const reply = await nullOnFailure(
      request<WakeBrowserReply>(WAKE_BROWSER_ROUTE, { target: 'extensions' }),
    );
    if (reply === null || !reply.ok || reply.status !== 'browser-open') {
      bridgeCard.openStatus(t('env.bridge.openFailed'));
      return;
    }
    bridgeCard.openStatus(t('env.bridge.opened'));
  }

  void readRuntimeCapabilities()
    .then((answer) => {
      runtimeProfile = answer.ok ? (answer.runtimeProfile ?? undefined) : undefined;
      if (lastSnapshot !== null) render(lastSnapshot);
    })
    .catch(() => undefined);

  void poll();

  return { close };
}
