import { describe, expect, it } from 'vitest';
import { PAGE, createBrowserRig } from '../../__tests__/browser-tools-harness';
import { createRecordSession } from '../diy-record/diy-record-tab';
import { BROWSER_TOOL_KINDS } from '@dsh-workbench/shared/host-internal/adapters';
import {
  BROWSER_TOOLS,
  BROWSER_TOOL_ROWS,
  cardSelectorIn,
  evalWrapped,
  toolCallOf,
  type BrowserToolRow,
} from '../diy-browser/diy-browser-tools';
import {
  DIY_CLICK_TOOL,
  DIY_DIALOG_TOOL,
  DIY_EVAL_TOOL,
  DIY_FILL_TOOL,
  DIY_FIND_TOOL,
  DIY_HOVER_TOOL,
  DIY_HTML_TOOL,
  DIY_KEYS_TOOL,
  DIY_NETWORK_TOOL,
  DIY_SCREENSHOT_TOOL,
  DIY_SCROLL_TOOL,
  DIY_STATE_TOOL,
  DIY_TYPE_TOOL,
  DIY_WAIT_TOOL,
} from '../../unit';

const { browserRig, run } = createBrowserRig();

const BROWSER_TOOL_NAMES = [
  DIY_STATE_TOOL,
  DIY_HTML_TOOL,
  DIY_FIND_TOOL,
  DIY_CLICK_TOOL,
  DIY_HOVER_TOOL,
  DIY_TYPE_TOOL,
  DIY_FILL_TOOL,
  DIY_KEYS_TOOL,
  DIY_SCROLL_TOOL,
  DIY_WAIT_TOOL,
  DIY_EVAL_TOOL,
  DIY_SCREENSHOT_TOOL,
  DIY_NETWORK_TOOL,
  DIY_DIALOG_TOOL,
] as const;

const CSS_TOOL_NAMES = [
  DIY_FIND_TOOL,
  DIY_HTML_TOOL,
  DIY_CLICK_TOOL,
  DIY_HOVER_TOOL,
  DIY_TYPE_TOOL,
  DIY_FILL_TOOL,
  DIY_WAIT_TOOL,
] as const;

const CARD = '#wb-card-demo .wb-card';

function rowOf(tool: string): BrowserToolRow {
  const found = BROWSER_TOOLS.find((row) => row.tool === tool);
  if (found === undefined) throw new Error(`BROWSER_TOOLS 里没有 ${tool}`);
  return found;
}

describe('枚举暴露：14 把，工具语义由工作台定', () => {
  it('★★ 那 14 把不多不少，每把都有语义 kind', () => {
    expect([...BROWSER_TOOLS.map((row) => row.tool)].sort()).toEqual([...BROWSER_TOOL_NAMES].sort());

    for (const row of BROWSER_TOOLS) {
      expect(row.kind.trim(), row.tool).not.toBe('');
      expect(row.description.trim(), row.tool).not.toBe('');
    }
    expect(rowOf(DIY_HTML_TOOL).kind).toBe('html');
  });

  it('★ catalog 的 kind 集合与共享 kind 面一一对应，每颗工具名字不重', () => {
    expect(Object.keys(BROWSER_TOOL_ROWS).sort()).toEqual([...BROWSER_TOOL_KINDS].sort());
    expect(BROWSER_TOOLS.map((row) => row.kind).sort()).toEqual([...BROWSER_TOOL_KINDS].sort());
    expect(new Set(BROWSER_TOOLS.map((row) => row.tool)).size).toBe(BROWSER_TOOLS.length);
  });

  it('★ 吃卡片目标的就那 7 把', () => {
    expect(
      BROWSER_TOOLS.filter((row) => row.card === true)
        .map((row) => row.tool)
        .sort(),
    ).toEqual([...CSS_TOOL_NAMES].sort());
  });

  it('★ 14 把都注册进工坊，公共参数只有 unit / args / timeoutMs / read（scope / in / clip 按行加），不收 session', () => {
    const rig = browserRig({ answer: () => ({ stdout: PAGE }) });

    expect([...rig.registered.map((one) => one.name)].sort()).toEqual([...BROWSER_TOOL_NAMES].sort());

    for (const row of BROWSER_TOOLS) {
      const definition = rig.tool(row.tool);
      const properties = (definition.parameters?.['properties'] ?? {}) as Record<string, unknown>;
      const expected = [
        'args',
        'read',
        'timeoutMs',
        'unit',
        ...(row.card === true ? ['scope'] : []),
        ...(row.in === true ? ['in'] : []),
        ...(row.clip === true ? ['clip'] : []),
      ].sort();

      expect(Object.keys(properties).sort(), row.tool).toEqual(expected);
      expect(definition.parameters?.['additionalProperties'], row.tool).toBe(false);
    }
    rig.dispose();
  });
});

