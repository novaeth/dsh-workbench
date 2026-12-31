import { INSTALL_WAIT_MS } from '../probe-context.mjs';
import { clickStep, fail } from '../probe-actions.mjs';
import { ADD_INSPECT_ATTEMPTS, addCloseTexts, addOpenTexts, addRunTexts, pluginInstalledRe } from '../probe-selectors.mjs';
import { fillAddSpec, openInstalledTab, openMarket, waitForAddDialog, waitForPluginPreview } from './market.mjs';
import { waitForBody } from '../probe-actions.mjs';

export async function addPluginViaMarket(probe, cdp, spec) {
  const result = { spec, preview: false, installed: false, market: false };
  await openMarket(probe, cdp);
  result.market = true;
  probe.mark('add-plugin-market');
  await openInstalledTab(probe, cdp);
  await clickStep(probe, cdp, addOpenTexts, 60_000, 'document', '点开添加模块');
  await waitForAddDialog(probe, cdp);
  await fillAddSpec(probe, cdp, spec);
  let previewBody;
  for (let attempt = 1; ; attempt += 1) {
    await clickStep(probe, cdp, addRunTexts, 30_000, 'dialog', '点预检');
    probe.mark('plugin-check-clicked');
    const preview = await waitForPluginPreview(probe, cdp);
    if (preview.kind === 'preview') {
      previewBody = preview.body;
      break;
    }
    if (attempt >= ADD_INSPECT_ATTEMPTS) {
      probe.writeText(`${probe.prefix}-add-plugin-body.txt`, preview.body);
      await fail(probe, cdp, `插件预检没通过：${preview.alert}`, preview.body);
    }
    probe.log(`插件预检超时，关掉重开再预检（第 ${attempt + 1} 次）：${preview.alert}`);
    await clickStep(probe, cdp, addCloseTexts, 20_000, 'dialog', '关掉添加模块');
    await clickStep(probe, cdp, addOpenTexts, 60_000, 'document', '再点开添加模块');
    await waitForAddDialog(probe, cdp);
    await fillAddSpec(probe, cdp, spec);
  }
  result.preview = true;
  probe.mark('plugin-preview');
  probe.writeText(`${probe.prefix}-add-plugin-preview-body.txt`, previewBody);
  await clickStep(probe, cdp, addRunTexts, 30_000, 'dialog', '点安装');
  probe.mark('plugin-install-clicked');
  const doneBody = await waitForBody(probe, cdp,
    /装上了：|Installed:|模块安装失败|Module install failed|已取消|Cancelled/u,
    INSTALL_WAIT_MS,
    'plugin-installed',
  );
  if (!pluginInstalledRe.test(doneBody)) {
    probe.writeText(`${probe.prefix}-add-plugin-body.txt`, doneBody);
    await fail(probe, cdp, '安装结果不是「装上了」那一行（失败或被取消）', doneBody);
  }
  result.installed = true;
  probe.mark('plugin-installed');
  probe.writeText(`${probe.prefix}-add-plugin-body.txt`, doneBody);
  probe.writeText(`${probe.prefix}-add-plugin.json`, `${JSON.stringify(result, null, 2)}\n`);
  return result;
}
