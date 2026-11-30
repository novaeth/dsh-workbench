import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string =>
  readFileSync(new URL(name, HERE), 'utf8').replaceAll('\r\n', '\n');

const ROW = read('LongTaskRow.tsx');
const CSS = read('LongTaskRow.css');
const TONE = read('../../contract/long-task.ts');
const VIEW = readFileSync(
  new URL('../../../../../core/src/shared/components/long-task/SchemaLongTaskView.tsx', import.meta.url),
  'utf8',
);

describe('长任务行：两行式头部', () => {
  it('★★ 第一行：状态点 + 标题 + 状态标签 + 耗时 + 展开箭头；第二行：步骤 + 进度 + 操作', () => {
    expect(ROW).toContain('className="wb-longTaskHead"');
    expect(ROW).toContain('className="wb-longTaskToggle"');
    expect(ROW).toContain('className="wb-longTaskHeadline"');
    expect(ROW).toContain('className="wb-longTaskSub"');
    expect(ROW).toContain('<IconChevronRightOutlineRegular');
    expect(ROW).toContain(
      'aria-expanded={props.onOpenDetail === undefined && expandable ? stepsOpen : undefined}',
    );
    expect(ROW).toContain('onClick={props.onOpenDetail ?? (() => setStepsOpen((value) => !value))}');
    expect(CSS).toContain('.wb-longTaskHead {');
    expect(CSS).toContain('.wb-longTaskToggle {');
    expect(CSS).toContain('.wb-longTaskHeadline {');
    expect(CSS).toContain('.wb-longTaskSub {');
    expect(CSS).toContain('.wb-longTaskHead[data-expanded] .wb-longTaskChevron');
    expect(ROW).not.toContain('useTextMarquee');
  });

  it('★★ 状态点始终在，展开箭头独立；不再用 DisclosureRow 的 leading 槽顶掉点', () => {
    expect(ROW).toContain('className="wb-longTaskDot"');
    expect(ROW).toContain('<StateDot state={dot} size={10} />');
    expect(ROW).toContain('<IconChevronRightOutlineRegular className="wb-longTaskChevron"');
    expect(ROW).not.toContain('icon={dotNode}');
    expect(ROW).not.toContain('wb-longTaskHeadEnd');
    expect(CSS).not.toContain('.wb-longTaskHeadEnd {');
  });

  it('★★ 状态词按六态着色、耗时紧跟其后；完整耗时挂在 title 上', () => {
    expect(ROW).toContain('const state = props.stateLabel ??');
    expect(ROW).toContain('const stateTone = longTaskStateTone(props.status);');
    expect(ROW).toContain('<StateWord state={state} tone={stateTone} />');
    expect(ROW).toContain('data-tone={tone}');
    expect(ROW).toContain('className="wb-longTaskTrail" title={props.durationTitle}');
    expect(CSS).toContain('.wb-longTaskState {');
    expect(CSS).toContain(".wb-longTaskState[data-tone='warning'] {");
    expect(CSS).toContain('.wb-longTaskTrail {');
    expect(CSS).toContain('min-width: calc(var(--wb-len-72) + var(--wb-len-4));');
    expect(CSS).toContain('min-height: var(--wb-len-48);');
    expect(CSS).toContain('min-height: var(--wb-len-44);');
    expect(CSS).toContain('text-align: end;');
    expect(CSS).toContain('@container (max-width: 300px)');
    expect(ROW).toContain('wb-longTaskChevronGap');
    expect(ROW).toContain('{context === \'\' ? null : props.onContextPress === undefined ? (');
    expect(ROW).toContain('className="wb-longTaskContext wb-longTaskContextAction"');
    expect(ROW).toContain("data-clickable={openDetail === undefined ? undefined : ''}");
    expect(CSS).toContain('.wb-longTask[data-clickable]:hover {');
    expect(CSS).toContain('.wb-longTaskContextAction {');
    expect(CSS).toContain('.wb-longTaskSubAction > button {');
    expect(CSS).toContain('var(--dsw-alias-state-warn-primary)');
    expect(CSS).toContain('--dsh-button-outline-color');
    expect(VIEW).toContain('compactDuration');
    expect(VIEW).toContain('longTaskTrailOf(row, now)');
    expect(VIEW).toContain('stateLabel');
    expect(VIEW).toContain('durationTitle');
  });

  it('★★ 六态取色：完成 / 失败 / 已停止 / 在跑 / 等人各一档', () => {
    expect(ROW).toContain('longTaskStateTone(props.status)');
    expect(TONE).toContain("if (status === 'needs-human' || status === 'needs-login') return 'warning';");
    expect(TONE).toContain("if (status === 'running') return 'info';");
    expect(TONE).toContain("if (status === 'failed') return 'danger';");
    expect(TONE).toContain("if (status === 'ok') return 'success';");
    expect(TONE).toContain("return 'quiet';");
  });
});

