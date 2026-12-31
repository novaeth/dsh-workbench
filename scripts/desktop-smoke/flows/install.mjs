import { copyOf } from '../smoke-copy.mjs';
import { sleep, tailBody, INSTALL_WAIT_MS, MARKET_WAIT_MS, MODULE_WAIT_MS, PAGE_WAIT_MS, POLL_MS } from '../probe-context.mjs';
import { bodyOf, capture, preflightOf } from '../cdp-session.mjs';
import { click, clickWaiting, clickLabelPrefix, fail, pressEscape, waitForBody } from '../probe-actions.mjs';
import { addModuleFailedRe, addModuleInstalledRe, marketInstallPrefixes, marketOpenEntryPrefixes } from '../probe-selectors.mjs';
import { addPluginDialog, closeAddModuleDialog, confirmInstall, dialogTextOf, openMarket, waitMarketOutcome } from './market.mjs';

export function parseInputValues(probe, raw) {
  const text = String(raw ?? '[]');
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    probe.log(`额外插件字段读取失败：${String(error)}`);
    return [];
  }
  return Array.isArray(parsed) ? parsed : [];
}

export async function installFromPluginPage(probe, cdp) {
  await waitForBody(probe, cdp, /Plugins|插件/u, PAGE_WAIT_MS, 'app-shell');
  await clickWaiting(probe, cdp, ['Plugins'], 60_000);
  await waitForBody(probe, cdp, /Add plugin|Loading plugins|添加插件/u, 60_000, 'plugins-page');
  probe.writeText(`${probe.prefix}-plugins-body.txt`, await bodyOf(probe, cdp));
  const extra = probe.extraPlugin;
  if (extra !== '') {
    await installExtraFromPluginPage(probe, cdp, extra);
    await waitForBody(probe, cdp, /Add plugin|Loading plugins|添加插件/u, 60_000, 'plugins-page-again');
  }
  await addPluginDialog(probe, cdp);

  const fields = await cdp.send('Runtime.evaluate', {
    expression: `JSON.stringify([...document.querySelectorAll('input, textarea')].map((node, index) => ({ index, tag: node.tagName, type: node.type, placeholder: node.placeholder, aria: node.getAttribute('aria-label'), visible: node.offsetParent !== null })))`,
    returnByValue: true,
  });
  probe.log(`FIELDS: ${fields.result?.value ?? ''}`);

  await cdp.send('Input.insertText', { text: probe.workbenchSpec });
  await sleep(500);
  const filled = await cdp.send('Runtime.evaluate', {
    expression: `document.querySelector('input[aria-label="Package name or address"]')?.value ?? ''`,
    returnByValue: true,
  });
  const filledValue = filled.result?.value ?? '';
  probe.log(`filled: ${JSON.stringify(filledValue)}`);
  if (filledValue !== probe.workbenchSpec) throw new Error(`安装规格没填进去（字段读到 ${JSON.stringify(filledValue)}）`);

  await clickWaiting(probe, cdp, ['Install'], 60_000);
  probe.mark('install-clicked');

  let installBody = '';
  let installText = '';
  let installed = false;
  const installUntil = Date.now() + probe.remaining('等插件安装', INSTALL_WAIT_MS);
  while (Date.now() < installUntil) {
    await sleep(POLL_MS);
    installBody = await bodyOf(probe, cdp);
    installText = await dialogTextOf(cdp);
    if (installText === '') installText = installBody;
    probe.log(`install wait: ${tailBody(installText, 200)}`);
    if (/Installed|Enable now|重启 DSH|restart DSH/u.test(installText)) {
      installed = true;
      break;
    }
    if (/failed|Failed|错误|失败|not found|refused/u.test(installText)) break;
  }
  if (!installed) {
    probe.writeText(`${probe.prefix}-install-body.txt`, installBody);
    await fail(probe, cdp, 'workbench plugin install did not finish', installBody, await preflightOf(probe, cdp));
  }
  probe.mark('installed');
  if (/Enable now/u.test(installText)) await click(probe, cdp, ['Enable now']);
  await pressEscape(cdp);
  await sleep(3000);
}

