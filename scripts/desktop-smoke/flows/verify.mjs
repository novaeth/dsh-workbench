import fs from 'node:fs';
import { join } from 'node:path';

import { copyOf } from '../smoke-copy.mjs';
import { log, mark, prefix, probeState, remaining, sleep, tailBody, writeText, expectedRunningVersion, moduleName, profilePath, MODULE_WAIT_MS, POLL_MS } from '../probe-context.mjs';
import { bodyOf } from '../cdp-session.mjs';
import { click, fail, pressEscape } from '../probe-actions.mjs';

async function workbenchJsonOf(cdp, path) {
  const result = await cdp.send('Runtime.evaluate', {
    expression: `fetch(${JSON.stringify(path)}).then((r) => r.json()).then((value) => JSON.stringify(value)).catch(() => '')`,
    awaitPromise: true,
    returnByValue: true,
  });
  const raw = result.result?.value ?? '';
  try {
    return JSON.parse(raw);
  } catch (error) {
    log(`接口返回不是 JSON：${String(error?.message ?? error)}`);
    return null;
  }
}

export async function unitsOf(cdp) {
  return workbenchJsonOf(cdp, '/workbench/api/unit-manifests');
}

export async function workbenchVersionOf(cdp, check = true) {
  return workbenchJsonOf(cdp, `/workbench/api/module-versions${check ? '' : '?check=0'}`);
}

export async function verifyFeatures(cdp) {
  const startedAt = Date.now();
  let reloaded = false;
  let reloadCard = false;
  let pickAttempts = 0;
  const until = Date.now() + remaining('等模块卡片', MODULE_WAIT_MS);
  let body = '';
  let ids = [];
  let cards = [];
  while (Date.now() < until) {
    body = await bodyOf(cdp);
    const units = await unitsOf(cdp);
    ids = Array.isArray(units?.manifests) ? units.manifests.map((one) => one.id) : [];
    cards = await cardIds(cdp);
    const target = ids.find((id) => id !== 'panels') ?? 'hello';
    log(`verify wait :: host units ${ids.join(',') || '（空）'} :: cards ${cards.join(',') || '（无）'} :: ${tailBody(body, 140)}`);
    if (cards.includes(`wb-card-${target}`) && /hello, workbench/u.test(body)) {
      await writeVerifyEvidence(cdp, body, units);
      if (expectedRunningVersion !== '') {
        const payload = await workbenchVersionOf(cdp, false);
        const running = typeof payload?.workbench?.running === 'string' ? payload.workbench.running : '';
        writeText(`${prefix}-verify-running.json`, `${JSON.stringify(payload, null, 2)}\n`);
        if (running !== expectedRunningVersion) {
          await fail(
            cdp,
            `重启后跑的工作台版本不对：接口 running=${JSON.stringify(running)}，期望 ${JSON.stringify(expectedRunningVersion)}`,
            body,
          );
        }
      }
      mark('module-card');
      return { card: true, units: ids };
    }
    if (pickAttempts < 8 && target !== '') {
      pickAttempts += 1;
      const outcome = await showModuleOnPanel(cdp, target, titlesOfManifests(units));
      await pressEscape(cdp);
      await sleep(1500);
      if (/clicked|already-on/u.test(outcome) || pickAttempts < 3) continue;
      await sleep(3000);
      continue;
    }
    if (!reloaded && Date.now() - startedAt > 25_000) {
      reloaded = true;
      log('面板 25s 没出卡片：重载页面看是不是首屏竞态');
      await cdp.send('Page.reload');
      await sleep(4000);
      const reloadUntil = Date.now() + 45_000;
      while (Date.now() < reloadUntil) {
        const reloadBody = await bodyOf(cdp);
        const continueText = ['Enter the workbench anyway', '仍然进入工作台'].find((text) => reloadBody.includes(text));
        if (continueText !== undefined) await click(cdp, [continueText], 1500);
        log(`reload wait :: ${tailBody(reloadBody, 140)}`);
        if ((await cardIds(cdp)).some((id) => id === `wb-card-${target}`)) {
          reloadCard = true;
          break;
        }
        await sleep(POLL_MS);
      }
    }
    await sleep(POLL_MS);
  }
  const units = await unitsOf(cdp);
  await writeVerifyEvidence(cdp, body, units);
  await fail(
    cdp,
    `装上模块后面板里没有示例模块的卡片（host units: ${ids.join(',') || '空'}；cards: ${cards.join(',') || '无'}；reload 之后${reloadCard ? '有' : '仍然没'}卡片）`,
    body,
  );
}

