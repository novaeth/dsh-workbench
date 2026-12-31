import { copyOf } from '../smoke-copy.mjs';
import { sleep, tailBody, MARKET_WAIT_MS, MODULE_WAIT_MS, POLL_MS, SPEC_FIELD_SELECTOR } from '../probe-context.mjs';
import { bodyOf } from '../cdp-session.mjs';
import { click, fail, waitForBody } from '../probe-actions.mjs';
import { DIALOG_SELECTOR, addModuleResultRe, addModuleSettledRe, dialogScope, inspectTimeoutTexts, marketInstalledTexts, marketOpenTexts, marketOutcomeRe, pluginPreviewRe } from '../probe-selectors.mjs';

export async function addPluginDialog(probe, cdp) {
  const until = Date.now() + probe.remaining('等 Add plugin 弹窗', 60_000);
  while (Date.now() < until) {
    await click(probe, cdp, ['Add plugin'], 800);
    const state = await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const field = document.querySelector('input[aria-label="Package name or address"]');
        if (field !== null) { field.focus(); return JSON.stringify({ ok: true }); }
        const dialog = document.querySelector('[role="dialog"], [aria-modal="true"]');
        return JSON.stringify({ ok: false, dialog: dialog !== null, body: (document.body.innerText || '').slice(-160) });
      })()`,
      returnByValue: true,
    });
    const raw = state.result?.value ?? '{}';
    probe.log(`add-plugin wait: ${raw}`);
    if (raw.includes('"ok":true')) return;
    await sleep(1500);
  }
  throw new Error('Add plugin 弹窗没出来（60s，重试过点 Add plugin）');
}

export async function dialogInstallState(cdp, click = false) {
  const answer = await cdp.send('Runtime.evaluate', {
    expression: `(() => {
      const dialog = document.querySelector(${JSON.stringify(DIALOG_SELECTOR)});
      const scope = dialog ?? document;
      const buttons = [...scope.querySelectorAll('button')];
      const named = buttons.filter((node) => (node.innerText ?? '').trim() === 'Install');
      const enabled = named
        .filter((node) => node.disabled !== true && node.getAttribute('aria-disabled') !== 'true')
        .at(-1);
      let clicked = false;
      if (enabled !== undefined && ${click}) {
        enabled.click();
        clicked = true;
      }
      return {
        dialog: dialog !== null,
        found: named.length > 0,
        clickable: enabled !== undefined,
        clicked,
        labels: buttons.map((node) => (node.innerText ?? '').trim()).filter((one) => one !== ''),
      };
    })()`,
    returnByValue: true,
  });
  const value = answer.result?.value;
  const state = typeof value === 'object' && value !== null ? value : {};
  return { dialog: false, found: false, clickable: false, clicked: false, labels: [], ...state };
}

export async function dialogTextOf(cdp) {
  const answer = await cdp.send('Runtime.evaluate', {
    expression: `(() => {
      const dialog = document.querySelector(${JSON.stringify(DIALOG_SELECTOR)});
      return dialog === null ? '' : (dialog.innerText ?? '');
    })()`,
    returnByValue: true,
  });
  return String(answer.result?.value ?? '');
}

export async function waitDialogMoved(cdp, budgetMs) {
  const until = Date.now() + budgetMs;
  while (Date.now() < until) {
    await sleep(500);
    const text = await dialogTextOf(cdp);
    if (text === '' || addModuleSettledRe.test(text)) return true;
  }
  return false;
}

export async function confirmInstall(probe, cdp, budgetMs = 60_000) {
  const until = Date.now() + probe.remaining('等安装确认弹窗里的 Install', budgetMs);
  let last = '';
  let clicks = 0;
  while (Date.now() < until) {
    const state = await dialogInstallState(cdp);
    last = JSON.stringify(state);
    probe.log(`confirm install: ${last}`);
    if (state.dialog !== true) {
      if (clicks > 0) return true;
      await sleep(500);
      continue;
    }
    if (state.clickable === true && clicks < 5) {
      const clicked = await dialogInstallState(cdp, true);
      clicks += 1;
      const moved = await waitDialogMoved(cdp, 15_000);
      probe.log(`install 第 ${clicks} 次点击：${JSON.stringify({ clicked: clicked.clicked === true, moved })}`);
      if (moved) return true;
      continue;
    }
    await sleep(500);
  }
  probe.log(`confirm install 等到超时：${last}（${clicks} 次点击）`);
  return false;
}

export async function closeAddModuleDialog(cdp) {
  const labels = copyOf('panels.market.add.close');
  const answer = await cdp.send('Runtime.evaluate', {
    expression: `(() => {
      const dialog = document.querySelector(${JSON.stringify(DIALOG_SELECTOR)});
      if (dialog === null) return 'gone';
      const target = [...dialog.querySelectorAll('button')].find((node) =>
        ${JSON.stringify(labels)}.includes((node.innerText ?? '').trim()));
      if (target === undefined) return 'missing';
      target.click();
      return 'clicked';
    })()`,
    returnByValue: true,
  });
  return String(answer.result?.value ?? 'missing');
}

export async function waitMarketOutcome(probe, cdp, budgetMs) {
  const until = Date.now() + probe.remaining('market-install', budgetMs);
  while (Date.now() < until) {
    const dialog = await dialogTextOf(cdp);
    if (dialog !== '' && addModuleResultRe.test(dialog)) return dialog;
    const body = await bodyOf(probe, cdp);
    probe.log(`market-install: ${tailBody(body, 200)}`);
    if (marketOutcomeRe.test(body)) return body;
    await sleep(POLL_MS);
  }
  throw new Error('market-install 等不到结果：浮层与页面都没有「已安装 / 安装失败 / 已取消」');
}

export async function openMarket(probe, cdp) {
  const opened = await click(probe, cdp, marketOpenTexts, 3000);
  if (opened === 'missing') await fail(probe, cdp, '打开市场页没找到入口', await bodyOf(probe, cdp));
  await waitForBody(probe, cdp,
    /装在这台机器上|Installed on this machine|Discover/u,
    MARKET_WAIT_MS,
    'market-page',
  );
  await waitForBody(probe, cdp, /已安装模块|Installed modules/u, MARKET_WAIT_MS, 'market-sections');
  probe.mark('market-open');
}

export async function openInstalledTab(probe, cdp) {
  const tabs = marketInstalledTexts;
  const until = Date.now() + probe.remaining('切到已安装', 30_000);
  while (Date.now() < until) {
    const hit = await click(probe, cdp, tabs, 800);
    if (hit !== 'missing') return;
    await sleep(1000);
  }
  probe.log('没找到「已安装」页签：接着按原样点「添加模块」（老版本没有页签）');
}

export async function alertTextOf(cdp) {
  const result = await cdp.send('Runtime.evaluate', {
    expression: `(() => {
  const field = document.querySelector(${JSON.stringify(SPEC_FIELD_SELECTOR)});
  if (field === null) return '';
  const node = ${dialogScope()}.querySelector('[role="alert"]');
  return (node?.textContent ?? '').trim();
})()`,
    returnByValue: true,
  });
  return result.result?.value ?? '';
}

export async function domSnapshot(cdp) {
  const result = await cdp.send('Runtime.evaluate', {
    expression: `(() => {
  const all = [...document.querySelectorAll('button, [role="button"], [role="tab"], [role="dialog"], [aria-modal="true"], input, [role="tabpanel"]')];
  return JSON.stringify({
    marketRoot: [...document.querySelectorAll('[id^="workbench-market"]')].map((node) => ({ id: node.id, hidden: node.hidden === true })),
    dialogs: document.querySelectorAll('[role="dialog"], [aria-modal="true"], dialog[open]').length,
    nodes: all.slice(0, 120).map((node) => ({
      tag: node.tagName,
      text: (node.innerText ?? '').trim().slice(0, 40),
      aria: node.getAttribute('aria-label'),
      role: node.getAttribute('role'),
      id: node.id || null,
      hidden: node.hidden === true,
      selected: node.getAttribute('aria-selected'),
      disabled: node.disabled === true || node.getAttribute('aria-disabled') === 'true',
      inPanel: node.closest('[id^="workbench-market"]') !== null,
    })),
  });
})()`,
    returnByValue: true,
  });
  return String(result.result?.value ?? '');
}

export async function waitForAddDialog(probe, cdp) {
  const until = Date.now() + probe.remaining('等添加模块浮层', MODULE_WAIT_MS);
  let last = '';
  while (Date.now() < until) {
    const state = await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const dialog = ${dialogScope()};
        const field = document.querySelector(${JSON.stringify(SPEC_FIELD_SELECTOR)});
        const buttons = [...dialog.querySelectorAll('button')].map((node) => (node.innerText ?? '').trim() || (node.getAttribute('aria-label') ?? '').trim()).filter((one) => one !== '');
        return JSON.stringify({ field: field !== null, buttons });
      })()`,
      returnByValue: true,
    });
    last = state.result?.value ?? '';
    probe.log(`add-plugin dialog wait: ${last}`);
    if (last.includes('"field":true')) return;
    await sleep(1500);
  }
  probe.writeText(`${probe.prefix}-add-plugin-dom.json`, `${await domSnapshot(cdp)}\n`);
  await fail(probe, cdp,
    `添加模块浮层没出来（等不到 ${SPEC_FIELD_SELECTOR}，浮层选择器 ${DIALOG_SELECTOR}；最后看到 ${last}）`,
    await bodyOf(probe, cdp),
  );
}