export async function installExtraFromPluginPage(probe, cdp, spec) {
  probe.log(`额外插件：${spec}`);
  await waitForBody(probe, cdp, /Add plugin|Loading plugins|添加插件/u, 60_000, 'plugins-page-extra');
  await addPluginDialog(probe, cdp);
  await cdp.send('Runtime.evaluate', {
    expression: `(() => {
      const field = document.querySelector('input[aria-label="Package name or address"]');
      if (field === null) return 'no-field';
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(field, ${JSON.stringify(spec)});
      field.dispatchEvent(new Event('input', { bubbles: true }));
      return field.value;
    })()`,
    returnByValue: true,
  });
  await sleep(500);
  let filledValue = '';
  for (let attempt = 0; attempt < 20 && filledValue !== spec; attempt += 1) {
    await sleep(300);
    const fieldState = await cdp.send('Runtime.evaluate', {
      expression: `JSON.stringify([...document.querySelectorAll('input')].map((node) => ({ aria: node.getAttribute('aria-label'), value: node.value })))`,
      returnByValue: true,
    });
    const values = parseInputValues(probe, fieldState.result?.value);
    const match = values.find((one) => one.value === spec);
    filledValue = match === undefined ? '' : String(match.value);
  }
  const filled = { result: { value: filledValue } };
  if ((filled.result?.value ?? '') !== spec) {
    const dump = await cdp.send('Runtime.evaluate', {
      expression: `JSON.stringify({ inputs: [...document.querySelectorAll('input')].map((node) => ({ aria: node.getAttribute('aria-label'), placeholder: node.placeholder, value: node.value, visible: node.offsetParent !== null })), dialogs: document.querySelectorAll('[role="dialog"], [aria-modal="true"]').length })`,
      returnByValue: true,
    });
    probe.log(`额外插件字段诊断：${dump.result?.value ?? ''}`);
    probe.writeText(`${probe.prefix}-extra-plugin-field.txt`, await bodyOf(probe, cdp));
    await capture(probe, cdp, `${probe.prefix}-extra-plugin-field.png`);
    await fail(probe, cdp, `额外插件规格没填进去：${JSON.stringify(filled.result?.value ?? '')}`, await bodyOf(probe, cdp), await preflightOf(probe, cdp));
  }
  await clickWaiting(probe, cdp, ['Install'], 60_000);
  let body = '';
  let text;
  const until = Date.now() + probe.remaining('等额外插件安装', INSTALL_WAIT_MS);
  while (Date.now() < until) {
    await sleep(POLL_MS);
    body = await bodyOf(probe, cdp);
    text = await dialogTextOf(cdp);
    if (text === '') text = body;
    probe.log(`extra install wait: ${tailBody(text, 200)}`);
    if (/Installed|Enable now|重启 DSH|restart DSH/u.test(text)) {
      probe.log('额外插件：已安装');
      if (/Enable now|启用/u.test(text)) {
        await click(probe, cdp, ['Enable now', '启用']);
        probe.log('额外插件：已点启用');
        await sleep(3000);
        await pressEscape(cdp);
        await sleep(2000);
        return;
      }
      const done = await click(probe, cdp, ['Done', '完成'], 1200, 'dialog');
      probe.log(`额外插件：已点 ${JSON.stringify(done)}`);
      if (done === 'missing') await pressEscape(cdp);
      await sleep(2000);
      return;
    }
    if (/failed|Failed|错误|失败|not found|refused/u.test(text)) break;
  }
  probe.writeText(`${probe.prefix}-extra-plugin-body.txt`, body);
  await fail(probe, cdp, '额外插件没装上', body, await preflightOf(probe, cdp));
}

