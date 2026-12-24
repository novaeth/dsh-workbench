import { TOOLTIP_LIMITS, tooltipLengthFindings } from '../../../src/tooltip-length.mjs';

const ZH_LONG = '这是一个用来测试上限的超长提示文案需要压短';
const EN_LONG = 'This tooltip message is deliberately written to be much longer than sixty characters';

const CASES = [
  ['Tip label 中文超长', `<Tip label={t('a.long')}><span>x</span></Tip>`, { zh: { 'a.long': ZH_LONG } }, 1],
  ['Tooltip label 英文超长', `<Tooltip label={t('a.longEn')} />`, { en: { 'a.longEn': EN_LONG } }, 1],
  [
    't() 内三元选 key 两支都查',
    `<Tip label={t(ok ? 'a.k1' : 'a.k2')} />`,
    { zh: { 'a.k1': ZH_LONG, 'a.k2': ZH_LONG } },
    2,
  ],
  [
    '原生 title 与 Checkbox title',
    `<><span title={t('a.s')} /><Checkbox title={t('a.s')} label="x" /></>`,
    { zh: { 'a.s': ZH_LONG } },
    2,
  ],
  [
    'Modal 与设置行的 title 不是 Tooltip',
    `<><Modal title={t('a.s')} /><SettingsRow title={t('a.s')} /></>`,
    { zh: { 'a.s': ZH_LONG } },
    0,
  ],
  [
    '条件里的字面量不算提示文案',
    `<span title={row.state === 'differs' ? t('a.short') : undefined} />`,
    { zh: { 'a.short': '短提示' } },
    0,
  ],
  [
    't() 插值参数里的长字面量不算提示文案',
    `<Tip label={t('a.short', { name: '${ZH_LONG}' })} />`,
    { zh: { 'a.short': '短提示' } },
    0,
  ],
  [
    '占位符按固定预算折算',
    `<Tip label={t('a.p')} />`,
    { zh: { 'a.p': '需工作台 {runtime}' } },
    0,
  ],
  [
    '封装组件 hint prop（内置与 extraTargets）',
    `<><ActivityAction hint={t('a.h')} label="x" /><MarketDefaultSwitch hint={t('a.h')} /></>`,
    { zh: { 'a.h': ZH_LONG }, extraTargets: { MarketDefaultSwitch: ['hint'] } },
    2,
  ],
  [
    '未声明 extraTargets 时私有封装不误伤',
    `<MarketDefaultSwitch hint={t('a.h')} />`,
    { zh: { 'a.h': ZH_LONG } },
    0,
  ],
  [
    'h(Tip) 对象属性 label',
    `h(Tip, { label: t('a.h') })`,
    { zh: { 'a.h': ZH_LONG } },
    1,
  ],
  [
    '行对象 atTitle 超长',
    `const rows = [{ key: '1', atTitle: '${ZH_LONG}' }];`,
    {},
    1,
  ],
  [
    '中英文 15 / 40 边界内通过',
    `<><Tip label={t('a.z15')} /><Tip label={t('a.e40')} /></>`,
    {
      zh: { 'a.z15': '一二三四五六七八九十甲乙丙丁戊' },
      en: { 'a.e40': 'a'.repeat(40) },
    },
    0,
  ],
  [
    '中英文超出 15 / 40 一字即报',
    `<><Tip label={t('a.z16')} /><Tip label={t('a.e41')} /></>`,
    {
      zh: { 'a.z16': '一二三四五六七八九十甲乙丙丁戊己' },
      en: { 'a.e41': 'a'.repeat(41) },
    },
    2,
  ],
  [
    '限内文案不报',
    `<Tip label={t('a.short')} />`,
    { zh: { 'a.short': '安装依赖后才能启用' }, en: { 'a.short': 'Install dependencies to enable' } },
    0,
  ],
];

export const checks = [
  {
    title: '模块 Tooltip 长度门禁有正负例且阈值明确',
    run(_ctx, report) {
      const problems = [];
      if (TOOLTIP_LIMITS.zh !== 15 || TOOLTIP_LIMITS.en !== 40) {
        problems.push(`阈值被改动为 ${JSON.stringify(TOOLTIP_LIMITS)}`);
      }
      for (const [why, code, dicts, want] of CASES) {
        const got = tooltipLengthFindings({
          sourceText: code,
          fileName: 'sample.tsx',
          zh: dicts.zh ?? {},
          en: dicts.en ?? {},
          extraTargets: dicts.extraTargets ?? {},
        });
        if (got.length !== want) {
          problems.push(`${why}：期望 ${String(want)} 条、判成 ${String(got.length)} 条（${JSON.stringify(got)}）`);
        }
      }
      report('模块 Tooltip 长度门禁有正负例且阈值明确', problems.length === 0, problems.length === 0 ? `${String(CASES.length)} 条正负例全对` : problems.join('；'));
    },
  },
];
