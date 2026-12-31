import { sleep, tailBody, checkStateTexts, checkUpdatesTexts, selfUpdateFailedRe, selfUpdateReadyRe, workbenchRowScope, workbenchTitles, workbenchUpdateTexts, INSTALL_WAIT_MS, POLL_MS, UPDATE_ROW_WAIT_MS } from '../probe-context.mjs';
import { bodyOf } from '../cdp-session.mjs';
import { click, clickStep, fail } from '../probe-actions.mjs';
import { openMarket } from './market.mjs';
import { workbenchVersionOf } from './verify.mjs';

export async function workbenchRowOf(probe, cdp) {
  const result = await cdp.send('Runtime.evaluate', {
    expression: `(() => {
  const row = ${workbenchRowScope()};
  if (row === null) return JSON.stringify({ found: false });
  const buttons = [...row.querySelectorAll('button, a, [role="button"]')].map((node) => ({
    text: (node.innerText ?? '').trim(),
    label: (node.getAttribute('aria-label') ?? '').trim(),
    disabled: node.disabled === true || node.getAttribute('aria-disabled') === 'true',
  }));
  return JSON.stringify({ found: true, text: (row.innerText ?? '').slice(0, 500), buttons, html: row.outerHTML.slice(0, 4000) });
})()`,
    returnByValue: true,
  });
  try {
    return JSON.parse(result.result?.value ?? '{"found":false}');
  } catch (error) {
    probe.log(`工作台那一行读不出来：${String(error?.message ?? error)}`);
    return { found: false };
  }
}

export function buttonTextsOf(row) {
  const buttons = Array.isArray(row?.buttons) ? row.buttons : [];
  return buttons.flatMap((one) => [one.text, one.label]).filter((one) => one !== '');
}

export function updateButtonOf(row) {
  const buttons = Array.isArray(row?.buttons) ? row.buttons : [];
  return buttons.find((one) => workbenchUpdateTexts.includes(one.text) || workbenchUpdateTexts.includes(one.label));
}

export async function checkStateOf(cdp) {
  const result = await cdp.send('Runtime.evaluate', {
    expression: `(() => {
  const text = document.body.innerText || '';
  const flags = ${JSON.stringify(checkStateTexts)};
  const seen = flags.filter(([, copies]) => copies.some((one) => text.includes(one))).map(([name]) => name);
  return 'check=' + (seen.join(',') || 'none');
})()`,
    returnByValue: true,
  });
  return result.result?.value ?? '';
}