export async function smokeMarket(probe, cdp) {
  const result = { market: probe.marketSource, module: probe.moduleName, listed: false, installed: false, restartHint: false };
  await openMarket(probe, cdp);
  await click(probe, cdp, copyOf('panels.tab.discover'), 2000);

  let body = await bodyOf(probe, cdp);
  if (!/dsh-workbench-market|github\.com/u.test(body)) {
    const add = await click(probe, cdp,
      ['Add module source', '添加模块来源', 'Add index source', 'Manage index sources…', '管理索引源…'],
      1500,
    );
    if (add === 'missing') await fail(probe, cdp, '发现页上没有添加索引源的入口', body);
    const focused = await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const labels = ['Index URL', '索引 URL'];
        const byLabel = [...document.querySelectorAll('input[aria-label]')].find((node) =>
          labels.includes(node.getAttribute('aria-label') ?? ''));
        const field = byLabel ?? document.querySelector('[role="dialog"] input, [data-modal-autofocus]');
        if (field === null || field === undefined) return 'missing';
        field.focus();
        return field.value;
      })()`,
      returnByValue: true,
    });
    probe.log(`source field: ${JSON.stringify(focused.result?.value)}`);
    if (focused.result?.value === 'missing') {
      probe.writeText(`${probe.prefix}-market-dialog-body.txt`, await bodyOf(probe, cdp));
      await fail(probe, cdp, '索引源弹窗里没有 Index URL 输入框', await bodyOf(probe, cdp));
    }
    await cdp.send('Input.insertText', { text: probe.marketSource });
    await sleep(300);
    await click(probe, cdp, copyOf('panels.discover.addSource'), 3000, 'dialog');
    probe.mark('market-source-added');
    await pressEscape(cdp);
    await sleep(2000);
  }

  body = await waitForBody(probe, cdp, /module-hello|Sample module/u, MARKET_WAIT_MS, 'market-listing');
  result.listed = true;
  probe.mark('market-listed');
  probe.writeText(`${probe.prefix}-market-body.txt`, body);

  const entryRoot = `[...document.querySelectorAll('[data-market-entry]')].find((node) => node.getAttribute('data-market-entry') === ${JSON.stringify(probe.moduleName)})`;
  const detailRoot = `[...document.querySelectorAll('[data-market-detail]')].find((node) => node.getAttribute('data-market-detail') === ${JSON.stringify(probe.moduleName)})`;
  let installClicked = await clickLabelPrefix(cdp, marketInstallPrefixes, entryRoot);
  probe.log(`STEP row install: ${JSON.stringify(installClicked)}`);
  if (installClicked === 'missing') {
    const opened = await clickLabelPrefix(cdp, marketOpenEntryPrefixes, entryRoot);
    probe.log(`STEP open entry: ${JSON.stringify(opened)}`);
    if (opened === 'missing') {
      await fail(probe, cdp, '市场条目上既没有安装按钮，也没有打开详情的入口', body);
    }
    const until = Date.now() + probe.remaining('等市场版本列表里的安装按钮', 30_000);
    while (Date.now() < until) {
      await sleep(500);
      installClicked = await clickLabelPrefix(cdp, marketInstallPrefixes, detailRoot);
      if (installClicked !== 'missing') break;
    }
    probe.log(`STEP version install: ${JSON.stringify(installClicked)}`);
    if (installClicked === 'missing') {
      const detailBody = await bodyOf(probe, cdp);
      probe.writeText(`${probe.prefix}-market-detail-body.txt`, detailBody);
      await fail(probe, cdp, '市场条目的版本列表里也没有安装按钮', detailBody);
    }
  }
  const confirmed = await confirmInstall(probe, cdp);
  if (!confirmed) {
    probe.writeText(`${probe.prefix}-market-confirm-body.txt`, await bodyOf(probe, cdp));
    await fail(probe, cdp, '安装确认弹窗里没有 Install 按钮', await bodyOf(probe, cdp));
  }
  probe.mark('market-install-clicked');

  const doneBody = await waitMarketOutcome(probe, cdp, MODULE_WAIT_MS);
  if (addModuleFailedRe.test(doneBody)) {
    await fail(probe, cdp, '模块安装失败（结果是失败或取消）', doneBody);
  }
  result.installed = addModuleInstalledRe.test(doneBody) || /Installed:|restart once/u.test(doneBody);
  result.restartHint = /restart/u.test(doneBody);
  probe.log(`market-install 结果：${JSON.stringify({ installed: result.installed, restart: result.restartHint })}`);
  probe.log(`关闭浮层：${await closeAddModuleDialog(cdp)}`);
  await sleep(1500);
  probe.writeText(`${probe.prefix}-market-installed.txt`, await bodyOf(probe, cdp));
  probe.mark('market-installed');
  return result;
}
