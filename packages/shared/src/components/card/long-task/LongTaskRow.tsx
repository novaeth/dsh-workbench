import type { FormEvent, MouseEvent } from 'react';
import {
  longTaskDot,
  longTaskIsLive,
  longTaskProgressIsValid,
  longTaskStopPress,
  longTaskStopStage,
  type LongTaskProgress,
  type LongTaskSegment,
  type LongTaskTreeStatus,
} from '../../../contract/long-task/tree.js';
import type { PresentationInterventionField as LongTaskInterventionField } from '../../../contract/long-task/presentation.js';
import {
  LongTaskInterventionActions,
  type LongTaskRowInterventionAction,
} from './LongTaskInterventionActions.js';
import { useLongTaskStopArm } from './long-task-stop-arm.js';
import { ProgressBar, type ProgressBarTone } from '../../feedback/ProgressBar.js';
import { Fragment, h, useState } from '../../../lib/react.js';
import {
  Button,
  IconChevronRightOutlineRegular,
  IconStopFillRegular,
  StateDot,
} from '@deepseek-ai/dsh-client-ui-primitives';
import './LongTaskRow.css';

/**
 * `LongTaskRow` 那颗两按停止钮的契约：确认之后真发的那一下、三句词、在飞与失败两态。
 * `label` 是没上膛时那颗钮的 aria-label（dsh 的词：`停止任务 {label}`）；`askLabel` 是上膛时那颗钮上显示的字（`确认停止`）；
 * `armedLabel` 是上膛时的 aria-label，不给就用 `askLabel`（`再次点击确认停止`）；`busy` = 这一趟正在被停、钮禁用；
 * `failed` 给了才在问题那行后面再画一行。
 */
export interface LongTaskRowStop {
  readonly onStop: () => void;
  readonly label: string;
  readonly askLabel: string;
  readonly armedLabel?: string | undefined;
  readonly busy?: boolean | undefined;
  readonly failed?: string | null | undefined;
  readonly pending?: string | undefined;
}

export interface LongTaskInterventionSubmit {
  readonly label: string;
  readonly busy?: boolean | undefined;
  readonly failed?: string | null | undefined;
  readonly onSubmit: (values: Readonly<Record<string, string>>) => void;
}

/**
 * 人工干预节点（`needs-human`）：要人做什么、为什么、行内动作，以及动作失败时那一行。
 * 需要人填结构化回执时给 `fields` 与 `submit`：每项一个 label + 输入框，提交把整份值交给 `submit.onSubmit`。
 */
export interface LongTaskRowIntervention {
  readonly title: string;
  readonly hint?: string | undefined;
  readonly actions?: readonly LongTaskRowInterventionAction[] | undefined;
  readonly fields?: readonly LongTaskInterventionField[] | undefined;
  readonly submit?: LongTaskInterventionSubmit | undefined;
  readonly failed?: string | null | undefined;
}

/**
 * `LongTaskRow` 的契约：状态、标题、问题、链接、登录钮，与最右边那颗可选的停止钮。
 */
