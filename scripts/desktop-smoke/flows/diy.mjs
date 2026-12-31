import { sleep, tailBody, DIY_MODE_NAME, WORKSHOP_TITLE, POLL_MS } from '../probe-context.mjs';
import { bodyOf } from '../cdp-session.mjs';
import { click, fail } from '../probe-actions.mjs';

export async function modeChips(probe, cdp) {
  const result = await cdp.send('Runtime.evaluate', {
    expression: `JSON.stringify([...document.querySelectorAll('button[aria-haspopup="menu"]')]
      .map((node) => (node.innerText ?? '').replaceAll('\\n', ' ').trim())
      .filter((text) => text !== ''))`,
    returnByValue: true,
  });
  try {
    const parsed = JSON.parse(result.result?.value ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    probe.log(`模式位读不到（页面在重载？）：${String(error?.message ?? error)}`);
    return [];
  }
}

export async function waitDiyMode(probe, cdp, budgetMs) {
  const until = Date.now() + budgetMs;
  let chips = await modeChips(probe, cdp);
  while (Date.now() < until) {
    if (chips.some((text) => text.includes(DIY_MODE_NAME))) return chips;
    await sleep(POLL_MS);
    chips = await modeChips(probe, cdp);
  }
  return chips;
}

export async function verifyDiyDefault(probe, cdp, snapshot) {
  const before = await modeChips(probe, cdp);
  let created = 'already-in-workshop';
  if (!before.some((text) => text.trim() === WORKSHOP_TITLE)) {
    created = String(
      await click(probe, cdp,
        ['New session in 工作台DIY', 'New Session in 工作台DIY', '在“工作台DIY”中新建会话'],
        2000,
      ),
    );
    if (created === 'missing') {
      await click(probe, cdp, [WORKSHOP_TITLE], 1500);
      created = `fallback:${String(await click(probe, cdp, ['New Session'], 2000))}`;
    }
  }
  probe.log(`工坊新会话：${created}（之前 ${JSON.stringify(before)}）`);
  const chips = await waitDiyMode(probe, cdp, 40_000);
  const body = await bodyOf(probe, cdp);
  probe.writeText(
    `${probe.prefix}-diy.json`,
    `${JSON.stringify({ created, before, chips, body: tailBody(body, 400) }, null, 2)}\n`,
  );
  probe.log(`DIY 默认：chips=${JSON.stringify(chips)}`);
  if (!chips.some((text) => text.includes(WORKSHOP_TITLE))) {
    await fail(probe, cdp, `点击工坊的新会话按钮后，当前工作区仍不是「${WORKSHOP_TITLE}」`, body, snapshot);
  }
  if (!chips.some((text) => text.includes(DIY_MODE_NAME))) {
    await fail(probe, cdp,
      `工坊里新建的空白会话没有补上「${DIY_MODE_NAME}」（模式位读到 ${JSON.stringify(chips)}）`,
      body,
      snapshot,
    );
  }
  probe.mark('diy-default');
}
