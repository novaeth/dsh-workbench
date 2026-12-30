import type { Query, RuntimeProfile, Translate } from '@dsh-workbench/shared';
import type { PreflightSnapshot, PreflightStepId } from '@dsh-workbench/shared/host-internal/supply';
import styles from './BootGate.module.css';
import { apiGet } from '@dsh-workbench/shared';
import { LOCALE_NS } from '@dsh-workbench/shared';
import { runtimeProfileValue } from '@/shared/hooks/runtime/use-runtime-capabilities';
import { readRuntimeCapabilities } from '@/shared/hooks/data/runtime-queries';
import { brandMarkIcon, createFixCard, el, spinnerIcon, type FixCardView } from './gate-dom';
import { gateViewOf, type GateStepView, type GateViewEnv } from './gate-view';
import { deploymentOf, hostLabel } from '@/app/layouts/host-requirement';
import { openDataReadGate } from '@/shared/hooks/data/data-read-gate';
import { createPreflightSession, type PreflightSession } from './preflight-session';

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
  let lastSnapshot: PreflightSnapshot | null = null;
  let runtimeProfile: RuntimeProfile | undefined;
  let session: PreflightSession | null = null;

  function close(): void {
    if (closed) return;
    closed = true;
    session?.stop();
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
      retried: session?.retried ?? 0,
      host: hostLabel(),
      bridgeFixes: runtimeProfile?.bridge ?? runtimeProfileValue()?.bridge,
    };
  }

  function render(snapshot: PreflightSnapshot): 'close' | 'hold' | 'wait' {
    lastSnapshot = snapshot;
    const view = gateViewOf(snapshot, envOf(), t);
    session?.rememberRetryTarget(view.retryTarget);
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

  function retryNow(): void {
    for (const one of cards) {
      one.root.hidden = true;
      one.setBusy(true);
    }
    session?.retryNow();
  }

  async function wakeBrowserNow(): Promise<void> {
    bridgeCard.status(t('env.wake.opening'));
    const outcome = session === null ? 'failed' : await session.wakeBrowserNow();
    if (outcome === 'failed') {
      bridgeCard.status(t('env.wake.failed'));
      return;
    }
    if (outcome === 'connected') {
      bridgeCard.status(t('env.checking'));
      return;
    }
    bridgeCard.status(
      outcome === 'browser-open'
        ? t('env.wake.browserOpen')
        : outcome === 'no-browser'
          ? t('env.wake.noBrowser')
          : t('env.wake.failed'),
    );
  }

  async function openExtensionsNow(): Promise<void> {
    bridgeCard.openStatus(undefined);
    const outcome = session === null ? 'failed' : await session.openExtensionsNow();
    if (outcome !== 'opened') {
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

  session = createPreflightSession({
    request: <T>(route: string, query?: Query) => nullOnFailure(request<T>(route, query)),
    timers: {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    },
    onSnapshot: (snapshot) => render(snapshot),
    onClose: () => {
      close();
      options.onReleased?.();
    },
    warn: (message, error) => console.warn(message, error),
  });
  session.start();

  return { close };
}