export async function clientBundleReport(cdp) {
  const result = await cdp.send('Runtime.evaluate', {
    expression: `(async () => {
      const names = performance.getEntriesByType('resource').map((one) => one.name);
      const targets = names.filter((name) => name.includes('plugin') || name.includes('dsh-workbench'));
      const reports = [];
      for (const target of targets.slice(-8)) {
        const text = await fetch(target).then((r) => r.text()).catch(() => '');
        reports.push({ url: target, size: text.length, retry: text.includes('maxRetries') || text.includes('retryDelayMs') });
      }
      return JSON.stringify({ names, reports });
    })()`,
    awaitPromise: true,
    returnByValue: true,
  });
  return result.result?.value ?? '';
}

export async function pageInternals(cdp) {
  const result = await cdp.send('Runtime.evaluate', {
    expression: `(() => {
      const scripts = [...document.querySelectorAll('script')].map((node) => node.src || ('inline:' + (node.textContent || '').slice(0, 60)));
      const boot = window.__DSH_BOOT__;
      let bootKeys = null;
      let entries = null;
      if (boot !== undefined && boot !== null) {
        bootKeys = Object.keys(boot);
        const list = boot.entries ?? boot.modules ?? boot.plugins ?? [];
        entries = (Array.isArray(list) ? list : []).slice(0, 12).map((one) => (typeof one === 'string' ? one : JSON.stringify(one).slice(0, 120)));
      }
      return JSON.stringify({ href: location.href, scripts, loader: typeof window.__ModuleLoader__, bootKeys, entries });
    })()`,
    returnByValue: true,
  });
  return result.result?.value ?? '';
}

export async function writeVerifyEvidence(cdp, body, units) {
  writeText(`${prefix}-verify-body.txt`, body);
  writeText(`${prefix}-units.json`, `${JSON.stringify(units, null, 2)}\n`);
  writeText(`${prefix}-client-bundles.json`, await clientBundleReport(cdp));
  writeText(`${prefix}-page-internals.json`, await pageInternals(cdp));
  writeText(`${prefix}-console-events.json`, `${JSON.stringify(cdp.events(), null, 2)}\n`);
}

export async function cardIds(cdp) {
  const result = await cdp.send('Runtime.evaluate', {
    expression: `JSON.stringify([...document.querySelectorAll('[id^="wb-card-"]')].map((one) => one.id))`,
    returnByValue: true,
  });
  try {
    return JSON.parse(result.result?.value ?? '[]');
  } catch (error) {
    log(`卡片编号读不出来：${String(error?.message ?? error)}`);
    return [];
  }
}

export async function panelDialog(cdp) {
  const result = await cdp.send('Runtime.evaluate', {
    expression: `(() => {
      const dialogs = [...document.querySelectorAll('[role="dialog"]')];
      const rows = dialogs.flatMap((one) => [...one.querySelectorAll('li, [role="listitem"], [role="row"]')]);
      return JSON.stringify({ dialogs: dialogs.length, rows: rows.map((one) => (one.textContent ?? '').slice(0, 40)) });
    })()`,
    returnByValue: true,
  });
  try {
    return JSON.parse(result.result?.value ?? '{"dialogs":0,"rows":[]}');
  } catch (error) {
    log(`面板浮层读不出来：${String(error?.message ?? error)}`);
    return { dialogs: 0, rows: [] };
  }
}