export interface LongTaskRowProps {
  /** 六态之一，决定默认的点与「失败」那一块。 */
  readonly status: LongTaskTreeStatus;
  /** 这一行在干什么（一句话）。 */
  readonly headline: string;
  /** 当前步骤；运行中 / 停止后给，不给不画。 */
  readonly step?: string | undefined;
  /** 「耗时」那一行；给了 `durationText` 就不画它，老调用点照旧。 */
  readonly meta?: string | undefined;
  /** 第二行最右边那颗动作（列表里只留「去处理」，正文进详情）。 */
  readonly action?: { readonly label: string; readonly onPress: () => void } | undefined;
  /** 第二行开头一句说明（干预没有动作与字段时用它，替代空色块）。 */
  readonly hint?: string | undefined;
  /** 点标题时打开右列详情；给了就不再行内展开步骤。 */
  readonly onOpenDetail?: (() => void) | undefined;
  /** 这一行属于谁（`工作区 · 单元`）；多工作区时外层给，卡片里可以不给。 */
  readonly context?: string | undefined;
  /** 上下文的读屏名；不给就用上下文本身。 */
  readonly contextActionLabel?: string | undefined;
  /** 上下文可点时点它（多工作区时切过去）；不给就是一段纯文字。 */
  readonly onContextPress?: (() => void) | undefined;
  /** 紧凑耗时（56 分 / 2 分）；给了才画。 */
  readonly durationText?: string | undefined;
  /** 完整耗时，挂在右格的 `title` 上。 */
  readonly durationTitle?: string | undefined;
  /** 点的档位覆盖；不给就用 `longTaskDot(status)`。 */
  readonly dot?: 'done' | 'ongoing' | 'error' | 'idle' | 'warning' | undefined;
  /** 点的读屏文案；不给就不挂 `aria-label`。 */
  readonly dotLabel?: string | undefined;
  /** 紧凑档（默认 false）；进度条降到 4px，数字由调用点并进 `meta`。 */
  readonly dense?: boolean | undefined;
  /** 这一趟走到哪了；不合法或没给就一根条都不画。 */
  readonly progress?: LongTaskProgress | undefined;
  /** 分段进度；段数等于 `progress.total` 时按段画，否则退回连续条。 */
  readonly segments?: readonly LongTaskSegment[] | undefined;
  /** 进度条的读屏名；不给就不挂 `aria-label`。 */
  readonly progressLabel?: string | undefined;
  /** 失败原因；不给不画。 */
  readonly problem?: string | undefined;
  /** `needs-human` 时的「要人做什么」那一行与动作；不给不画。 */
  readonly intervention?: LongTaskRowIntervention | undefined;
  /** 行内紧凑版：标题与动作排成一行、动作走对话式的 ghost 按钮，不套盒子。 */
  readonly interventionInline?: boolean | undefined;
  /** 给了才在最右边画那颗两按停止钮；**不给就一个像素都不变**。`pending` 是「正在结束任务…」那句。 */
  readonly stop?: LongTaskRowStop | undefined;
  /** 这一趟已经在停、等模块收尾时那一句；给了常驻，不依赖本地点过停止钮。 */
  readonly pending?: string | undefined;
}

interface InterventionFormProps {
  readonly fields: readonly LongTaskInterventionField[];
  readonly submit: LongTaskInterventionSubmit;
}

function InterventionForm({ fields, submit }: InterventionFormProps) {
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const submitBusy = submit.busy === true;
  const requiredMissing = fields.some(
    (field) => field.required === true && (values[field.key] ?? '').trim() === '',
  );
  const submitFailed = submit.failed ?? '';

  const onSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (submitBusy || requiredMissing) return;
    submit.onSubmit({ ...values });
  };

  return (
    <Fragment>
      <form className="wb-longTaskForm" onSubmit={onSubmit}>
        <div className="wb-longTaskFields">
          {fields.map((field) => (
            <label className="wb-longTaskField" key={field.key}>
              <span className="wb-longTaskFieldLabel">
                {field.label}
                {field.required === true ? (
                  <span className="wb-longTaskFieldRequired" aria-hidden="true">
                    *
                  </span>
                ) : null}
              </span>
              <input
                className="wb-longTaskFieldInput"
                type={field.kind === 'secret' ? 'password' : 'text'}
                autoComplete="off"
                placeholder={field.placeholder}
                aria-required={field.required === true}
                value={values[field.key] ?? ''}
                onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
              />
            </label>
          ))}
        </div>
        <div className="wb-longTaskFormFoot">
          <Button type="submit" size="sm" variant="primary" disabled={submitBusy || requiredMissing}>
            {submit.label}
          </Button>
        </div>
      </form>
      {submitFailed === '' ? null : <p className="wb-longTaskNeedWhy">{submitFailed}</p>}
    </Fragment>
  );
}

