import { execa } from 'execa';
import fs from 'node:fs';
import { delimiter, join } from 'node:path';

import { sleep, tailBody, BRIDGE_RETRY_MS, BRIDGE_WAIT_MS, GATE_WAIT_MS, POLL_MS, READY_WAIT_MS } from '../probe-context.mjs';
import { bodyOf, capture, preflightOf } from '../cdp-session.mjs';
import { click, fail } from '../probe-actions.mjs';

export async function bridgeGate(probe, cdp, snapshot, body, state) {
  const steps = Array.isArray(snapshot?.steps) ? snapshot.steps : [];
  const busy = steps.some((step) => step.status === 'running' || step.status === 'pending');
  if (busy) {
    probe.log(`体检还在跑，先等它：${steps.map((step) => `${step.id}:${step.status ?? '?'}`).join(' · ')}`);
    return false;
  }
  const bridge = probe.stepStatusOf(snapshot, 'bridge');
  if (bridge === '' || bridge === 'ok') return true;
  if (probe.state.browserState === 'pending') await launchSmokeBrowser(probe);
  if (probe.state.browserState === 'missing-env') return true;
  if (!probe.state.extensionConnected) {
    const connected = await waitExtensionConnected(probe);
    if (!connected) {
      await fail(probe, cdp, '浏览器扩展没连上（doctor 一直报 not connected）', body, snapshot);
    }
  }
  if (state.deadline === 0) state.deadline = Date.now() + probe.remaining('等浏览器通道', BRIDGE_WAIT_MS);
  if (Date.now() > state.deadline) {
    await fail(probe, cdp, `浏览器通道没连上（装扩展 + Retry 之后 bridge 还是 ${bridge}）`, body, snapshot);
  }
  if (Date.now() - state.retriedAt >= BRIDGE_RETRY_MS) {
    state.retriedAt = Date.now();
    await click(probe, cdp, ['Retry', '重试'], 1200);
  }
  return false;
}

export async function waitOrContinue(probe, cdp, snapshot, body, state, continueTexts) {
  if (!(await bridgeGate(probe, cdp, snapshot, body, state))) {
    await sleep(POLL_MS);
    return true;
  }
  const text = continueTexts.find((one) => body.includes(one));
  if (text === undefined) return false;
  await click(probe, cdp, [text], 3000);
  return true;
}

export async function hostProbe(probe, cdp) {
  const result = await cdp.send('Runtime.evaluate', {
    expression: `(async () => {
      const statusOf = async (path) => {
        try {
          const r = await fetch(path);
          const body = await r.text();
          return { status: r.status, body: body.slice(0, 400) };
        } catch (error) {
          return { status: 0, body: String(error) };
        }
      };
      const boot = window.__DSH_BOOT__;
      return JSON.stringify({
        href: location.href,
        health: await statusOf('/workbench/api/health'),
        preflight: await statusOf('/workbench/api/preflight'),
        units: await statusOf('/workbench/api/unit-manifests'),
        bootKeys: boot === undefined || boot === null ? null : Object.keys(boot),
        plugins: (boot?.entries ?? boot?.modules ?? boot?.plugins ?? []).slice(0, 20),
        scripts: [...document.querySelectorAll('script')].map((node) => node.src).filter((src) => src !== '').slice(0, 20),
      });
    })()`,
    awaitPromise: true,
    returnByValue: true,
  });
  try {
    return JSON.parse(result.result?.value ?? '{}');
  } catch (error) {
    probe.log(`host probe 读不出来：${String(error?.message ?? error)}`);
    return { raw: String(result.result?.value ?? '') };
  }
}

export async function launchSmokeBrowser(probe) {
  const binary = probe.chromeBinary;
  const extension = probe.chromeExtension;
  if (binary === '' || extension === '') {
    probe.log('浏览器扩展：没给 DESKTOP_SMOKE_CHROME / DESKTOP_SMOKE_EXTENSION，跳过"装扩展再重试"');
    probe.state.browserState = 'missing-env';
    return probe.state.browserState;
  }
  const profile = join(probe.runnerTemp === '' ? probe.outDir : probe.runnerTemp, 'opencli-browser-profile');
  const chromeLog = probe.outPath(`${probe.prefix}-chrome.log`);
  probe.log(`模拟用户装扩展：起浏览器 ${binary}（--load-extension=${extension}，日志 ${chromeLog}）`);
  const fd = fs.openSync(chromeLog, 'a');
  const child = execa(
    binary,
    [
      `--user-data-dir=${profile}`,
      `--load-extension=${extension}`,
      `--disable-extensions-except=${extension}`,
      '--remote-debugging-port=9333',
      '--disable-features=DisableLoadExtensionCommandLineSwitch',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-software-rasterizer',
      '--window-size=1280,900',
      '--no-first-run',
      '--no-default-browser-check',
    ],
    { detached: true, stdio: ['ignore', fd, fd], cleanup: false },
  );
  child.catch((error) => probe.log(`浏览器起不来：${String(error?.message ?? error)}`));
  probe.state.browserState = 'launched';
  probe.mark('browser-launched');
  return probe.state.browserState;
}

export function doctorCommand(probe) {
  if (probe.opencliBin === '') return null;
  return { file: probe.opencliBin, args: ['doctor'] };
}