describe('长任务行：进度与展开', () => {
  it('★★ 进度条只在活着 / 失败时画；完成与停止不画条，数字仍在第二行', () => {
    expect(ROW).toContain('const showBar = progress !== undefined');
    expect(ROW).toContain("props.status !== 'ok' && props.status !== 'stopped'");
    expect(ROW).toContain('<ProgressBar');
    expect(ROW).toContain('size={props.dense === true ? 2 : 4}');
    expect(ROW).toContain('className="wb-longTaskProgressText"');
    expect(CSS).toContain('.wb-longTaskProgressText {');
    expect(CSS).toContain('font-variant-numeric: tabular-nums');
  });

  it('★★ 展开体只有历史 / 计划；失败默认展开', () => {
    expect(ROW).toContain("useState(props.status === 'failed' && props.dense !== true)");
    expect(ROW).toContain('!expandable || !stepsOpen');
    expect(ROW).toContain('history.length === 0 && pending.length === 0');
    expect(ROW).toContain('data-kind="pending"');
    expect(ROW).toContain('<StateDot state="idle" size={8} />');
    expect(CSS).toContain(".wb-longTaskStepRow[data-kind='pending'] .wb-longTaskStepText {");
  });

  it('★★ 计划里没开始的步骤排在已发生后面', () => {
    expect(ROW).toContain('const pending = (props.pending ?? [])');
    expect(ROW).toContain('history.length > 0 || steps.length > 0 || pending.length > 0');
  });
});

describe('长任务行：干预与停止', () => {
  it('★★ 干预块是块，不是一行；动作与回执都在块里', () => {
    expect(ROW).toContain('className="wb-longTaskNeedBlock"');
    expect(ROW).toContain('<InterventionNeed intervention={props.intervention} />');
    expect(ROW).toContain('InterventionForm');
    expect(CSS).toContain('.wb-longTaskNeedBlock {');
    expect(CSS).toContain('border-left: 2px solid var(--dsw-alias-state-warn-primary)');
  });

  it('★★ 停止钮常驻固定槽：非 live 只留空槽，静止灰、hover / focus 红，两按确认', () => {
    expect(ROW).toContain('const stop = props.stop;');
    expect(ROW).toContain('<span className="wb-longTaskStopSlot">');
    expect(ROW).toContain('stop === undefined ? null : <StopControl');
    expect(ROW.match(/<StopControl/g)).toHaveLength(2);
    expect(ROW).toContain('longTaskStopPress(longTaskStopStage({ armed, busy }))');
    expect(ROW).toContain('LONG_TASK_STOP_ARM_MS');
    expect(CSS).toContain('.wb-longTaskStop {');
    expect(CSS).toContain('.wb-longTaskStopSlot {');
    expect(CSS).toContain('.wb-longTaskStopArmed');
    expect(CSS).not.toContain('opacity: 0;');
    expect(CSS).toContain(".wb-longTaskHead:has([data-stop-state='armed']) .wb-longTaskTrail {");
  });

  it('★★ 停止请求之后、模块确认之前，行上说一句；模块确认了就收', () => {
    expect(ROW).toContain("stopFired && live && !busy && stopWhy === ''");
    expect(ROW).toContain('className="wb-longTaskStopPending"');
    expect(ROW).toContain('const [stopFired, setStopFired] = useState(false);');
  });

  it('★ 失败原因在展开体上面，不在最底下', () => {
    const problem = ROW.indexOf('className="wb-longTaskProblem"');
    const body = ROW.indexOf('className="wb-longTaskBody"');
    expect(problem).toBeGreaterThan(0);
    expect(body).toBeGreaterThan(problem);
  });
});

describe('长任务行：样式卫生', () => {
  it('★ 新样式在同一份 .css：零注释、颜色不写字面值', () => {
    for (const cls of [
      '.wb-longTaskHead {',
      '.wb-longTaskToggle {',
      '.wb-longTaskHeadline {',
      '.wb-longTaskSub {',
      '.wb-longTaskStep {',
      '.wb-longTaskMeta {',
      '.wb-longTaskStopPending {',
      '.wb-longTaskSteps {',
      '.wb-longTaskStepRow {',
      '.wb-longTaskStepText {',
      '.wb-longTaskStepLink {',
    ]) {
      expect(CSS).toContain(cls);
    }
    expect(CSS).not.toContain('/*');
    expect(CSS).not.toContain('#');
  });
});
