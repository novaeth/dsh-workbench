import { describe, expect, it } from 'vitest';
import { confirmVerdictFor } from '../model/approval/approval-plan';
import { panelsApprovalFor } from '../model/approval/approval-policy';
import { panelsParseTable } from '../model/tools/parse-table';
import { DIY_PLAN_TOOL } from '../unit';

const table = panelsParseTable();

function parseOf(name: string) {
  const entry = table.get(name);
  if (entry === undefined) throw new Error(`解析表没有 ${name} 的条目`);
  return entry.parse;
}

const BODY = {
  see: ['哪几样低于 10 件'],
  do: ['点一下看明细'],
  agent: ['每天九点对一次账'],
  data: ['公司库存表，只读'],
};

const CARD = { caption: '库存卡片', ascii: '库存 8 件' };

const TWEAK_PLAN = {
  see: ['修改：卡片从平铺变成三组'],
  do: ['没变'],
  agent: ['没变'],
  data: ['没变'],
  shots: [{ caption: '改后的分组卡片', ascii: '低库存 / 正常 / 充足' }],
};

const call = (destination: string, extra: Record<string, unknown> = {}) => ({
  name: DIY_PLAN_TOOL,
  arguments: { destination, summary: '盯库存低于 10 的', ...BODY, ...extra },
  session: 's1',
});

describe('三个计划去向都在方案提交时问一句', () => {
  it('★★ 标题带上这次复述，且不超过十五个字', () => {
    const verdict = panelsApprovalFor()(call('board'));

    expect(verdict?.kind).toBe('ask');
    const question = verdict?.kind === 'ask' ? verdict.question.zh : '';
    expect(question).toBe('批准方案：盯库存低于 10 的');
  });

  it('★ 标题超过十五个字会截断', () => {
    const verdict = panelsApprovalFor()(call('board', { summary: '一二三四五六七八九十甲乙丙丁戊己' }));
    const question = verdict?.kind === 'ask' ? verdict.question.zh : '';

    expect(question).toBe('批准方案：一二三四五六七八九…');
  });

  it('★ 不认可的去向不弹审批：解析表在审批前拒', () => {
    for (const destination of ['once', 'ready', 'reroute']) {
      expect(parseOf(DIY_PLAN_TOOL)(call(destination).arguments), destination).toMatchObject({
        kind: 'refuse',
        reason: expect.stringContaining('去向只能是'),
      });
    }
  });

  it('★★ 没有看板的模块也要点头：只是卡上没有字符画', () => {
    const verdict = panelsApprovalFor()(call('headless'));
    const question = verdict?.kind === 'ask' ? verdict.question.zh : '';

    expect(verdict?.kind).toBe('ask');
    expect(question).toBe('批准方案：盯库存低于 10 的');
  });

  it('★ 没有复述就不问（问也没内容给她看）', () => {
    expect(panelsApprovalFor()(call('board', { summary: '' }))).toEqual({ kind: 'allow' });
  });

  it('★ 改已有模块也要点头（改的是已经装上的东西）', () => {
    expect(panelsApprovalFor()(call('tweak'))?.kind).toBe('ask');
  });

  it('★★ 只定去向的那一次不弹（卡上还是空的），带上方案的那一次才弹', () => {
    const bare = { name: DIY_PLAN_TOOL, arguments: { destination: 'board', summary: '盯库存' }, session: 's1' };

    expect(panelsApprovalFor()(bare)).toEqual({ kind: 'allow' });
    expect(panelsApprovalFor()(call('board'))?.kind).toBe('ask');
  });

  it('★ 字符画也算方案在场', () => {
    const verdict = panelsApprovalFor()(
      call('board', { see: [], do: [], shots: [{ caption: '卡片', ascii: '┌──┐' }] }),
    );

    expect(verdict?.kind).toBe('ask');
  });
});