export async function showModuleOnPanel(cdp, unitId, titles) {
  let state = await panelDialog(cdp);
  if (state.dialogs === 0) {
    const text = await click(cdp, copyOf('panels.choose'), 1500);
    if (text === 'missing') {
      await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const trigger = document.querySelector('[aria-label="面板模块"], [aria-label="Panel modules"]');
          if (trigger !== null) trigger.click();
          return 'pressed';
        })()`,
        returnByValue: true,
      });
      await sleep(1500);
    }
    state = await panelDialog(cdp);
  }
  const result = await cdp.send('Runtime.evaluate', {
    expression: `(() => {
      const unit = ${JSON.stringify(unitId)};
      const titles = ${JSON.stringify(titles)};
      const dialogs = [...document.querySelectorAll('[role="dialog"]')];
      if (dialogs.length === 0) return 'no-dialog';
      const rows = dialogs.flatMap((one) => [...one.querySelectorAll('li, [role="listitem"], [role="row"]')]);
      const row = rows.find((one) => titles.some((title) => (one.textContent ?? '').includes(title)));
      if (row === undefined) return 'row-missing:' + rows.map((one) => (one.textContent ?? '').slice(0, 16)).join('/');
      const toggle = row.querySelector('[role="switch"], button[role="switch"], input[type="checkbox"]');
      if (toggle === null) return 'switch-missing';
      const on = toggle.getAttribute('aria-checked') === 'true' || toggle.checked === true;
      if (on) return 'already-on';
      toggle.click();
      return 'clicked:' + unit;
    })()`,
    returnByValue: true,
  });
  const outcome = result.result?.value ?? '';
  log(`STEP panel module ${unitId} [${titles.join('/')}] dialogs=${state.dialogs} rows=${JSON.stringify(state.rows)} -> ${JSON.stringify(outcome)}`);
  await sleep(1500);
  return outcome;
}

export function titlesOfManifests(units) {
  const manifests = Array.isArray(units?.manifests) ? units.manifests : [];
  const chosen = manifests.filter((one) => one.id !== 'panels');
  const titles = [];
  for (const manifest of chosen) {
    if (typeof manifest.title?.zh === 'string') titles.push(manifest.title.zh);
    if (typeof manifest.title?.en === 'string') titles.push(manifest.title.en);
    if (typeof manifest.id === 'string') titles.push(manifest.id);
  }
  return titles;
}

export async function readJsonFile(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    log(`读不到 ${file}：${String(error?.message ?? error)}`);
    return null;
  }
}

export async function pageJson(cdp, path) {
  const result = await cdp.send('Runtime.evaluate', {
    expression: `fetch(${JSON.stringify(path)}).then((response) => response.text()).catch((error) => 'ERR:' + String(error))`,
    awaitPromise: true,
    returnByValue: true,
  });
  const raw = result.result?.value ?? '';
  if (raw.startsWith('ERR:')) {
    log(`读 ${path} 失败：${raw.slice(4, 200)}`);
    return null;
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    log(`读 ${path} 不是 JSON：${String(error?.message ?? error)}`);
    return raw.slice(0, 400);
  }
}

export async function writeInstallState(label) {
  const manifest = await readJsonFile(join(profilePath, 'package.json'));
  const installed = await readJsonFile(join(profilePath, 'node_modules', moduleName, 'package.json'));
  const patchFile = join(profilePath, 'cordis.patch.yml');
  const patch = fs.existsSync(patchFile) ? fs.readFileSync(patchFile, 'utf8') : '';
  const bundles = Array.isArray(manifest?.dsh?.profile?.bundles) ? manifest.dsh.profile.bundles : null;
  const declared = installed?.dsh ?? null;
  const diag = await pageJson(probeState.activeCdp, '/workbench/api/diag/records');
  const versions = await pageJson(probeState.activeCdp, '/workbench/api/module-versions');
  const modules = Array.isArray(versions?.modules) ? versions.modules : null;
  const state = {
    profile: profilePath,
    hostProfileDir: diag?.host?.profileDir ?? null,
    installed: installed === null ? null : { name: installed.name, version: installed.version, declared },
    dependencies: manifest?.dependencies ?? null,
    bundles,
    modules,
    unreadable: versions?.unreadable ?? null,
    refusals: versions?.refusals ?? null,
    patch,
  };
  writeText(`${prefix}-${label}-state.json`, `${JSON.stringify(state, null, 2)}\n`);
  log(
    `安装现场（${label}）：host profileDir=${JSON.stringify(state.hostProfileDir)} · modules=${JSON.stringify(modules)} · bundles=${JSON.stringify(bundles)} · 包=${installed === null ? '读不到' : `${installed.version} ${declared?.bundle === undefined ? '无 dsh.bundle' : '有 dsh.bundle'}`}`,
  );
}
