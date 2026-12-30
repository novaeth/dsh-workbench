import { log, mark, prefix, remaining, sleep, writeText, PAGE_WAIT_MS, POLL_MS } from '../probe-context.mjs';
import { bodyOf } from '../cdp-session.mjs';
import { click, fail, useDesktopViewport, waitForBody } from '../probe-actions.mjs';

export async function workbenchSwitchStateOf(cdp) {
  const result = await cdp.send('Runtime.evaluate', {
    expression: `(() => {
      const toggle = [...document.querySelectorAll('[role="switch"]')].find((node) =>
        (node.getAttribute('aria-label') ?? '').includes('@dsh-workbench/core'));
      return toggle === undefined ? 'missing' : (toggle.getAttribute('aria-checked') ?? '');
    })()`,
    returnByValue: true,
  });
  return String(result.result?.value ?? '');
}

export async function enterWorkbenchIfGated(cdp) {
  const until = Date.now() + remaining('等体检或工作台', 60_000);
  while (Date.now() < until) {
    const body = await bodyOf(cdp);
    const continueText = ['Enter the workbench anyway', 'Enter the workbench first', '仍然进入工作台', '先进入工作台'].find((text) => body.includes(text));
    if (continueText !== undefined) {
      await click(cdp, [continueText], 3000);
      await sleep(1500);
      continue;
    }
    if (/Plugins|插件/u.test(body) || !/Preparing the workbench|准备工作台|Check the environment|检查运行环境/u.test(body)) {
      return;
    }
    await sleep(1000);
  }
}

export async function disableWorkbenchViaPluginPage(cdp) {
  await useDesktopViewport(cdp);
  await enterWorkbenchIfGated(cdp);
  await click(cdp, ['展开侧边栏', 'Expand sidebar'], 800);
  const entryUntil = Date.now() + remaining('等插件入口', PAGE_WAIT_MS);
  let opened = 'missing';
  while (Date.now() < entryUntil) {
    opened = await click(cdp, ['插件', 'Plugins'], 1200);
    if (opened !== 'missing') break;
    await sleep(1000);
  }
  if (opened === 'missing') await fail(cdp, '侧栏找不到「插件」入口', await bodyOf(cdp));
  await waitForBody(cdp, /Add plugin|添加插件|Loading plugins/u, 60_000, 'plugins-page');

  let before = 'missing';
  let entered = false;
  const switchUntil = Date.now() + remaining('等工作台开关', 60_000);
  while (Date.now() < switchUntil) {
    before = await workbenchSwitchStateOf(cdp);
    if (before !== 'missing') break;
    if (!entered) entered = (await click(cdp, ['@dsh-workbench/core'], 1000)) !== 'missing';
    await sleep(1000);
  }
  log(`workbench switch before: ${before}`);
  if (before !== 'true') {
    await fail(cdp, `插件页上工作台的开关不是启用状态（读到 ${before}）`, await bodyOf(cdp));
  }
  const clicked = await cdp.send('Runtime.evaluate', {
    expression: `(() => {
      const toggle = [...document.querySelectorAll('[role="switch"]')].find((node) =>
        (node.getAttribute('aria-label') ?? '').includes('@dsh-workbench/core'));
      if (toggle === undefined) return 'missing';
      toggle.click();
      return 'clicked';
    })()`,
    returnByValue: true,
  });
  if (String(clicked.result?.value ?? '') !== 'clicked') {
    await fail(cdp, '工作台开关点不到（插件页上没有 aria-label 含 @dsh-workbench/core 的 switch）', await bodyOf(cdp));
  }
  mark('workbench-disable-clicked');

  const until = Date.now() + remaining('等停用生效', 90_000);
  let state = '';
  while (Date.now() < until) {
    await sleep(1000);
    state = await workbenchSwitchStateOf(cdp);
    log(`workbench switch after: ${state}`);
    if (state === 'false') break;
  }
  if (state !== 'false') {
    await fail(cdp, `点了停用之后开关仍是 ${state}`, await bodyOf(cdp));
  }

  const panelUntil = Date.now() + remaining('等工作台面板消失', 60_000);
  let panel = '';
  while (Date.now() < panelUntil) {
    panel = await bodyOf(cdp);
    if (!/Workbench (?:panel|board)|工作台(?:面板|看板)/u.test(panel)) break;
    await sleep(POLL_MS);
  }
  writeText(`${prefix}-disable.json`, `${JSON.stringify({ before, after: state, panelGone: !/Workbench (?:panel|board)|工作台(?:面板|看板)/u.test(panel) }, null, 2)}\n`);
  if (/Workbench (?:panel|board)|工作台(?:面板|看板)/u.test(panel)) {
    await fail(cdp, '停用后工作台面板还在', panel);
  }
  await sleep(3000);
  mark('workbench-disabled');
}