function StopControl({
  stop,
  onFired,
}: {
  stop: LongTaskRowStop;
  onFired: () => void;
}) {
  const { armed, arm, disarm } = useLongTaskStopArm();
  const busy = stop.busy === true;

  const onPress = (): void => {
    const press = longTaskStopPress(longTaskStopStage({ armed, busy }));
    if (press === 'ignore') return;
    if (press === 'arm') {
      arm();
      return;
    }
    disarm();
    onFired();
    stop.onStop();
  };

  return (
    <button
      type="button"
      className={`wb-longTaskStop${armed ? ' wb-longTaskStopArmed' : ''}`}
      data-stop-state={longTaskStopStage({ armed, busy })}
      aria-label={armed ? stop.armedLabel ?? stop.askLabel : stop.label}
      disabled={busy}
      onClick={onPress}
      onBlur={disarm}
    >
      <IconStopFillRegular size={12} />
      {armed ? (
        <span className="wb-longTaskStopLabel">{stop.askLabel}</span>
      ) : null}
    </button>
  );
}

function InterventionNeed({
  intervention,
  inline,
}: {
  intervention: LongTaskRowIntervention;
  inline: boolean;
}) {
  const fields = intervention.fields ?? [];
  const submit = intervention.submit;
  const actions = intervention.actions ?? [];
  if (inline) {
    return (
      <section className="wb-longTaskNeedInlineRow" aria-label={intervention.title}>
        <span className="wb-longTaskNeedTitle">{intervention.title}</span>
        <LongTaskInterventionActions
          actions={actions}
          label={intervention.title}
          className="wb-longTaskNeedActionsInline"
          inline
        />
      </section>
    );
  }
  return (
    <section className="wb-longTaskNeed" aria-label={intervention.title}>
      <p className="wb-longTaskNeedHead">
        <span className="wb-longTaskNeedTitle">{intervention.title}</span>
        {intervention.hint === undefined ? null : (
          <span className="wb-longTaskNeedHint">{intervention.hint}</span>
        )}
      </p>
      <LongTaskInterventionActions
        actions={actions}
        label={intervention.title}
        className="wb-longTaskNeedActions"
      />
      {fields.length === 0 || submit === undefined ? null : (
        <InterventionForm fields={fields} submit={submit} />
      )}
      {intervention.failed === undefined || intervention.failed === null || intervention.failed === '' ? null : (
        <p className="wb-longTaskNeedWhy">{intervention.failed}</p>
      )}
    </section>
  );
}

function SubAction({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <span className="wb-longTaskSubAction">
      <Button type="button" size="sm" variant="outline" onClick={onPress}>
        {label}
      </Button>
    </span>
  );
}

/**
 * 长任务那一行：第一行状态点 + 标题 + 耗时，第二行当前步骤 + 进度 + 操作；步骤与回执都在右列详情。
 * 发布、扫描、迁移这类跑得久的事都用它，别自己画进度。
 * @returns 一行长任务。
 */