describe('语义参数交给适配器：卡作用域只报锚点，不动参数位置', () => {
  it('★ 空串与非字符串丢掉，其余一个不改', () => {
    expect(toolCallOf(rowOf(DIY_STATE_TOOL), { args: ['--source', '', 3, null, 'ax'] }, 'demo')).toEqual({
      args: ['--source', 'ax'],
    });
  });

  it('★★ $card 到处都换，与 scope 无关', () => {
    expect(
      toolCallOf(rowOf(DIY_FIND_TOOL), { args: ['--css', '$card .wb-cardOpen'], scope: 'page' }, 'demo'),
    ).toEqual({ args: ['--css', `${CARD} .wb-cardOpen`] });
    expect(toolCallOf(rowOf(DIY_KEYS_TOOL), { args: ['$card'] }, 'demo')).toEqual({ args: [CARD] });
  });

  it('★★ scope 缺省是 page：只报参数；scope=card 才把锚点交出去', () => {
    const click = rowOf(DIY_CLICK_TOOL);

    expect(toolCallOf(click, { args: ['.wb-cardOpen'] }, 'demo')).toEqual({ args: ['.wb-cardOpen'] });
    expect(toolCallOf(click, { args: ['.wb-cardOpen'], scope: 'page' }, 'demo')).toEqual({
      args: ['.wb-cardOpen'],
    });
    expect(toolCallOf(click, { args: ['.wb-cardOpen'], scope: 'card' }, 'demo')).toEqual({
      args: ['.wb-cardOpen'],
      card: CARD,
    });
  });

  it('★ 不吃卡片目标的 7 把：scope=card 也不交出锚点', () => {
    for (const row of BROWSER_TOOLS.filter((one) => one.card !== true)) {
      expect(toolCallOf(row, { args: ['Escape'], scope: 'card' }, 'demo'), row.tool).toEqual({
        args: ['Escape'],
      });
    }
  });

  it('★ 吃卡片目标的 7 把：参数原样，锚点单独给', () => {
    const find = rowOf(DIY_FIND_TOOL);

    expect(toolCallOf(find, { args: ['--css', '.wb-cardOpen'], scope: 'card' }, 'demo')).toEqual({
      args: ['--css', '.wb-cardOpen'],
      card: CARD,
    });
    expect(toolCallOf(rowOf(DIY_HTML_TOOL), { args: [], scope: 'card' }, 'demo')).toEqual({
      args: [],
      card: CARD,
    });
    expect(toolCallOf(rowOf(DIY_WAIT_TOOL), { args: ['selector', '.wb-cardOpen'], scope: 'card' }, 'demo')).toEqual({
      args: ['selector', '.wb-cardOpen'],
      card: CARD,
    });
  });

  it('★★ _eval 的 in:card 才包一层注入 root', () => {
    const wrapped = evalWrapped('const text = root.textContent; return text;', CARD);

    expect(wrapped).toContain(CARD);
    expect(wrapped).toContain('root');
    expect(wrapped).toContain('const text = root.textContent; return text;');

    const evalRow = rowOf(DIY_EVAL_TOOL);
    expect(toolCallOf(evalRow, { args: ['return root.textContent'], in: 'card' }, 'demo').args[0]).toContain(CARD);
    expect(toolCallOf(evalRow, { args: ['return 1'] }, 'demo')).toEqual({ args: ['return 1'] });
    expect(toolCallOf(evalRow, { args: ['return root.textContent'], in: 'page' }, 'demo')).toEqual({
      args: ['return root.textContent'],
    });
    expect(toolCallOf(evalRow, { args: ['--await', '1', 'return 1'], in: 'card' }, 'demo').args).toEqual([
      '--await',
      '1',
      'return 1',
    ]);
  });

  it('★ 卡锚点就是外壳盖的那一个', () => {
    expect(cardSelectorIn('demo')).toBe(CARD);
  });
});