export async function chromeTargets(probe) {
  try {
    const response = await fetch('http://127.0.0.1:9333/json', { signal: AbortSignal.timeout(3000) });
    const pages = await response.json();
    return pages.map((page) => `${page.type}:${page.url}`).join(' | ');
  } catch (error) {
    probe.log(`读不到浏览器调试端口：${String(error?.message ?? error)}`);
    return `（读不到调试端口）${String(error?.message ?? error)}`;
  }
}

export async function waitExtensionConnected(probe) {
  const until = Date.now() + probe.remaining('等浏览器扩展连上', BRIDGE_WAIT_MS);
  while (Date.now() < until) {
    const text = await doctorText(probe);
    const connected = /"extensionConnected":true/u.test(text) || /\[OK\] Extension:/u.test(text);
    const lines = text
      .split('\n')
      .filter((one) => /Extension:|extensionConnected|Issues:/u.test(one))
      .slice(-3)
      .join(' | ');
    probe.log(`extension wait: ${connected ? 'connected' : 'not-connected'} :: ${lines}`);
    probe.log(`chrome targets: ${await chromeTargets(probe)}`);
    const chromeLog = probe.outPath(`${probe.prefix}-chrome.log`);
    if (!connected && fs.existsSync(chromeLog)) {
      probe.log(`chrome log: ${probe.readTail(chromeLog, 400)}`);
    }
    if (connected) {
      probe.state.extensionConnected = true;
      return true;
    }
    await sleep(3000);
  }
  return false;
}

export async function waitForGateAndReady(probe, cdp) {
  const gateShot = `${probe.prefix}-gate.png`;
  const gateOpenShot = `${probe.prefix}-gate-open.png`;
  const continueTexts = ['Enter workbench anyway', 'Enter the workbench anyway', '仍然进入工作台'];
  let gateCaptured = false;
  let readyBody = '';
  let snapshot;
  const bridgeState = { retriedAt: 0, deadline: 0 };

  const gateUntil = Date.now() + probe.remaining('等体检画面', GATE_WAIT_MS);
  while (Date.now() < gateUntil) {
    const gateBody = await bodyOf(probe, cdp);
    snapshot = await preflightOf(probe, cdp);
    const phase = snapshot?.phase ?? '';
    probe.log(`health wait [${phase}] ${probe.stepStates(snapshot)} :: ${tailBody(gateBody, 220)}`);
    if (phase === 'failed') await fail(probe, cdp, 'preflight failed', gateBody, snapshot);
    if (!gateCaptured && (gateBody.includes('›') || /Check the environment|检查环境/u.test(gateBody))) {
      await capture(probe, cdp, gateShot);
      const opened = await cdp.send('Runtime.evaluate', {
        expression: `(() => { const head = document.querySelector('li[data-expandable="true"] .head'); if (head === null) return false; head.click(); return true; })()`,
        returnByValue: true,
      });
      if (opened.result?.value === true) {
        await sleep(800);
        await capture(probe, cdp, gateOpenShot);
      }
      gateCaptured = true;
      probe.mark('gate-seen');
      probe.writeText(`${probe.prefix}-gate-body.txt`, gateBody);
      probe.writeText(`${probe.prefix}-gate-preflight.json`, `${JSON.stringify(snapshot, null, 2)}\n`);
    }
    if (await waitOrContinue(probe, cdp, snapshot, gateBody, bridgeState, continueTexts)) continue;
    if (!/Preparing the workbench|准备工作台/u.test(gateBody)) break;
    await sleep(POLL_MS);
  }

  const readyUntil = Date.now() + probe.remaining('等体检 ready', READY_WAIT_MS);
  while (Date.now() < readyUntil) {
    readyBody = await bodyOf(probe, cdp);
    snapshot = await preflightOf(probe, cdp);
    const phase = snapshot?.phase ?? '';
    probe.log(`ready wait [${phase}] ${probe.stepStates(snapshot)} :: ${tailBody(readyBody, 220)}`);
    if (phase === 'failed') await fail(probe, cdp, 'preflight failed', readyBody, snapshot);
    if (await waitOrContinue(probe, cdp, snapshot, readyBody, bridgeState, continueTexts)) continue;
    if (phase === 'ready' && !/Preparing the workbench|准备工作台/u.test(readyBody) && /Workbench (?:panel|board)|工作台(?:面板|看板)/u.test(readyBody)) {
      probe.mark('ready');
      return snapshot;
    }
    await sleep(POLL_MS);
  }
  probe.writeText(`${probe.prefix}-not-ready-body.txt`, readyBody);
  probe.writeText(`${probe.prefix}-host-probe.json`, `${JSON.stringify(await hostProbe(probe, cdp), null, 2)}\n`);
  await fail(probe, cdp, 'preflight not ready', readyBody, snapshot);
}

export async function doctorText(probe) {
  const command = doctorCommand(probe);
  if (command === null) return '';
  const path = probe.nodeBin === '' ? probe.envPath : [probe.nodeBin, probe.envPath].filter((one) => one !== '').join(delimiter);
  let result;
  try {
    result = await execa(command.file, command.args, {
      timeout: 60_000,
      reject: false,
      env: { ...process.env, PATH: path ?? '' },
    });
  } catch (error) {
    probe.log(`doctor 跑不起来：${String(error)}`);
    result = { exitCode: null, stdout: '', stderr: String(error), failed: true };
  }
  const text = `${result?.stdout ?? ''}\n${result?.stderr ?? ''}`;
  if (text.trim() === '') {
    probe.log(`doctor 没输出：file=${command.file} args=${JSON.stringify(command.args)} exit=${String(result?.exitCode)}`);
  }
  return text;
}
