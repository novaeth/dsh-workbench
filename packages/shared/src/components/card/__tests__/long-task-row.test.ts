import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string =>
  readFileSync(new URL(name, HERE), 'utf8').replaceAll('\r\n', '\n');

const ROW = read('long-task/LongTaskRow.tsx');
const NEED = read('long-task/LongTaskNeedBlock.tsx');
const NEED_CSS = read('long-task/LongTaskNeedBlock.module.css');
const ARM = read('long-task/long-task-stop-arm.ts');
const CSS = read('long-task/LongTaskRow.css');
const VIEW = readFileSync(
  new URL('../../../../../core/src/shared/components/long-task/SchemaLongTaskView.tsx', import.meta.url),
  'utf8',
);

describe('长任务行：两行式头部', () => {
  it('★★ 第一行：状态点 + 标题 + 耗时 + 详情箭头；第二行：步骤 + 进度 + 操作', () => {
    expect(ROW).toContain('className="wb-longTaskHead"');
    expect(ROW).toContain('className="wb-longTaskToggle"');
    expect(ROW).toContain('className="wb-longTaskHeadline"');
    expect(ROW).toContain('className="wb-longTaskSub"');
    expect(ROW).toContain('<IconChevronRightOutlineRegular');
    expect(ROW).toContain('disabled={props.onOpenDetail === undefined}');
    expect(ROW).toContain('onClick={props.onOpenDetail}');
    expect(CSS).toContain('.wb-longTaskHead {');
    expect(CSS).toContain('.wb-longTaskToggle {');
    expect(CSS).toContain('.wb-longTaskHeadline {');
    expect(CSS).toContain('.wb-longTaskSub {');
    expect(CSS).not.toContain('[data-expanded]');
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

  it('★★ 状态词整条去掉，只留耗时；完整耗时挂在 title 上', () => {
    expect(ROW).not.toContain('StateWord');
    expect(ROW).not.toContain('stateLabel');
    expect(CSS).not.toContain('.wb-longTaskState {');
    expect(ROW).toContain('className="wb-longTaskTrail" title={props.durationTitle}');
    expect(CSS).toContain('.wb-longTaskTrail {');
    expect(CSS).toContain('min-width: calc(var(--wb-len-72) + var(--wb-len-4));');
    expect(CSS).not.toContain('min-height: var(--wb-len-48);');
    expect(CSS).not.toContain('min-height: var(--wb-len-44);');
    expect(CSS).toContain('justify-content: center;');
    expect(CSS).toContain('.wb-longTaskDense {');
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
    expect(VIEW).toContain('elapsedOf(row, live, now)');
    expect(VIEW).not.toContain('stateLabel');
    expect(VIEW).toContain('durationTitle');
  });

});

describe('长任务行：进度与展开', () => {
  it('★★ 进度条只在活着 / 失败时画；完成与停止不画条，数字仍在第二行', () => {
    expect(ROW).toContain('const showBar = progress !== undefined');
    expect(ROW).toContain("props.status !== 'ok' && props.status !== 'stopped'");
    expect(ROW).toContain('<ProgressBar');
    expect(ROW).toContain('size={props.dense === true ? 4 : 6}');
    expect(ROW).toContain('className="wb-longTaskProgressText"');
    expect(CSS).toContain('.wb-longTaskProgressText {');
    expect(CSS).toContain('font-variant-numeric: tabular-nums');
  });

  it('★★ 分段进度从快照的叶子阶段来，行只把段透传给条', () => {
    expect(ROW).toContain('readonly segments?: readonly LongTaskSegment[]');
    expect(ROW).toContain('props.segments === undefined ? {} : { segments: props.segments }');
    expect(VIEW).toContain('segments: longTaskSegmentsOf(row.snapshot)');
    expect(VIEW).toContain('longTaskSegmentsOf');
  });

  it('★★ 行内不再展开：步骤、计划、回执、原始输出都只在详情里画', () => {
    expect(ROW).not.toContain('stepsOpen');
    expect(ROW).not.toContain('const expandable =');
    expect(ROW).not.toContain('className="wb-longTaskBody"');
    expect(ROW).not.toContain('<StepsList');
    expect(ROW).not.toContain('props.history');
    expect(ROW).not.toContain('CodeBlock');
    expect(CSS).not.toContain('.wb-longTaskSteps {');
    expect(CSS).not.toContain('.wb-longTaskDump {');
  });
});

describe('长任务行：干预与停止', () => {
  it('★★ 干预块是块，不是一行；动作与回执都在块里', () => {
    expect(ROW).toContain("'wb-longTaskNeedBlock'");
    expect(ROW).toContain('interventionInline');
    expect(ROW).toContain('<LongTaskNeedBlock intervention={intervention} />');
    expect(NEED).toContain('LongTaskInterventionActions');
    expect(NEED).toContain('data-need-bare');
    expect(NEED_CSS).toContain('.form {');
    expect(CSS).toContain('.wb-longTaskNeedBlock {');
    expect(CSS).toContain('.wb-longTaskNeedBlock {\n  margin: var(--wb-len-6) 0 0;');
    expect(CSS).toContain('background: var(--dsw-alias-bg-layer-2);');
  });

  it('★★ 停止钮常驻固定槽：非 live 只留空槽，静止灰、hover / focus 红，两按确认', () => {
    expect(ROW).toContain('const stop = props.stop;');
    expect(ROW).toContain('<span className="wb-longTaskStopSlot">');
    expect(ROW).toContain('stop === undefined ? null : <StopControl');
    expect(ROW.match(/<StopControl/g)).toHaveLength(1);
    expect(ROW).toContain('useLongTaskStopControl(');
    expect(ROW).toContain('{...control.bind}');
    expect(ROW).not.toContain('useLongTaskStopArm()');
    expect(ARM).toContain('LONG_TASK_STOP_ARM_MS');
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
    expect(ROW).toContain('const pendingText =');
    expect(ROW).toContain('props.pending ??');
  });

  it('★ 进度条与它下面那句（失败原因 / 正在结束任务）之间不留空：条自己只留 2px，下一行归零', () => {
    expect(CSS).toMatch(/\.wb-longTaskProgress\s*\{[^}]*margin-bottom:\s*var\(--wb-len-2\)/);
    expect(CSS).toContain('.wb-longTaskProgress + .wb-longTaskProblem');
    expect(CSS).toContain('.wb-longTaskProgress + .wb-longTaskStopPending');
    expect(CSS).toContain('.wb-longTaskProgress + .wb-longTaskStopWhy');
  });

  it('★★ 行内紧凑干预：标题与动作排成一行，动作走 ghost（链接作风）、不套盒子', () => {
    expect(ROW).toContain('interventionInline');
    expect(ROW).toContain('className="wb-longTaskNeedInlineRow"');
    expect(ROW).toContain('className="wb-longTaskNeedActionsInline"');
    expect(CSS).toContain('.wb-longTaskNeedInlineRow {');
    expect(CSS).toContain('.wb-longTaskNeedActionsInline > button {');
    expect(CSS).toMatch(/\.wb-longTaskNeedActionsInline > button \{[^}]*color: var\(--dsw-alias-label-secondary\)/);
    expect(CSS).toMatch(/\.wb-longTaskNeedActionsInline \{[^}]*margin-left: auto/);
    expect(CSS).not.toContain('var(--dsw-alias-label-link)');
  });

  it('★ 第二行那句只在真没地方时才省略：不许给它 50% 的死上限', () => {
    expect(CSS).toContain('.wb-longTaskContext {');
    expect(CSS).not.toContain('max-width: 50%;');
    expect(CSS).toMatch(/\.wb-longTaskContext \{[^}]*text-overflow: ellipsis/);
    expect(CSS).toMatch(/\.wb-longTaskContext \{[^}]*min-width: 0/);
  });

  it('★ 失败原因在干预块上面，不在最底下', () => {
    const problem = ROW.indexOf('className="wb-longTaskProblem"');
    const need = ROW.indexOf("'wb-longTaskNeedBlock'");
    expect(problem).toBeGreaterThan(0);
    expect(need).toBeGreaterThan(problem);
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
      '.wb-longTaskProgressText {',
      '.wb-longTaskNeedBlock {',
    ]) {
      expect(CSS).toContain(cls);
    }
    expect(CSS).not.toContain('/*');
    expect(CSS).not.toContain('#');
  });
});
