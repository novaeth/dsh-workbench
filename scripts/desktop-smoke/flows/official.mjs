import { log, mark, prefix, remaining, sleep, writeText } from '../probe-context.mjs';
import { bodyOf } from '../cdp-session.mjs';
import { fail, useDesktopViewport } from '../probe-actions.mjs';

export async function verifyOfficialBoot(cdp) {
  await useDesktopViewport(cdp);
  const until = Date.now() + remaining('等官方界面', 120_000);
  let state = {};
  while (Date.now() < until) {
    const result = await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const body = document.body.innerText || '';
        return JSON.stringify({
          boot: document.querySelector('[data-dsh-boot]') !== null,
          loading: /Loading plugins|Failed to load plugins/u.test(body),
          workbench: /Workbench (?:panel|board)|工作台(?:面板|看板)/u.test(body),
          composer: document.querySelectorAll('[contenteditable="true"], textarea').length,
          plugins: [...document.querySelectorAll('button')].some((node) => (node.innerText ?? '').trim() === '插件' || (node.getAttribute('aria-label') ?? '').trim() === 'Plugins'),
          body: body.slice(0, 300),
        });
      })()`,
      returnByValue: true,
    });
    try {
      state = JSON.parse(result.result?.value ?? '{}');
    } catch (error) {
      state = {};
      log(`official boot 状态读不出来：${String(error?.message ?? error)}`);
    }
    log(`official boot: boot=${String(state.boot)} loading=${String(state.loading)} composer=${String(state.composer)} plugins=${String(state.plugins)} workbench=${String(state.workbench)}`);
    if (state.boot !== true && state.loading !== true && Number(state.composer) > 0 && state.plugins === true) break;
    await sleep(1500);
  }
  writeText(`${prefix}-official-boot.json`, `${JSON.stringify(state, null, 2)}\n`);
  if (state.boot === true || state.loading === true) {
    await fail(cdp, '停用后重启，页面仍停在 loading plugins', await bodyOf(cdp));
  }
  if (state.workbench === true) {
    await fail(cdp, '停用后重启，工作台面板还在', await bodyOf(cdp));
  }
  if (Number(state.composer) === 0 || state.plugins !== true) {
    await fail(cdp, '停用后重启，官方界面没有起来', await bodyOf(cdp));
  }
  mark('official-boot');
}
