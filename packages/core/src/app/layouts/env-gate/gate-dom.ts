import { writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives';
import type { Translate } from '@dsh-workbench/shared';
import type { FixAction, FixCardData, FixLink, FixMethod, FixStep } from './gate-view';
import { EXTENSIONS_URL, METHOD_MARKERS } from './gate-view';
import { BRAND_MARK_GEOMETRY } from '@dsh-workbench/shared';
import styles from './BootGate.module.css';
export const SVG_NS = 'http://www.w3.org/2000/svg';

export function svgIcon(kind: 'copy' | 'check'): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');

  const shapes: Array<[string, Record<string, string>]> =
    kind === 'copy'
      ? [
          ['rect', { x: '5.5', y: '2.5', width: '8', height: '10', rx: '2' }],
          ['rect', { x: '2.5', y: '5.5', width: '8', height: '10', rx: '2' }],
        ]
      : [['path', { d: 'M3.2 8.6l3.1 3.1L12.8 5.2' }]];

  for (const [tag, attrs] of shapes) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    node.setAttribute('stroke', 'currentColor');
    node.setAttribute('stroke-width', '1.3');
    node.setAttribute('stroke-linecap', 'round');
    node.setAttribute('stroke-linejoin', 'round');
    svg.append(node);
  }
  return svg;
}

export function spinnerIcon(size = 14): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', styles.loading);

  const group = document.createElementNS(SVG_NS, 'g');
  group.setAttribute('class', styles.loadingMotion);
  for (const name of [styles.loadingTrack, styles.loadingArc]) {
    const circle = document.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('cx', '12');
    circle.setAttribute('cy', '12');
    circle.setAttribute('r', '9.5');
    circle.setAttribute('class', name);
    group.append(circle);
  }
  svg.append(group);
  return svg;
}

export function brandMarkIcon(size = 24): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', styles.brandMark);
  svg.setAttribute('style', `width:${size}px;height:${size}px`);

  const shapes: Array<[string, Record<string, string>]> = [
    [BRAND_MARK_GEOMETRY.body, { stroke: 'currentColor', 'stroke-width': '4' }],
    [BRAND_MARK_GEOMETRY.neck, { fill: 'currentColor' }],
    [BRAND_MARK_GEOMETRY.base, { fill: 'currentColor' }],
    [BRAND_MARK_GEOMETRY.whale, { fill: 'currentColor' }],
  ];
  for (const [d, attrs] of shapes) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    for (const [name, value] of Object.entries(attrs)) path.setAttribute(name, value);
    svg.append(path);
  }
  return svg;
}

