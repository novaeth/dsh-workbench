import { log, mark, prefix, writeText, INSTALL_WAIT_MS } from '../probe-context.mjs';
import { clickStep, fail } from '../probe-actions.mjs';
import { ADD_INSPECT_ATTEMPTS, addCloseTexts, addOpenTexts, addRunTexts, pluginInstalledRe } from '../probe-selectors.mjs';
import { fillAddSpec, openInstalledTab, openMarket, waitForAddDialog, waitForPluginPreview } from './market.mjs';
import { waitForBody } from '../probe-actions.mjs';

export async function addPluginViaMarket(cdp, spec) {
  const result = { spec, preview: false, installed: false, market: false };
  await openMarket(cdp);
  result.market = true;
  mark('add-plugin-market');
  await openInstalledTab(cdp);
  await clickStep(cdp, addOpenTexts, 60_000, 'document', '点开添加模块');
  await waitForAddDialog(cdp);
  await fillAddSpec(cdp, spec);
  let previewBody;
  for (let attempt = 1; ; attempt += 1) {
    await clickStep(cdp, addRunTexts, 30_000, 'dialog', '点预检');
    mark('plugin-check-clicked');
    const preview = await waitForPluginPreview(cdp);
    if (preview.kind === 'preview') {
      previewBody = preview.body;
      break;
    }
    if (attempt >= ADD_INSPECT_ATTEMPTS) {
      writeText(`${prefix}-add-plugin-body.txt`, preview.body);
      await fail(cdp, `插件预检没通过：${preview.alert}`, preview.body);
    }
    log(`插件预检超时，关掉重开再预检（第 ${attempt + 1} 次）：${preview.alert}`);
    await clickStep(cdp, addCloseTexts, 20_000, 'dialog', '关掉添加模块');
    await clickStep(cdp, addOpenTexts, 60_000, 'document', '再点开添加模块');
    await waitForAddDialog(cdp);
    await fillAddSpec(cdp, spec);
  }
  result.preview = true;
  mark('plugin-preview');
  writeText(`${prefix}-add-plugin-preview-body.txt`, previewBody);
  await clickStep(cdp, addRunTexts, 30_000, 'dialog', '点安装');
  mark('plugin-install-clicked');
  const doneBody = await waitForBody(
    cdp,
    /装上了：|Installed:|模块安装失败|Module install failed|已取消|Cancelled/u,
    INSTALL_WAIT_MS,
    'plugin-installed',
  );
  if (!pluginInstalledRe.test(doneBody)) {
    writeText(`${prefix}-add-plugin-body.txt`, doneBody);
    await fail(cdp, '安装结果不是「装上了」那一行（失败或被取消）', doneBody);
  }
  result.installed = true;
  mark('plugin-installed');
  writeText(`${prefix}-add-plugin-body.txt`, doneBody);
  writeText(`${prefix}-add-plugin.json`, `${JSON.stringify(result, null, 2)}\n`);
  return result;
}
