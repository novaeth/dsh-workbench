import { systemTimers } from '../../packages/shared/src/lib/timers.ts';
import { bodyOf, capture, connectCdp } from './cdp-session.mjs';
import { activatePage, fail } from './probe-actions.mjs';
import { parseProbeConfig } from './probe-config.mjs';
import { CDP_WAIT_MS, PAGE_WAIT_MS, createProbeContext, sleep } from './probe-context.mjs';
import { addPluginViaMarket } from './flows/add-plugin.mjs';
import { disableWorkbenchViaPluginPage } from './flows/disable.mjs';
import { verifyDiyDefault } from './flows/diy.mjs';
import { installFromPluginPage, smokeMarket } from './flows/install.mjs';
import { verifyOfficialBoot } from './flows/official.mjs';
import { waitForGateAndReady } from './flows/ready.mjs';
import { smokeSelfUpdate } from './flows/self-update.mjs';
import { verifyFeatures, writeInstallState } from './flows/verify.mjs';

async function fetchJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  return response.json();
}

async function waitForCdp(probe) {
  const until = Date.now() + probe.remaining('等桌面调试端口', CDP_WAIT_MS);
  let last = '';
  while (Date.now() < until) {
    try {
      const version = await fetchJson(`http://127.0.0.1:${probe.port}/json/version`);
      probe.mark('cdp-ready');
      probe.log(`桌面端点就绪：${version.Browser ?? 'unknown'}`);
      return;
    } catch (error) {
      last = String(error?.message ?? error);
      await sleep(1000);
    }
  }
  throw new Error(`桌面在预算内没开调试端口 ${probe.port}：${last}`);
}

async function pagesOf(probe) {
  const response = await fetch(`http://127.0.0.1:${probe.port}/json`, { signal: AbortSignal.timeout(5000) });
  return response.json();
}

function isAppPage(probe, page) {
  if (page.type !== 'page') return false;
  if (page.url.startsWith('dsh-app://')) return true;
  return probe.allowHttpPage && /^https?:/u.test(page.url);
}

function isWelcomePage(page) {
  return page.type === 'page' && page.url.includes('welcome.html');
}

async function waitForPages(probe) {
  const until = Date.now() + probe.remaining('等桌面页面', PAGE_WAIT_MS);
  let pages;
  while (Date.now() < until) {
    pages = await pagesOf(probe).catch(() => []);
    probe.log(`pages: ${pages.map((page) => page.url).join(' | ') || '空'}`);
    if (pages.some(isWelcomePage) || pages.some((page) => isAppPage(probe, page))) return pages;
    await sleep(1000);
  }
  throw new Error(`桌面页面没出现（预算 ${PAGE_WAIT_MS}ms）`);
}

async function finishProbeMode(probe, cdp, run, extra) {
  await run(probe, cdp);
  probe.summary('passed', extra);
  cdp.close();
  systemTimers.setTimeout(() => process.exit(0), 300);
}

