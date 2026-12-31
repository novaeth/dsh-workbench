import { sleep, tailBody, POLL_MS } from './probe-context.mjs';
import { bodyOf, capture } from './cdp-session.mjs';
import { clickExpression } from './probe-selectors.mjs';

export async function fail(probe, cdp, reason, body, snapshot) {
  probe.log(`FAIL ${reason}`);
  if (probe.state.activeCdp !== null) probe.writeText(`${probe.prefix}-console-events.json`, `${JSON.stringify(probe.state.activeCdp.events(), null, 2)}\n`);
  if (snapshot !== undefined) probe.log(`PREFLIGHT_FAILED: ${JSON.stringify(snapshot).slice(0, 8000)}`);
  probe.writeText(`${probe.prefix}-failed-body.txt`, body);
  if (snapshot !== undefined) probe.writeText(`${probe.prefix}-failed-preflight.json`, `${JSON.stringify(snapshot, null, 2)}\n`);
  await capture(probe, cdp, `${probe.prefix}-failed.png`);
  throw new Error(`${reason}（现场：${probe.prefix}-failed-body.txt / ${probe.prefix}-failed-preflight.json）`);
}

export async function click(probe, cdp, texts, waitMs = 2000, scope = 'document') {
  const result = await cdp.send('Runtime.evaluate', { expression: clickExpression(texts, scope), returnByValue: true });
  probe.log(`STEP click ${JSON.stringify(texts)}: ${JSON.stringify(result.result?.value)}`);
  await sleep(waitMs);
  return result.result?.value;
}

export async function pressEscape(cdp) {
  await cdp.send('Runtime.evaluate', {
    expression: `(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return 'escape'; })()`,
    returnByValue: true,
  });
}

export async function clickWaiting(probe, cdp, texts, budgetMs = 60_000, scope = 'document') {
  const until = Date.now() + probe.remaining(`等按钮 ${texts[0]}`, budgetMs);
  while (Date.now() < until) {
    const last = await click(probe, cdp, texts, 1200, scope);
    if (last !== 'missing') return last;
    await sleep(1000);
  }
  throw new Error(`等不到按钮：${JSON.stringify(texts)}`);
}

export async function clickLabelPrefix(cdp, prefixes, root = 'document') {
  const result = await cdp.send('Runtime.evaluate', {
    expression: `(() => {
      const root = ${root};
      if (root === null || root === undefined) return 'missing';
      const prefixes = ${JSON.stringify(prefixes)};
      const button = [...root.querySelectorAll('button')].find((node) => {
        const label = node.getAttribute('aria-label') ?? '';
        return node.getClientRects().length > 0 && prefixes.some((prefix) => label.startsWith(prefix));
      });
      if (button === undefined) return 'missing';
      const label = button.getAttribute('aria-label');
      button.click();
      return label;
    })()`,
    returnByValue: true,
  });
  return result.result?.value ?? 'missing';
}

export async function waitForBody(probe, cdp, pattern, budgetMs, label) {
  const until = Date.now() + probe.remaining(label, budgetMs);
  let body;
  while (Date.now() < until) {
    body = await bodyOf(probe, cdp);
    probe.log(`${label}: ${tailBody(body, 200)}`);
    if (pattern.test(body)) return body;
    await sleep(POLL_MS);
  }
  throw new Error(`${label}: 等不到 ${String(pattern)}`);
}

export async function useDesktopViewport(cdp) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
}

export async function activatePage(probe, cdp) {
  const stateOf = async () => {
    const result = await cdp.send('Runtime.evaluate', {
      expression: `JSON.stringify({ visibility: document.visibilityState, focused: document.hasFocus() })`,
      returnByValue: true,
    });
    return String(result.result?.value ?? '{}');
  };
  probe.log(`page before activate: ${await stateOf()}`);
  for (const [method, params] of [
    ['Page.bringToFront', {}],
    ['Emulation.setFocusEmulationEnabled', { enabled: true }],
    ['Page.setWebLifecycleState', { state: 'active' }],
  ]) {
    try {
      await cdp.send(method, params);
    } catch (error) {
      probe.log(`${method} 没成（不影响）：${String(error?.message ?? error)}`);
    }
  }
  probe.log(`page after activate: ${await stateOf()}`);
}

export async function clickStep(probe, cdp, texts, budgetMs, scope, step) {
  const until = Date.now() + probe.remaining(step, budgetMs);
  let last;
  while (Date.now() < until) {
    last = await click(probe, cdp, texts, 1200, scope);
    if (last !== 'missing') return last;
    await sleep(1000);
  }
  await fail(probe, cdp, `${step}：等不到按钮 ${JSON.stringify(texts)}（scope=${scope}，可能是 disabled 或入口文案变了）`, await bodyOf(probe, cdp));
}