export async function smokeSelfUpdate(probe, cdp) {
  const result = { updated: false, ready: false, live: false, to: '' };
  await openMarket(probe, cdp);
  probe.writeText(`${probe.prefix}-body.txt`, await bodyOf(probe, cdp));
  const kicked = await clickStep(probe, cdp, checkUpdatesTexts, 180_000, 'document', '点检查更新');
  probe.log(`self-update check: ${JSON.stringify(kicked)} ${await checkStateOf(cdp)}`);
  const rowUntil = Date.now() + probe.remaining('等工作台那一行的「更新」钮', UPDATE_ROW_WAIT_MS);
  let row = await workbenchRowOf(probe, cdp);
  let updateButton = updateButtonOf(row);
  let nextKick = Date.now() + 20_000;
  while (updateButton === undefined && Date.now() < rowUntil) {
    probe.log(
      `self-update row wait: found=${String(row.found)} buttons=${JSON.stringify(buttonTextsOf(row))} ${await checkStateOf(cdp)}`,
    );
    await sleep(POLL_MS);
    row = await workbenchRowOf(probe, cdp);
    updateButton = updateButtonOf(row);
    if (updateButton === undefined && Date.now() >= nextKick) {
      const again = await click(probe, cdp, checkUpdatesTexts, 1200);
      probe.log(`self-update recheck: ${JSON.stringify(again)} ${await checkStateOf(cdp)}`);
      nextKick = Date.now() + 20_000;
    }
  }
  probe.log(`STEP workbench row: found=${String(row.found)} buttons=${JSON.stringify(buttonTextsOf(row))}`);
  probe.writeText(`${probe.prefix}-row.json`, `${JSON.stringify(row, null, 2)}\n`);
  if (row.found !== true) {
    await fail(probe, cdp, '市场页上找不到工作台那一行（按标题「工作台」/「Workbench」定位）', await bodyOf(probe, cdp));
  }
  if (updateButton === undefined) {
    await fail(probe, cdp, '工作台那一行没有「更新」钮（盘上/源上版本没读到？）', await bodyOf(probe, cdp));
  }
  const before = await workbenchVersionOf(probe, cdp);
  probe.writeText(`${probe.prefix}-before.json`, `${JSON.stringify(before, null, 2)}\n`);
  const beforeWorkbench = before?.workbench ?? null;
  const markerFrom = typeof before?.selfUpdate?.from === 'string' ? before.selfUpdate.from : '';
  const from = typeof beforeWorkbench?.installed === 'string' ? beforeWorkbench.installed : '';
  const to = typeof beforeWorkbench?.latest === 'string' ? beforeWorkbench.latest : '';
  if (
    beforeWorkbench === null ||
    beforeWorkbench.local === true ||
    from === '' ||
    to === '' ||
    to === from ||
    (markerFrom !== '' && markerFrom !== from)
  ) {
    await fail(probe, cdp,
      `自更新之前版本接口不对：installed=${JSON.stringify(from)} latest=${JSON.stringify(to)} local=${String(beforeWorkbench?.local)} marker.from=${JSON.stringify(markerFrom)}`,
      await bodyOf(probe, cdp),
    );
  }
  const clicked = await click(probe, cdp, workbenchUpdateTexts, 3000, workbenchRowScope());
  if (clicked === 'missing') {
    await fail(probe, cdp, '工作台那一行点不到「更新」钮（可能被 disabled）', await bodyOf(probe, cdp));
  }
  probe.mark('self-update-clicked');

  const aliveExpression = `(async () => {
      const body = document.body.innerText || document.body.textContent || '';
      const titles = ${JSON.stringify(workbenchTitles)};
      const status = await fetch('/workbench/api/module-versions?check=0').then((r) => r.status).catch(() => 0);
      return JSON.stringify({
        visibility: document.visibilityState,
        row: titles.some((title) => body.includes(title)),
        panel: /Workbench (?:panel|board)|工作台(?:面板|看板)/u.test(body),
        status,
      });
    })()`;
  const aliveUntil = Date.now() + 90_000;
  let aliveState = {};
  let live = false;
  while (Date.now() < aliveUntil) {
    const alive = await cdp.send('Runtime.evaluate', {
      expression: aliveExpression,
      awaitPromise: true,
      returnByValue: true,
    });
    try {
      aliveState = JSON.parse(alive.result?.value ?? '{}');
    } catch (error) {
      probe.log(`自更新存活状态读不出来：${String(error?.message ?? error)}`);
      aliveState = {};
    }
    if (aliveState.row === true && aliveState.status === 200) {
      live = true;
      break;
    }
    probe.log(
      `self-update alive wait: visibility=${String(aliveState.visibility)} 市场行=${String(aliveState.row)} 版本接口=${String(aliveState.status)}`,
    );
    await sleep(POLL_MS);
  }
  probe.writeText(`${probe.prefix}-alive.txt`, `${JSON.stringify(aliveState, null, 2)}\n`);
  result.live = live;
  if (live !== true) {
    await fail(probe, cdp,
      `点了更新之后界面没回来：visibility=${String(aliveState.visibility)} 市场行=${String(aliveState.row)} 版本接口=${String(aliveState.status)}`,
      await bodyOf(probe, cdp),
    );
  }

  const readyUntil = Date.now() + probe.remaining('等工作台自更新就绪', INSTALL_WAIT_MS);
  let readyBody = '';
  let body = '';
  while (Date.now() < readyUntil) {
    body = await bodyOf(probe, cdp);
    probe.log(`self-update wait: ${tailBody(body, 220)}`);
    if (selfUpdateFailedRe.test(body)) {
      probe.writeText(`${probe.prefix}-failed-body.txt`, body);
      await fail(probe, cdp, '自更新报失败或回滚（界面出现失败/回滚文案）', body);
    }
    if (selfUpdateReadyRe.test(body)) {
      readyBody = body;
      break;
    }
    await sleep(POLL_MS);
  }
  if (readyBody === '') {
    await fail(probe, cdp,
      `自更新没在预算内就绪（等不到「新版本已就绪，重启后生效」）：${tailBody(body, 200)}`,
      body,
    );
  }
  probe.writeText(`${probe.prefix}-ready.txt`, readyBody);
  probe.mark('self-update-ready');

  const afterRow = await workbenchRowOf(probe, cdp);
  probe.writeText(`${probe.prefix}-row-after.json`, `${JSON.stringify(afterRow, null, 2)}\n`);

  const after = await workbenchVersionOf(probe, cdp, false);
  const afterWorkbench = after?.workbench ?? null;
  const installedAfter = typeof afterWorkbench?.installed === 'string' ? afterWorkbench.installed : '';
  const runningAfter = typeof afterWorkbench?.running === 'string' ? afterWorkbench.running : '';
  probe.writeText(
    `${probe.prefix}-ready.json`,
    `${JSON.stringify({ from, to, installed: installedAfter, running: runningAfter, local: afterWorkbench?.local === true }, null, 2)}\n`,
  );
  if (installedAfter !== to) {
    await fail(probe, cdp,
      `盘上没换成新版：接口 installed=${JSON.stringify(installedAfter)}，期望 ${JSON.stringify(to)}`,
      await bodyOf(probe, cdp),
    );
  }
  if (runningAfter !== from) {
    await fail(probe, cdp,
      `不重启时跑的应该还是旧版：接口 running=${JSON.stringify(runningAfter)}，期望 ${JSON.stringify(from)}`,
      await bodyOf(probe, cdp),
    );
  }
  result.updated = true;
  result.ready = true;
  result.to = to;
  probe.mark('self-update-verified');
  return result;
}