export function el(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export interface FixCardWiring {
  readonly retry: () => void;
  readonly skip: () => void;
  readonly wake: () => void;
  readonly openExtensions: () => void;
  readonly canOpenExtensions: () => boolean;
}

export interface FixCardView {
  readonly root: HTMLElement;
  set(data: FixCardData): void;
  status(text: string | undefined): void;
  openStatus(text: string | undefined): void;
  setBusy(busy: boolean): void;
}

function commandRow(t: Translate): { row: HTMLElement; set(text: string | undefined): void } {
  const row = el('div', styles.commandRow);
  const code = el('code', styles.command);
  const copy = el('button', styles.copy);
  copy.setAttribute('type', 'button');
  copy.setAttribute('aria-label', t('env.copyCommand'));
  copy.title = t('env.copyCommand');
  copy.append(svgIcon('copy'));
  row.append(code, copy);

  let text: string | undefined;

  copy.addEventListener('click', () => {
    if (text === undefined) return;
    void writeClipboard(text).then((ok) => {
      if (!ok) return;
      copy.replaceChildren(svgIcon('check'));
      copy.title = t('env.copied');
      setTimeout(() => {
        copy.replaceChildren(svgIcon('copy'));
        copy.title = t('env.copyCommand');
      }, 1500);
    });
  });

  return {
    row,
    set(next) {
      text = next;
      code.textContent = next ?? '';
      row.hidden = next === undefined;
    },
  };
}

export function createFixCard(t: Translate, wiring: FixCardWiring): FixCardView {
  const root = el('div', styles.fixCard);
  root.hidden = true;
  const body = el('div', styles.fixBody);
  const status = el('p', styles.cardStatus);
  status.hidden = true;
  const actions = el('div', styles.buttons);
  root.append(body, actions, status);

  let prompt = '';
  let busy = false;
  let openStatusNode: HTMLElement | undefined;

  function buttonOf(action: FixAction): HTMLButtonElement {
    const node = document.createElement('button');
    node.setAttribute('type', 'button');
    node.className = styles.button;
    node.dataset.action = action;
    const plain: Record<Exclude<FixAction, 'agent'>, { label: string; run: () => void }> = {
      retry: { label: t('env.retry'), run: () => wiring.retry() },
      skip: { label: t('env.failed.continue'), run: () => wiring.skip() },
      wake: { label: t('env.wake'), run: () => wiring.wake() },
    };
    if (action !== 'agent') {
      node.textContent = plain[action].label;
      if (action === 'retry') node.disabled = busy;
      node.addEventListener('click', plain[action].run);
      return node;
    }
    node.textContent = t('askAgent.copy');
    node.addEventListener('click', () => {
      if (prompt === '') return;
      void writeClipboard(prompt).then((ok) => {
        if (!ok) return;
        node.textContent = t('askAgent.copied');
        setTimeout(() => {
          node.textContent = t('askAgent.copy');
        }, 1500);
      });
    });
    return node;
  }

  function openChipOf(): HTMLElement {
    if (!wiring.canOpenExtensions()) return el('code', styles.inlineCode, EXTENSIONS_URL);
    const chip = document.createElement('button');
    chip.setAttribute('type', 'button');
    chip.setAttribute('aria-label', t('env.fix.openExtensions'));
    chip.title = t('env.fix.openExtensions');
    chip.className = `${styles.inlineCode} ${styles.inlineAction}`;
    chip.textContent = EXTENSIONS_URL;
    chip.addEventListener('click', () => wiring.openExtensions());
    return chip;
  }

  function linkOf(link: FixLink): HTMLAnchorElement {
    const anchor = document.createElement('a');
    anchor.className = styles.link;
    anchor.textContent = link.label;
    anchor.href = link.href;
    anchor.target = '_blank';
    anchor.rel = 'noreferrer noopener';
    return anchor;
  }

  function stepOf(step: FixStep, index: number, numbered: boolean): HTMLElement {
    const main = el('div', styles.stepMain);
    if (step.text !== undefined || step.open !== undefined) {
      const line = el('p', styles.stepText);
      if (step.text !== undefined) line.append(step.text);
      if (step.open !== undefined) line.append(openChipOf());
      main.append(line);
    }
    if (step.command !== undefined) {
      const row = commandRow(t);
      row.set(step.command);
      main.append(row.row);
    }
    if (step.link !== undefined) main.append(linkOf(step.link));
    if (step.open !== undefined) {
      const line = el('p', styles.stepStatus);
      line.hidden = true;
      main.append(line);
      openStatusNode = line;
    }
    const row = el('li', numbered ? styles.stepRow : `${styles.stepRow} ${styles.stepRowSingle}`);
    if (numbered) row.append(el('span', styles.stepIndex, String(index + 1)));
    row.append(main);
    return row;
  }

  function methodOf(method: FixMethod, index: number, marked: boolean): HTMLElement {
    const node = el('div', marked ? `${styles.method} ${styles.methodMarked}` : styles.method);
    const marker = METHOD_MARKERS[index] ?? `${index + 1}.`;
    if (method.link !== undefined) {
      const head = el('div', styles.methodHead);
      if (marked) head.append(el('span', styles.methodTitle, marker));
      const anchor = document.createElement('a');
      anchor.className = `${styles.methodTitle} ${styles.link}`;
      anchor.href = method.link.href;
      anchor.target = '_blank';
      anchor.rel = 'noreferrer noopener';
      anchor.textContent = method.link.label;
      head.append(anchor);
      node.append(head);
      return node;
    }
    if (method.title !== undefined) {
      node.append(el('h4', styles.methodTitle, marked ? `${marker} ${method.title}` : method.title));
    }
    const list = el('ol', styles.fixSteps);
    const numberedSteps = method.steps.length > 1;
    method.steps.forEach((step, stepIndex) => {
      list.append(stepOf(step, stepIndex, numberedSteps));
    });
    node.append(list);
    return node;
  }

  function blockOf(label: string, content: HTMLElement): HTMLElement {
    const section = el('section', styles.fixBlock);
    section.append(el('h3', styles.blockLabel, label), content);
    return section;
  }

  function set(data: FixCardData): void {
    prompt = data.prompt ?? '';
    openStatusNode = undefined;
    const nodes: HTMLElement[] = [el('h2', styles.fixTitle, data.title)];
    if (data.reason !== undefined) nodes.push(blockOf(t('env.fix.reason'), el('p', styles.reason, data.reason)));
    if (data.facts !== undefined && data.facts.length > 0) {
      const facts = el('ul', styles.facts);
      for (const fact of data.facts) facts.append(el('li', styles.fact, fact));
      nodes.push(blockOf(t('env.fix.situation'), facts));
    }
    if (data.methods !== undefined && data.methods.length > 0) {
      const methods = el('div', styles.methods);
      if (data.methodHint !== undefined) methods.append(el('p', styles.methodHint, data.methodHint));
      const numbered = data.methods.length > 1;
      data.methods.forEach((method, index) => {
        methods.append(methodOf(method, index, numbered));
      });
      nodes.push(blockOf(t('env.fix.methods'), methods));
    }
    if (data.note !== undefined) nodes.push(el('p', styles.note, data.note));
    body.replaceChildren(...nodes);
    actions.replaceChildren(...data.actions.map(buttonOf));
    status.hidden = true;
    root.hidden = false;
  }

  return {
    root,
    set,
    status(text) {
      status.textContent = text ?? '';
      status.hidden = text === undefined;
    },
    openStatus(text) {
      if (openStatusNode === undefined) return;
      openStatusNode.textContent = text ?? '';
      openStatusNode.hidden = text === undefined;
    },
    setBusy(next) {
      busy = next;
      for (const node of actions.querySelectorAll<HTMLButtonElement>('button[data-action="retry"]')) {
        node.disabled = next;
      }
    },
  };
}