export function LongTaskRow(props: LongTaskRowProps) {
  const [stopFired, setStopFired] = useState(false);
  const live = longTaskIsLive(props.status);
  const dot = props.dot ?? longTaskDot(props.status);
  const step = props.step ?? '';
  const context = props.context ?? '';
  const hint = props.hint ?? '';
  const problem = props.problem ?? '';
  const stop = props.stop;
  const busy = stop?.busy === true;
  const stopWhy = stop?.failed ?? '';
  const pendingText =
    props.pending ??
    (stopFired && live && !busy && stopWhy === '' ? stop?.pending ?? '' : '');
  const progress =
    props.progress === undefined || !longTaskProgressIsValid(props.progress)
      ? undefined
      : props.progress;
  const progressTone: ProgressBarTone =
    props.status === 'ok'
      ? 'ok'
      : props.status === 'failed'
        ? 'bad'
        : props.status === 'stopped' || props.status === 'stopping'
          ? 'neutral'
          : props.status === 'needs-human'
            ? 'warn'
            : 'busy';

  const stepShown = step !== '' && !props.headline.includes(step);
  const trail = props.durationText ?? '';
  const metaText = props.meta ?? '';
  const showBar = progress !== undefined && props.status !== 'ok' && props.status !== 'stopped';
  const progressText =
    progress === undefined || props.status === 'ok'
      ? ''
      : `${String(progress.done)}/${String(progress.total)}`;

  const openDetail = props.onOpenDetail;
  const rowClick =
    openDetail === undefined
      ? undefined
      : (event: MouseEvent<HTMLDivElement>): void => {
          const target = event.target;
          if (target instanceof Element && target.closest('button, a, input, label, textarea, select') !== null) {
            return;
          }
          openDetail();
        };

  return (
    <div
      className={props.dense === true ? 'wb-longTask wb-longTaskDense' : 'wb-longTask'}
      data-clickable={openDetail === undefined ? undefined : ''}
      onClick={rowClick}
    >
      <div className="wb-longTaskHead">
        <button
          type="button"
          className="wb-longTaskToggle"
          disabled={props.onOpenDetail === undefined}
          onClick={props.onOpenDetail}
        >
          <span
            className="wb-longTaskDot"
            role={props.dotLabel === undefined ? undefined : 'img'}
            aria-label={props.dotLabel}
          >
            <StateDot state={dot} size={10} />
          </span>
          <span className="wb-longTaskHeadline">{props.headline}</span>
          {trail === '' ? null : (
            <span className="wb-longTaskTrail" title={props.durationTitle}>
              {trail}
            </span>
          )}
        </button>
        <span className="wb-longTaskStopSlot">
          {stop === undefined ? null : <StopControl stop={stop} onFired={() => setStopFired(true)} />}
        </span>
        {props.onOpenDetail === undefined ? (
          <span className="wb-longTaskChevronGap" aria-hidden="true" />
        ) : (
          <IconChevronRightOutlineRegular className="wb-longTaskChevron" size={14} aria-hidden="true" />
        )}
      </div>
      <div className="wb-longTaskSub">
        {context === '' ? null : props.onContextPress === undefined ? (
          <span className="wb-longTaskContext" title={context}>
            {context}
          </span>
        ) : (
          <button
            type="button"
            className="wb-longTaskContext wb-longTaskContextAction"
            title={context}
            aria-label={props.contextActionLabel ?? context}
            onClick={props.onContextPress}
          >
            {context}
          </button>
        )}
        {hint === '' ? null : (
          <span className="wb-longTaskHint" title={hint}>
            {hint}
          </span>
        )}
        {stepShown ? <span className="wb-longTaskStep">{step}</span> : null}
        {metaText === '' || trail !== '' ? null : (
          <span className="wb-longTaskMeta">{metaText}</span>
        )}
        {props.action === undefined ? null : (
          <SubAction label={props.action.label} onPress={props.action.onPress} />
        )}
      </div>
      {showBar ? (
        <div className="wb-longTaskProgress">
          <span className="wb-longTaskProgressTrack">
            <ProgressBar
              progress={progress}
              size={props.dense === true ? 4 : 6}
              tone={progressTone}
              {...(props.segments === undefined ? {} : { segments: props.segments })}
              {...(props.progressLabel === undefined ? {} : { label: props.progressLabel })}
            />
          </span>
          {progressText === '' ? null : (
            <span className="wb-longTaskProgressText">{progressText}</span>
          )}
        </div>
      ) : null}
      {problem === '' ? null : <p className="wb-longTaskProblem">{problem}</p>}
      {pendingText === '' ? null : <p className="wb-longTaskStopPending">{pendingText}</p>}
      {stopWhy === '' ? null : <p className="wb-longTaskStopWhy">{stopWhy}</p>}
      {props.intervention === undefined ? null : (
        <div className={props.interventionInline === true ? 'wb-longTaskNeedInline' : 'wb-longTaskNeedBlock'}>
          <InterventionNeed intervention={props.intervention} inline={props.interventionInline === true} />
        </div>
      )}
    </div>
  );
}