describe('审批只问会真正记下的那一次', () => {
  const at = (step: { readonly id: string; readonly title?: string } | null) =>
    panelsApprovalFor(undefined, undefined, undefined, undefined, () => step);

  it('★★ 还没开始流程就带方案：不弹，直接拒，并说清先交什么', () => {
    const verdict = at(null)(call('board'));

    expect(verdict?.kind).toBe('deny');
    expect(verdict?.kind === 'deny' ? verdict.reason : '').toContain('确认方案');
  });

  it('★ 停在查看数据来源：拒，并点名当前这一步', () => {
    const verdict = at({ id: 'probe', title: '查看数据来源' })(call('board'));

    expect(verdict?.kind).toBe('deny');
    expect(verdict?.kind === 'deny' ? verdict.reason : '').toContain('查看数据来源');
  });

  it('★★ 停在确认方案：才弹', () => {
    const verdict = at({ id: 'plan', title: '确认方案' })(call('board', { shots: [CARD] }));

    expect(verdict?.kind).toBe('ask');
    expect(confirmVerdictFor(call('board', { shots: [CARD] }), () => ({ id: 'plan', title: '确认方案' }))?.kind).toBe(
      'ask',
    );
  });

  it('★★ 改模块第一步就是确认方案：第一次带方案也要问', () => {
    const verdict = at(null)(call('tweak', TWEAK_PLAN));

    expect(verdict?.kind).toBe('ask');
  });

  it('★★ 复述变了没带 restart：审批前就拒，不弹那张注定被拒的卡', () => {
    const policy = panelsApprovalFor(
      undefined,
      undefined,
      undefined,
      undefined,
      () => ({ id: 'plan', title: '确认方案' }),
      undefined,
      undefined,
      () => ({ destination: 'board', summary: '旧复述' }),
    );

    const verdict = policy(call('board', { shots: [CARD] }));

    expect(verdict?.kind).toBe('deny');
    expect(verdict?.kind === 'deny' ? verdict.reason : '').toContain('restart: true');
  });

  it('★ 去向变了：审批前就拒，不弹卡', () => {
    const policy = panelsApprovalFor(
      undefined,
      undefined,
      undefined,
      undefined,
      () => ({ id: 'plan', title: '确认方案' }),
      undefined,
      undefined,
      () => ({ destination: 'headless', summary: '盯库存低于 10 的' }),
    );

    const verdict = policy(call('board', { shots: [CARD] }));

    expect(verdict?.kind).toBe('deny');
    expect(verdict?.kind === 'deny' ? verdict.reason : '').toContain('去向已锁定');
  });

  it('★ 复述变了但带 restart: true：照常弹卡', () => {
    const policy = panelsApprovalFor(
      undefined,
      undefined,
      undefined,
      undefined,
      () => ({ id: 'plan', title: '确认方案' }),
      undefined,
      undefined,
      () => ({ destination: 'board', summary: '旧复述' }),
    );

    const verdict = policy(call('board', { shots: [CARD], restart: true }));

    expect(verdict?.kind).toBe('ask');
  });
});

describe('方案不合格：不弹审批，理由直接交给 agent', () => {
  const at = (step: { readonly id: string; readonly title?: string } | null) =>
    panelsApprovalFor(undefined, undefined, undefined, undefined, () => step);

  it('★★ 改模块条目没写「新增 / 删除 / 修改」：解析表拒，审批层不再拦', () => {
    expect(parseOf(DIY_PLAN_TOOL)(call('tweak', { ...TWEAK_PLAN, see: ['卡片变成三组'] }).arguments)).toMatchObject({
      kind: 'refuse',
      reason: expect.stringContaining('「新增：」'),
    });
    expect(at({ id: 'plan', title: '补充方案' })(call('tweak', { ...TWEAK_PLAN, see: ['卡片变成三组'] }))?.kind).toBe(
      'ask',
    );
  });

  it('★ 「没变：…」不是标签：解析表拒，并说明整段只写「没变」', () => {
    expect(parseOf(DIY_PLAN_TOOL)(call('tweak', { ...TWEAK_PLAN, see: ['没变：卡片布局'] }).arguments)).toMatchObject({
      kind: 'refuse',
      reason: expect.stringContaining('整段没变就只写「没变」'),
    });
    expect(at({ id: 'plan', title: '补充方案' })(call('tweak', { ...TWEAK_PLAN, see: ['没变：卡片布局'] }))?.kind).toBe(
      'ask',
    );
  });

  it('★★ 看板方案缺界面预览：解析表拒，审批层不再拦', () => {
    expect(parseOf(DIY_PLAN_TOOL)(call('board').arguments)).toMatchObject({
      kind: 'refuse',
      reason: expect.stringContaining('给一张卡片图'),
    });
    expect(at({ id: 'plan', title: '确认方案' })(call('board'))?.kind).toBe('ask');
  });

  it('★ 改模块方案缺改之后的图：解析表拒，审批层不再拦', () => {
    expect(parseOf(DIY_PLAN_TOOL)(call('tweak', { ...TWEAK_PLAN, shots: [] }).arguments)).toMatchObject({
      kind: 'refuse',
      reason: expect.stringContaining('给一张改之后的图'),
    });
    expect(at(null)(call('tweak', { ...TWEAK_PLAN, shots: [] }))?.kind).toBe('ask');
  });
});