describe('后台窗口档：同一族、另一条会话', () => {
  it('★★ 给了 read 就跑 workbench-read：先核站点、再原样转发，绝不碰用户那一屏', async () => {
    const rig = browserRig({
      pact: false,
      answer: (line) => (line.includes("'get' 'url'") ? { stdout: 'https://site.example/a\n' } : { stdout: 'ok\n' }),
    });

    const out = await run(rig, DIY_FIND_TOOL, {
      read: 'https://site.example/a',
      args: ['--css', 'table tr', '--limit', '5'],
    });

    expect(rig.commands).toHaveLength(2);
    expect(rig.commands[0]).toContain('workbench-read');
    expect(rig.commands[0]).toContain("'get' 'url'");
    expect(rig.commands[1]).toContain('workbench-read');
    expect(rig.commands[1]).toContain("'find' '--css' 'table tr' '--limit' '5'");
    expect(rig.commands.some((one) => one.includes("browser workbench "))).toBe(false);
    expect(out.opened).toBe(false);
    expect(out.ok).toBe(true);
    expect(out.stdout).toBe('ok');
    expect(out.exitCode).toBe(0);
    expect(out.timedOut).toBe(false);
    expect(out.truncated).toBe(false);
    expect(out.argv).toEqual(['--css', 'table tr', '--limit', '5']);
    rig.dispose();
  });

  it('★★ 后台窗口不是只读：read= 时 click 照发，动词原样执行', async () => {
    const rig = browserRig({
      pact: false,
      answer: (line) => (line.includes("'get' 'url'") ? { stdout: 'https://site.example/a\n' } : { stdout: 'ok\n' }),
    });

    await run(rig, DIY_CLICK_TOOL, { read: 'https://site.example/a', args: ['#submit'] });

    expect(rig.commands).toHaveLength(2);
    expect(rig.commands[1]).toContain('workbench-read');
    expect(rig.commands[1]).toContain("'click' '#submit'");
    rig.dispose();
  });

  it('★★ 同站点有保留的录制页 ⇒ 直接在那扇窗上探测（不再开新会话、不把窗口弹到前台）', async () => {
    const record = createRecordSession();
    record.remember('p9', 'https://site.example/a');
    const rig = browserRig({ pact: false, record, answer: () => ({ stdout: 'ok\n' }) });

    const out = await run(rig, DIY_EVAL_TOOL, { read: 'https://site.example/a', args: ['return 1'] });

    expect(rig.commands).toHaveLength(1);
    expect(rig.commands[0]).toContain('workbench-rec');
    expect(rig.commands[0]).toContain("'--tab' 'p9'");
    expect(rig.commands[0]).toContain("'eval'");
    expect(rig.commands.some((one) => one.includes('workbench-read'))).toBe(false);
    expect(rig.commands.some((one) => one.includes("'get' 'url'"))).toBe(false);
    expect(out.session).toBe('workbench-rec');
    expect(out.opened).toBe(false);
    record.forget();
    rig.dispose();
  });

  it('★ 不在那个站点上：自己 open 一次再跑（不偷偷读错页）', async () => {
    const rig = browserRig({
      answer: (line) => {
        if (line.includes("'get' 'url'")) return { stdout: 'https://other.example/\n' };
        return { stdout: 'ok\n' };
      },
    });

    const out = await run(rig, DIY_EVAL_TOOL, { read: 'https://site.example/a', args: ['return 1'] });

    expect(rig.commands).toHaveLength(3);
    expect(rig.commands[1]).toContain("'open' 'https://site.example/a'");
    expect(rig.commands[1]).toContain('workbench-read');
    expect(rig.commands[2]).toContain("'eval' 'return 1'");
    expect(out.opened).toBe(true);
  });

  it('★ eval 回 not-logged-in：只加一句人话，结果字段一个不改', async () => {
    const rig = browserRig({
      answer: (line) =>
        line.includes("'get' 'url'")
          ? { stdout: 'https://site.example/a\n' }
          : { stdout: JSON.stringify({ ok: false, code: 'not-logged-in' }), exitCode: 3 },
    });

    const out = await run(rig, DIY_EVAL_TOOL, { read: 'https://site.example/a', args: ['return 1'] });

    expect(out.stdout).toContain('not-logged-in');
    expect(out.stdout).toContain('先在 https://site.example/a 登录');
    expect(out.exitCode).toBe(3);
  });

  it('★★ 后台窗口不认卡作用域：unit / scope=card / in=card / $card 逐个拒，零命令', async () => {
    const rig = browserRig({ answer: () => ({ stdout: 'ok\n' }) });

    for (const raw of [
      { read: 'https://site.example/a', unit: 'demo', args: ['x'] },
      { read: 'https://site.example/a', scope: 'card', args: ['--css', 'x'] },
      { read: 'https://site.example/a', in: 'card', args: ['return 1'] },
      { read: 'https://site.example/a', args: ['$card .wb-cardOpen'] },
    ]) {
      await expect(run(rig, DIY_FIND_TOOL, raw)).rejects.toThrow(/后台窗口没有/);
    }
    await expect(run(rig, DIY_EVAL_TOOL, { read: 'https://site.example/a', args: ['$card'] })).rejects.toThrow(
      /后台窗口没有/,
    );
    expect(rig.commands).toHaveLength(0);
  });

  it('★ 后台窗口不裁剪：screenshot 的 clip 当场拒，零命令', async () => {
    const rig = browserRig({ answer: () => ({ stdout: 'ok\n' }) });

    await expect(
      run(rig, DIY_SCREENSHOT_TOOL, {
        read: 'https://site.example/a',
        clip: { x: 0, y: 0, width: 10, height: 10 },
      }),
    ).rejects.toThrow(/不支持截图裁剪/);
    expect(rig.commands).toHaveLength(0);
  });

  it('★ 屏那一档没给 read 时照旧要约定（后台窗口才是免约定的那档）', async () => {
    const rig = browserRig({ pact: false, answer: () => ({ stdout: PAGE }) });

    await expect(run(rig, DIY_STATE_TOOL, {})).rejects.toThrow(/没有调试约定|debug_start/);
    expect(rig.commands).toHaveLength(0);
  });
});