export async function fillAddSpec(probe, cdp, spec) {
  const focused = await cdp.send('Runtime.evaluate', {
    expression: `(() => { const field = document.querySelector(${JSON.stringify(SPEC_FIELD_SELECTOR)}); if (field === null) return 'missing'; field.focus(); return field.value; })()`,
    returnByValue: true,
  });
  probe.log(`add-plugin spec field: ${JSON.stringify(focused.result?.value)}`);
  if (focused.result?.value === 'missing') {
    await fail(probe, cdp, `添加模块浮层里没有包名输入框 ${SPEC_FIELD_SELECTOR}`, await bodyOf(probe, cdp));
  }
  await cdp.send('Input.insertText', { text: spec });
  await sleep(500);
  const filled = await cdp.send('Runtime.evaluate', {
    expression: `document.querySelector(${JSON.stringify(SPEC_FIELD_SELECTOR)})?.value ?? ''`,
    returnByValue: true,
  });
  const value = filled.result?.value ?? '';
  probe.log(`add-plugin filled: ${JSON.stringify(value)}`);
  if (value !== spec) {
    await fail(probe, cdp,
      `包名没填进去（字段读到 ${JSON.stringify(value)}，要填 ${JSON.stringify(spec)}）`,
      await bodyOf(probe, cdp),
    );
  }
}

export async function waitForPluginPreview(probe, cdp) {
  const until = Date.now() + probe.remaining('等插件预检预览', MODULE_WAIT_MS);
  let body = '';
  while (Date.now() < until) {
    body = await bodyOf(probe, cdp);
    const alert = await alertTextOf(cdp);
    probe.log(`plugin preview wait: ${alert === '' ? '' : `ALERT ${alert} :: `}${tailBody(body, 200)}`);
    if (pluginPreviewRe.test(body)) return { kind: 'preview', body, alert: '' };
    if (alert !== '') {
      if (inspectTimeoutTexts.some((text) => alert.includes(text))) return { kind: 'timeout', body, alert };
      probe.writeText(`${probe.prefix}-add-plugin-body.txt`, body);
      await fail(probe, cdp, `插件预检没通过：${alert}`, body);
    }
    await sleep(POLL_MS);
  }
  probe.writeText(`${probe.prefix}-add-plugin-body.txt`, body);
  await fail(probe, cdp, '预检之后没出现插件预览（等不到插件预览/插件名那两行）', body);
}
