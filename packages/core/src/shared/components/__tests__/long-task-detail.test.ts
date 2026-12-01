import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8').replaceAll('\r\n', '\n');
const readCore = (name: string): string =>
  readFileSync(new URL(`../../../../../core/src/${name}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');

const DETAIL = read('long-task/LongTaskDetail.tsx');
const HEAD = read('long-task/LongTaskDetailHead.tsx');
const SECTIONS = read('long-task/LongTaskDetailSections.tsx');
const NEED = read('long-task/LongTaskDetailNeed.tsx');
const FORM = read('long-task/LongTaskDetailForm.tsx');
const STEPS = read('long-task/LongTaskDetailSteps.tsx');
const MODEL = read('long-task/long-task-detail-model.ts');
const INTERVENTION = read('long-task/long-task-intervention.ts');
const LINKS = read('long-task/long-task-links.ts');
const ACTIONS = readFileSync(
  new URL('../../../../../shared/src/components/card/LongTaskInterventionActions.tsx', import.meta.url),
  'utf8',
);
const ARM = readFileSync(
  new URL('../../../../../shared/src/components/card/long-task-stop-arm.ts', import.meta.url),
  'utf8',
);
const CSS = read('long-task/LongTaskDetail.module.css');
const SEAT = readCore('app/layouts/rightbar/LongTaskDetailSeat.tsx');
const RIGHTBAR = readCore('app/layouts/rightbar/Rightbar.tsx');
const CRUMBS = readCore('app/layouts/rightbar/Breadcrumbs.tsx');
const CLIENT = readCore('app/client.tsx');
const CONTRACT = readFileSync(
  new URL('../../../../../shared/src/contract/long-task.ts', import.meta.url),
  'utf8',
);

describe('详情面：右列的一条独立通道，不是面板步骤', () => {
  it('★★ 详情不进 PanelStep：契约里没有 long-task: 前缀那一套', () => {
    expect(CONTRACT).not.toContain('longTaskStepKind');
    expect(CONTRACT).not.toContain('longTaskStepRefOf');
    expect(CONTRACT).not.toContain('LONG_TASK_STEP_PREFIX');
    expect(RIGHTBAR).not.toContain('longTaskStepRefOf');
    expect(CRUMBS).not.toContain('longTaskStepRefOf');
  });

  it('★★ 右列用 detail 通道：打开 / 关闭都只动 detail，面包屑多一格', () => {
    expect(CLIENT).toContain('store.openDetail(unit, id);');
    expect(CLIENT).toContain('closeDetail: () => store.closeDetail(),');
    expect(CLIENT).toContain('borrow.back();');
    expect(RIGHTBAR).toContain('detail: { label: props.t(\'longTask.detail.title\'), onClose: props.closeDetail }');
    expect(CRUMBS).toContain('detail?: BreadcrumbDetail | undefined;');
  });

  it('★★ 看板留在下面不被卸载：详情是面板体里的一层，返回不重新读一遍卡片', () => {
    expect(RIGHTBAR).toContain('className={styles.boardLayer}');
    expect(RIGHTBAR).toContain('inert={detailOpen}');
    expect(RIGHTBAR).toContain('aria-hidden={detailOpen ? true : undefined}');
    expect(RIGHTBAR.indexOf('className={styles.boardLayer}')).toBeLessThan(
      RIGHTBAR.indexOf('styles.detailLayer'),
    );
    expect(RIGHTBAR).toContain('<LongTaskDetailSeat detail={detail}');
  });

  it('★★ 行掉出十分钟窗口也留着最后一帧，并说清楚它已移出列表', () => {
    expect(SEAT).toContain('lastShellLongTaskRow(detail.unit, detail.id)');
    expect(SEAT).toContain('removed: row === undefined,');
    expect(DETAIL).toContain("removed ? <p className={styles.notice}>{t('longTask.detail.removed')}</p> : null");
    expect(SEAT).toContain("t('longTask.detail.gone')");
  });

  it('★★ 读口会失败：详情顶部给一条 warn 与重试，数据仍用上一帧', () => {
    expect(SEAT).toContain('stale: state.failed && state.at !== null,');
    expect(SEAT).toContain('onRetry: retryShellLongTasks');
    expect(DETAIL).toContain("t('longTask.detail.stale')");
    expect(DETAIL).toContain('onClick={onRetry}');
  });

  it('★★ 首屏骨架不跳宽', () => {
    expect(SEAT).toContain("if (!state.ready) return h('div', { className: styles.longTaskSeat }, h(SkeletonRows, { rows: 4 }));");
  });
});

describe('详情面：固定分区与顺序', () => {
  it('★★ 头部 sticky：返回 · 标题（两行截断）· 停止；下面一行 meta', () => {
    expect(CSS).toContain('.head {');
    expect(CSS).toContain('position: sticky;');
    expect(CSS).toContain('-webkit-line-clamp: 2;');
    expect(HEAD).toContain('aria-label={t(\'longTask.detail.back\')}');
    expect(HEAD).toContain("t('longTask.stop.short')");
    expect(HEAD).toContain('meta.join(\' · \')');
    expect(MODEL).toContain('export function detailMetaOf');
  });

  it('★★ 状态行：状态词（带色）· 时间 · done/total · 条 · 百分比，缺进度一个像素都不变', () => {
    expect(HEAD).toContain('longTaskStateTone(row.status)');
    expect(DETAIL).toContain('longTaskProgressPercent(progress)');
    expect(HEAD).toContain("percentText === '' ? null :");
    expect(HEAD).toContain('progress === undefined ? null :');
    expect(HEAD).toContain('className={styles.statHead}');
    expect(HEAD).toContain('className={styles.statProgress}');
    expect(CSS).toContain('.statHead,');
    expect(CSS).toContain('.statProgress {');
    expect(CSS).toContain(".state[data-tone='warning']");
    expect(CSS).toContain(".state[data-tone='success']");
  });

  it('★★ 分区顺序固定：需要你处理 → 失败原因 → 产出 → 相关链接 → 步骤', () => {
    const need = SECTIONS.indexOf('<LongTaskDetailNeed');
    const problem = SECTIONS.indexOf("t('longTask.detail.problem')");
    const artifacts = SECTIONS.indexOf("t('longTask.detail.artifacts')");
    const links = SECTIONS.indexOf("t('longTask.detail.links')");
    const steps = SECTIONS.indexOf('<LongTaskDetailSteps');
    expect(need).toBeGreaterThan(-1);
    expect(problem).toBeGreaterThan(need);
    expect(artifacts).toBeGreaterThan(problem);
    expect(links).toBeGreaterThan(artifacts);
    expect(steps).toBeGreaterThan(links);
    expect(NEED).toContain("t('longTask.detail.intervention')");
  });

  it('★★ 产出是独立分区：名字 + 补充 + 摘要，有地址给「打开」、有摘要给「复制」', () => {
    expect(SECTIONS).toContain('longTaskOutputsOf(row)');
    expect(SECTIONS).toContain('{artifact.text}');
    expect(SECTIONS).toContain('{artifact.meta}');
    expect(SECTIONS).toContain('{artifact.sha}');
    expect(SECTIONS).toContain("t('longTask.artifact.open')");
    expect(SECTIONS).toContain("copied === artifact.sha ? t('env.copied') : t('longTask.act.copy')");
    expect(CSS).toContain('.artifact {');
    expect(CSS).toContain('.artifactActions {');
  });

  it('★★ 回执：label 在上、必填带星、secret 是密码框、提交在右下；失败就地报错', () => {
    expect(FORM).toContain('const missing = fields.some(');
    expect(FORM).toContain('field.kind === \'secret\' ? \'password\' : \'text\'');
    expect(FORM).toContain('aria-required={field.required === true}');
    expect(FORM).toContain("autoComplete={field.kind === 'secret' ? 'new-password' : 'off'}");
    expect(CSS).toContain('.input:-webkit-autofill,');
    expect(CSS).toContain('inset 0 0 0 1000px var(--dsw-alias-bg-layer-3)');
    expect(FORM).toContain('disabled={busy || disabled || missing}');
    expect(FORM).toContain('className={styles.formFoot}');
    expect(FORM).toContain('{submit.failed === undefined');
  });

  it('★★ 一排辅助动作：不挂分区标题、不铺垫引导句，有回执时不当主按钮，跳转带 ↗ 与目标站点', () => {
    expect(NEED).not.toContain("'longTask.act.leadBeforeSubmit'");
    expect(NEED).not.toContain("'longTask.act.leadPlain'");
    expect(NEED).not.toContain('styles.actionsLead');
    expect(NEED).not.toContain("t('longTask.detail.intervention')}</h2>");
    expect(NEED).toContain('className={styles.needCard}');
    expect(CSS).toContain('.needCard {');
    expect(CSS).toContain('background: var(--dsw-alias-card-fill);');
    expect(CSS).not.toContain('.actionsLead');
    expect(NEED).toContain('emphasize={submit === undefined}');
    expect(ACTIONS).toContain('emphasize = true');
    expect(ACTIONS).toContain("emphasize && action.primary === true ? 'primary' : 'outline'");
    expect(ACTIONS).toContain("action.kind === 'open-url' ? <IconRightUpOutlineRegular");
    expect(ACTIONS).toContain('{...(action.title === undefined ? {} : { title: action.title })}');
    expect(INTERVENTION).toContain("kind: 'open-url',");
    expect(INTERVENTION).toContain("title: t('longTask.act.openHost', { host: longTaskHostOf(action.url) }),");
    expect(INTERVENTION).toContain("kind: 'copy',");
    expect(LINKS).toContain('export function longTaskHostOf');
  });

  it('★★ 有未提交的回执时离开要确认；确认框走 dsh 的 Modal，不自绘', () => {
    expect(DETAIL).toContain('if (dirty) {');
    expect(DETAIL).toContain('<Modal');
    expect(DETAIL).toContain("title={t('longTask.detail.leave')}");
    expect(CSS).not.toContain('.confirm {');
    expect(CSS).not.toContain('.confirmActions {');
  });

  it('★★ 步骤平铺不限高；每条带点、文案、链接、第 N 次、时间，计划里没开始的作为灰行排在后面', () => {
    expect(CSS).not.toContain('max-height: calc(6 *');
    expect(CSS).toContain('.steps {');
    expect(STEPS).toContain('StateDot');
    expect(STEPS).toContain('{step.text}');
    expect(STEPS).toContain("{t('longTask.attempt', { attempt: step.attempt })}");
    expect(STEPS).toContain("dayjs(step.at).format('HH:mm')");
    expect(STEPS).toContain('data-kind="pending"');
    expect(STEPS).not.toContain("t('longTask.steps.plan')");
  });

  it('★★ 正在跑的那一步要有 loading 的样子：ongoing 点 + 文字微光', () => {
    expect(STEPS).toContain("const ongoing = live && last && step.kind === 'start';");
    expect(STEPS).toContain('<TextShimmer active>');
    expect(STEPS).toContain("data-ongoing={ongoing ? '' : undefined}");
    expect(CSS).toContain('.stepRow[data-ongoing] .stepText {');
    expect(CSS).toContain('.stepRow[data-kind=\'pending\'] .stepText {');
  });

  it('★★ 跳转链接以 chip 换行，超长文案省略；链接只放行 http(s)', () => {
    expect(LINKS).toContain('const URL_PATTERN = /^https?:\\/\\//i;');
    expect(LINKS).toContain('links.slice(0, LONG_TASK_LINK_MAX)');
    expect(CSS).toContain('.linkChip {');
    expect(CSS).toContain('text-overflow: ellipsis;');
  });

  it('★★ 停止：两按 + 3 秒落膛，请求在飞时禁用；模块声明了 stoppable 才有钮，停止中不再画', () => {
    expect(DETAIL).toContain('longTaskStopStage({ armed, busy: feed.stopping === row.id })');
    expect(DETAIL).toContain('longTaskStopPress(');
    expect(ARM).toContain('LONG_TASK_STOP_ARM_MS');
    expect(DETAIL).toContain('setStopFired(true);');
    expect(DETAIL).toContain("t('longTask.stopPending')");
    expect(DETAIL).toContain('stoppable={row.stoppable === true}');
    expect(HEAD).toContain("!live || !stoppable || row.status === 'stopping' ? null : (");
  });
});

describe('详情面：复用，不新开请求', () => {
  it('★★ 详情不自己轮询：座位把 useLongTaskWiring 的 feed 交给它', () => {
    expect(SEAT).toContain('useLongTaskWiring({');
    expect(SEAT).toContain('enabled: row !== undefined,');
    expect(DETAIL).toContain('readonly wiring: LongTaskWiring;');
    expect(DETAIL).toContain('interventionOf(row, t, {');
    expect(DETAIL).not.toContain('setInterval');
    expect(DETAIL).not.toContain('requestResource');
  });

  it('★★ 详情按右列的余量放宽：正文 12 起、行距 20、gutter 16，窄了才收', () => {
    expect(CSS).toContain('--detail-gutter: var(--wb-len-16);');
    expect(CSS).toContain('font-size: var(--dsw-font-xxs-12-font-size);');
    expect(CSS).toContain('line-height: var(--wb-line-20);');
    expect(CSS).toContain('--detail-gutter: var(--wb-len-10);');
  });

  it('★★ 样式卫生：零注释、颜色走令牌、无字面 hex', () => {
    expect(CSS).not.toContain('/*');
    expect(CSS).not.toContain('#');
    expect(CSS).not.toContain('rgba(');
    expect(CSS).toContain('var(--dsw-alias-');
  });
});