async function runProbe(probe) {
  await waitForCdp(probe);
  let pages = await waitForPages(probe);

  const welcome = pages.find(isWelcomePage);
  if (welcome !== undefined) {
    const welcomeCdp = await connectCdp(welcome.webSocketDebuggerUrl);
    const skipped = await welcomeCdp.send('Runtime.evaluate', {
      expression: `(() => {
        document.querySelector('#api-key')?.click();
        systemTimers.setTimeout(() => document.querySelector('#skip-key')?.click(), 700);
        return 'scheduled';
      })()`,
      returnByValue: true,
    });
    probe.log(`welcome skip: ${skipped.result?.value ?? 'unknown'}`);
    welcomeCdp.close();
    probe.mark('welcome-skip');
    const until = Date.now() + probe.remaining('等主窗口', PAGE_WAIT_MS);
    while (Date.now() < until && !pages.some((page) => isAppPage(probe, page))) {
      await sleep(1000);
      pages = await pagesOf(probe).catch(() => []);
    }
  }

  const target = pages.find((page) => isAppPage(probe, page)) ?? pages.find((page) => page.type === 'page' && !page.url.startsWith('devtools://'));
  if (target === undefined) throw new Error('no page target');
  probe.mark('app-page');
  probe.log(`target: ${target.url}`);

  const cdp = await connectCdp(target.webSocketDebuggerUrl);
  probe.state.activeCdp = cdp;
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  probe.mark('cdp-connected');
  await activatePage(probe, cdp);

  if (probe.disableWorkbenchFlow) {
    await finishProbeMode(probe, cdp, disableWorkbenchViaPluginPage, { disabled: true });
    return;
  }
  if (probe.expectOfficialBoot) {
    await finishProbeMode(probe, cdp, verifyOfficialBoot, { official: true });
    return;
  }
  if (probe.installViaUi) await installFromPluginPage(probe, cdp);
  const snapshot = await waitForGateAndReady(probe, cdp);
  if (probe.expectDiyDefault) await verifyDiyDefault(probe, cdp, snapshot);
  if (probe.verifyOnly) await writeInstallState(probe, 'after-restart');
  if (probe.addPluginFlagged && probe.addPluginSpec === '') {
    await fail(
      probe,
      cdp,
      '--add-plugin 传了但包名是空的（flag 和 DESKTOP_SMOKE_PLUGIN 都没给出 spec，拒绝静默跳过）',
      await bodyOf(probe, cdp),
      snapshot,
    );
  }

  const result =
    probe.addPluginSpec !== ''
      ? await addPluginViaMarket(probe, cdp, probe.addPluginSpec)
      : probe.selfUpdateFlow
        ? await smokeSelfUpdate(probe, cdp)
        : probe.verifyOnly
          ? await verifyFeatures(probe, cdp)
          : probe.installViaUi
            ? await smokeMarket(probe, cdp)
            : { skipped: true };
  if (probe.addPluginSpec !== '' && (result.preview !== true || result.installed !== true)) {
    await fail(probe, cdp, '添加模块流程没走完（预览或结果屏没出现）', await bodyOf(probe, cdp), snapshot);
  }
  if (probe.selfUpdateFlow && (result.updated !== true || result.ready !== true || result.live !== true)) {
    await fail(probe, cdp, '工作台自更新流程没走完（界面/就绪/记账有一项不对）', await bodyOf(probe, cdp), snapshot);
  }
  if (probe.installViaUi) await writeInstallState(probe, 'after-install');
  if (probe.installViaUi && result.installed === false) {
    await fail(probe, cdp, 'market module install did not finish', await bodyOf(probe, cdp), snapshot);
  }
  probe.writeText(
    `${probe.prefix}-smoke.json`,
    `${JSON.stringify(
      { ...result, phase: snapshot?.phase ?? 'unknown', bridge: probe.stepStatusOf(snapshot, 'bridge') || 'none' },
      null,
      2,
    )}\n`,
  );

  const finalBody = await bodyOf(probe, cdp);
  probe.writeText(`${probe.prefix}-final-body.txt`, finalBody);
  const title = await cdp.send('Runtime.evaluate', { expression: 'document.title', returnByValue: true });
  probe.log(`TITLE: ${title.result?.value ?? ''}`);
  await capture(probe, cdp, probe.shot);
  if (probe.expectWorkbench && !/Workbench (?:panel|board)|工作台(?:面板|看板)/u.test(finalBody)) {
    await fail(probe, cdp, 'workbench panel not found in Desktop renderer', finalBody, snapshot);
  }
  probe.summary('passed', result);
  cdp.close();
  systemTimers.setTimeout(() => process.exit(0), 300);
}

async function main() {
  const probe = createProbeContext(parseProbeConfig());
  const watchdog = systemTimers.setTimeout(() => {
    probe.log('FATAL 整轮 deadline 到了，强制退出');
    probe.summary('failed', { reason: 'deadline' });
    process.exit(1);
  }, Math.max(1000, probe.deadlineAt - Date.now()));
  systemTimers.unref?.(watchdog);
  try {
    await runProbe(probe);
  } catch (error) {
    probe.log(`FATAL ${error?.stack ?? String(error)}`);
    probe.summary('failed', { reason: String(error?.message ?? error) });
    await dumpOnFatal(probe).finally(() => systemTimers.setTimeout(() => process.exit(1), 300));
  }
}

async function dumpOnFatal(probe) {
  if (probe.state.activeCdp === null) return;
  try {
    probe.writeText(`${probe.prefix}-fatal-body.txt`, await bodyOf(probe, probe.state.activeCdp));
  } catch {
    return;
  }
  try {
    await capture(probe, probe.state.activeCdp, `${probe.prefix}-fatal.png`);
  } catch {
    return;
  }
}

void main();
