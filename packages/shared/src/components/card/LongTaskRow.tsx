import type { FormEvent, MouseEvent, ReactNode } from 'react';
import {
  LONG_TASK_LINK_MAX,
  longTaskDot,
  longTaskIsLive,
  longTaskProgressIsValid,
  longTaskStateTone,
  longTaskStopPress,
  longTaskStopStage,
  LONG_TASK_STOP_ARM_MS,
  type LongTaskInterventionField,
  type LongTaskProgress,
  type LongTaskStatus,
  type LongTaskStepRow,
} from '../../contract/long-task.js';
import { ProgressBar, type ProgressBarTone } from '../feedback/ProgressBar.js';
import { Link } from '../layout/Link.js';
import { Fragment, h, useEffect, useState } from '../../lib/react.js';
import {
  Button,
  CodeBlock,
  DisclosureRow,
  IconChevronRightOutlineRegular,
  IconCodeOutlineRegular,
  IconStopFillRegular,
  StateDot,
} from '@deepseek-ai/dsh-client-ui-primitives';
import './LongTaskRow.css';

/**
 * 长任务行尾的一个链接：地址与文字。
 */
export interface LongTaskRowLink {
  readonly href: string;
  readonly text: string;
}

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

/**
 * 跑在 `needs-login` 时那颗「去登录」：文案与点击。
 */
export interface LongTaskRowLogin {
  readonly label: string;
  readonly onOpen: () => void;
}

/**
 * 人工干预节点上的一个动作：文案与点击；`busy` 为真时那颗钮禁用（请求在飞）。
 */
export interface LongTaskRowInterventionAction {
  readonly key: string;
  readonly label: string;
  readonly primary?: boolean | undefined;
  readonly busy?: boolean | undefined;
  readonly onPress: () => void;
}

interface InterventionSubmit {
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
  readonly submit?: InterventionSubmit | undefined;
  readonly failed?: string | null | undefined;
}

/**
 * `LongTaskRow` 的契约：状态、标题、问题、链接、登录钮，两处可展开的原始输出，与最右边那颗可选的停止钮。
 */
export interface LongTaskRowProps {
  /** 六态之一，决定默认的点与「失败」那一块。 */
  readonly status: LongTaskStatus;
  /** 这一行在干什么（一句话）。 */
  readonly headline: string;
  /** 当前步骤；运行中 / 停止后给，不给不画。 */
  readonly step?: string | undefined;
  /** 状态词 · 耗时那一行；给了 `stateLabel` / `durationText` 就不画它，老调用点照旧。 */
  readonly meta?: string | undefined;
  /** 布局：`row`（默认，列表里那一行）或 `detail`（右列详情那一面）。 */
  readonly layout?: 'row' | 'detail' | undefined;
  /** 详情的返回；不给就不画返回钮。 */
  readonly onBack?: (() => void) | undefined;
  /** 返回钮的读屏名。 */
  readonly backLabel?: string | undefined;
  /** 详情里三个分区标题；不给就不画标题。 */
  readonly detailTitles?:
    | { readonly intervention: string; readonly problem: string; readonly links: string }
    | undefined;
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
  /** 状态词（进行中 / 等你确认 / 失败…）；给了才画，按六态取色。 */
  readonly stateLabel?: string | undefined;
  /** 紧凑耗时（56 分 / 2 分）；给了才画在状态词右边。 */
  readonly durationText?: string | undefined;
  /** 完整耗时，挂在右格的 `title` 上。 */
  readonly durationTitle?: string | undefined;
  /** 点的档位覆盖；不给就用 `longTaskDot(status)`。 */
  readonly dot?: 'done' | 'ongoing' | 'error' | 'idle' | 'warning' | undefined;
  /** 点的读屏文案；不给就不挂 `aria-label`。 */
  readonly dotLabel?: string | undefined;
  /** 第几次重试那行的文案；只在 `attempt > 1` 时用，不给不画。 */
  readonly attemptLabel?: ((attempt: number) => string) | undefined;
  /** 紧凑档（默认 false）；进度条降到 2px，数字由调用点并进 `meta`。 */
  readonly dense?: boolean | undefined;
  /** 这一趟走到哪了；不合法或没给就一根条都不画。 */
  readonly progress?: LongTaskProgress | undefined;
  /** 计划里还没开始的步骤（只有给了计划才有）；展开时排在已发生的步骤后面。 */
  readonly pending?: readonly string[] | undefined;
  /** 进度条的读屏名；不给就不挂 `aria-label`。 */
  readonly progressLabel?: string | undefined;
  /** 失败原因；不给不画。 */
  readonly problem?: string | undefined;
  /** 行尾的链接，通常指向产物或日志。 */
  readonly links?: readonly LongTaskRowLink[] | undefined;
  /** 旧的纯文本步骤；只在没有 `history` 时作为回退画。 */
  readonly steps?: readonly string[] | undefined;
  /** 结构化步骤；有它就一行一步，每步的链接挂在行尾。 */
  readonly history?: readonly LongTaskStepRow[] | undefined;
  /** 原始输出；给了 `rawTitle` 才成一块可展开。 */
  readonly raw?: string | undefined;
  /** 步骤那块展开行的标题；`rawTitle` 同理是原始输出那块。 */
  readonly stepsTitle?: string | undefined;
  /** 原始输出那块展开行的标题；不给就不展开原始输出。 */
  readonly rawTitle?: string | undefined;
  /** 复制钮文案：给了才画复制钮；`copiedLabel` 是复制成功后那句。 */
  readonly copyLabel?: string | undefined;
  /** 复制成功后的文案；不给用默认。 */
  readonly copiedLabel?: string | undefined;
  /** `needs-login` 时那颗「去登录」；不给不画。 */
  readonly login?: LongTaskRowLogin | undefined;
  /** `needs-human` 时的「要人做什么」那一行与动作；不给不画。 */
  readonly intervention?: LongTaskRowIntervention | undefined;
  /** 给了才在最右边画那颗两按停止钮；**不给就一个像素都不变**。`pending` 是「已请求停止，等模块确认」那句。 */
  readonly stop?: LongTaskRowStop | undefined;
}

function RowLink({ href, text }: LongTaskRowLink) {
  return (
    <Link href={href} className="wb-longTaskLink">
      {text}
    </Link>
  );
}

const STEP_DOT: Readonly<
  Record<LongTaskStepRow['kind'], 'done' | 'ongoing' | 'error' | 'idle' | 'warning'>
> = {
  start: 'ongoing',
  succeed: 'done',
  fail: 'error',
  warn: 'warning',
  info: 'idle',
};

const HTTP_PATTERN = /^https?:\/\//i;

function StepRow({
  row,
  live,
  last,
  attemptLabel,
}: {
  readonly row: LongTaskStepRow;
  readonly live: boolean;
  readonly last: boolean;
  readonly attemptLabel?: ((attempt: number) => string) | undefined;
}) {
  const links = (row.links ?? [])
    .filter((link) => HTTP_PATTERN.test(link.href))
    .slice(0, LONG_TASK_LINK_MAX);
  const state = row.kind === 'start' ? (live && last ? 'ongoing' : 'idle') : STEP_DOT[row.kind];
  const attempt =
    row.attempt !== undefined && row.attempt > 1 && attemptLabel !== undefined
      ? attemptLabel(row.attempt)
      : undefined;
  const content = (
    <Fragment>
      <span className="wb-longTaskStepText">{row.text}</span>
      {links.map((link) => (
        <Link className="wb-longTaskStepLink" href={link.href} key={`${link.href}@${link.text}`}>
          {link.text}
        </Link>
      ))}
      {attempt === undefined ? null : <span className="wb-longTaskStepAttempt">{attempt}</span>}
    </Fragment>
  );
  if (row.kind === 'info') {
    return (
      <li className="wb-longTaskStepRow wb-longTaskStepDetail" data-kind="info">
        {content}
      </li>
    );
  }
  return (
    <li className="wb-longTaskStepRow" data-kind={row.kind}>
      <StateDot state={state} size={8} />
      {content}
    </li>
  );
}

function DumpBlock(props: {
  readonly icon: ReactNode;
  readonly title: string;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly children: ReactNode;
}) {
  return (
    <DisclosureRow
      className="wb-longTaskDump"
      icon={props.icon}
      title={props.title}
      open={props.open}
      expandable
      expandOnRowClick
      previewChevron
      onToggle={props.onToggle}
    >
      {props.children}
    </DisclosureRow>
  );
}

interface InterventionFormProps {
  readonly fields: readonly LongTaskInterventionField[];
  readonly submit: InterventionSubmit;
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
        {fields.map((field) => (
          <label className="wb-longTaskField" key={field.key}>
            <span className="wb-longTaskFieldLabel">
              {field.label}
              {field.required === true ? <span className="wb-longTaskFieldRequired">*</span> : null}
            </span>
            <input
              className="wb-longTaskFieldInput"
              type={field.kind === 'secret' ? 'password' : 'text'}
              autoComplete="off"
              placeholder={field.placeholder}
              value={values[field.key] ?? ''}
              onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
            />
          </label>
        ))}
        <Button type="submit" size="sm" variant="primary" disabled={submitBusy || requiredMissing}>
          {submit.label}
        </Button>
      </form>
      {submitFailed === '' ? null : <p className="wb-longTaskNeedWhy">{submitFailed}</p>}
    </Fragment>
  );
}

function StopControl({ stop, onFired }: { stop: LongTaskRowStop; onFired: () => void }) {
  const [armed, setArmed] = useState(false);
  const busy = stop.busy === true;

  useEffect(() => {
    if (!armed) return undefined;
    const timer = setTimeout(() => setArmed(false), LONG_TASK_STOP_ARM_MS);
    return () => clearTimeout(timer);
  }, [armed]);

  const onPress = (): void => {
    const press = longTaskStopPress(longTaskStopStage({ armed, busy }));
    if (press === 'ignore') return;
    if (press === 'arm') {
      setArmed(true);
      return;
    }
    setArmed(false);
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
      onBlur={() => setArmed(false)}
    >
      <IconStopFillRegular size={12} />
      {armed ? <span className="wb-longTaskStopLabel">{stop.askLabel}</span> : null}
    </button>
  );
}

function InterventionNeed({ intervention }: { intervention: LongTaskRowIntervention }) {
  const fields = intervention.fields ?? [];
  const submit = intervention.submit;
  return (
    <Fragment>
      <p className="wb-longTaskNeed">
        <span className="wb-longTaskNeedTitle">{intervention.title}</span>
        {intervention.hint === undefined ? null : (
          <span className="wb-longTaskNeedHint">{intervention.hint}</span>
        )}
        {(intervention.actions ?? []).map((action) => (
          <Button
            key={action.key}
            type="button"
            size="sm"
            variant={action.primary === true ? 'primary' : 'outline'}
            disabled={action.busy === true}
            onClick={action.onPress}
          >
            {action.label}
          </Button>
        ))}
      </p>
      {fields.length === 0 || submit === undefined ? null : (
        <InterventionForm fields={fields} submit={submit} />
      )}
      {intervention.failed === undefined || intervention.failed === null || intervention.failed === '' ? null : (
        <p className="wb-longTaskNeedWhy">{intervention.failed}</p>
      )}
    </Fragment>
  );
}

function StateWord({
  state,
  tone,
}: {
  state: string;
  tone: ReturnType<typeof longTaskStateTone>;
}) {
  return state === '' ? null : (
    <span className="wb-longTaskState" data-tone={tone}>
      {state}
    </span>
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

function StepsList({
  history,
  pending,
  live,
  attemptLabel,
}: {
  history: readonly LongTaskStepRow[];
  pending: readonly string[];
  live: boolean;
  attemptLabel?: ((attempt: number) => string) | undefined;
}) {
  return (
    <ul className="wb-longTaskSteps">
      {history.map((row, index) => (
        <StepRow
          key={`${String(index)}:${row.text}`}
          row={row}
          live={live}
          last={index === history.length - 1}
          {...(attemptLabel === undefined ? {} : { attemptLabel })}
        />
      ))}
      {pending.map((text) => (
        <li className="wb-longTaskStepRow" data-kind="pending" key={`pending:${text}`}>
          <StateDot state="idle" size={8} />
          <span className="wb-longTaskStepText">{text}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * 长任务那一行：第一行状态点 + 标题 + 状态标签 + 耗时，第二行当前步骤 + 进度 + 操作；步骤收在可展开里。
 * 发布、扫描、迁移这类跑得久的事都用它，别自己画进度。
 * @returns 一行长任务。
 */
export function LongTaskRow(props: LongTaskRowProps) {
  const [stepsOpen, setStepsOpen] = useState(props.status === 'failed' && props.dense !== true);
  const [rawOpen, setRawOpen] = useState(false);
  const [stopFired, setStopFired] = useState(false);
  const failed = props.status === 'failed';
  const live = longTaskIsLive(props.status);
  const dot = props.dot ?? longTaskDot(props.status);
  const step = props.step ?? '';
  const context = props.context ?? '';
  const hint = props.hint ?? '';
  const history = props.history ?? [];
  const problem = props.problem ?? '';
  const raw = (props.raw ?? '').trim();
  const steps = props.steps ?? [];
  const pending = (props.pending ?? []).filter((text) => text.trim() !== '');
  const stop = props.stop;
  const busy = stop?.busy === true;
  const stopWhy = stop?.failed ?? '';
  const stopPending =
    stopFired && live && !busy && stopWhy === '' ? stop?.pending ?? '' : '';
  const progress =
    props.progress === undefined || !longTaskProgressIsValid(props.progress)
      ? undefined
      : props.progress;
  const progressTone: ProgressBarTone =
    props.status === 'ok'
      ? 'ok'
      : props.status === 'failed'
        ? 'bad'
        : props.status === 'stopped'
          ? 'neutral'
          : props.status === 'needs-human' || props.status === 'needs-login'
            ? 'warn'
            : 'busy';

  useEffect(() => {
    if (failed && props.dense !== true) setStepsOpen(true);
  }, [failed, props.dense]);

  const expandable =
    props.stepsTitle !== undefined && (history.length > 0 || steps.length > 0 || pending.length > 0);
  const stepShown = step !== '' && !props.headline.includes(step);
  const state = props.stateLabel ?? '';
  const trail = props.durationText ?? '';
  const stateTone = longTaskStateTone(props.status);
  const metaText = props.meta ?? '';
  const showBar = progress !== undefined && props.status !== 'ok' && props.status !== 'stopped';
  const progressText =
    progress === undefined || props.status === 'ok'
      ? ''
      : `${String(progress.done)}/${String(progress.total)}`;

  if (props.layout === 'detail') {
    const titles = props.detailTitles;
    const links = props.links ?? [];
    return (
      <article className="wb-longTaskDetail">
        <header className="wb-longTaskDetailHead">
          {props.onBack === undefined ? null : (
            <button
              type="button"
              className="wb-longTaskBack"
              aria-label={props.backLabel ?? ''}
              onClick={props.onBack}
            >
              ←
            </button>
          )}
          <h1 className="wb-longTaskDetailTitle">{props.headline}</h1>
          {stop === undefined ? null : <StopControl stop={stop} onFired={() => setStopFired(true)} />}
        </header>
        {context === '' ? null : (
          <p className="wb-longTaskDetailMeta" title={context}>
            {context}
          </p>
        )}
        <div className="wb-longTaskDetailStat">
          <StateWord state={state} tone={stateTone} />
          <span className="wb-longTaskDetailTrail" title={props.durationTitle}>
            {trail}
          </span>
          {progressText === '' ? null : <span className="wb-longTaskDetailCount">{progressText}</span>}
        </div>
        {progress === undefined ? null : (
          <div className="wb-longTaskDetailBar">
            <ProgressBar
              progress={progress}
              size={4}
              tone={progressTone}
              {...(props.progressLabel === undefined ? {} : { label: props.progressLabel })}
            />
          </div>
        )}
        {stopPending === '' ? null : <p className="wb-longTaskStopPending">{stopPending}</p>}
        {stopWhy === '' ? null : <p className="wb-longTaskStopWhy">{stopWhy}</p>}
        {props.intervention === undefined ? null : (
          <section className="wb-longTaskDetailSection">
            {titles === undefined ? null : (
              <h2 className="wb-longTaskDetailHeading">{titles.intervention}</h2>
            )}
            <InterventionNeed intervention={props.intervention} />
          </section>
        )}
        {problem === '' ? null : (
          <section className="wb-longTaskDetailSection">
            {titles === undefined ? null : (
              <h2 className="wb-longTaskDetailHeading">{titles.problem}</h2>
            )}
            <p className="wb-longTaskProblem">{problem}</p>
          </section>
        )}
        {links.length === 0 ? null : (
          <section className="wb-longTaskDetailSection">
            {titles === undefined ? null : (
              <h2 className="wb-longTaskDetailHeading">{titles.links}</h2>
            )}
            <div className="wb-longTaskDetailLinks">
              {links.map((link) => (
                <RowLink href={link.href} key={`${link.text}@${link.href}`} text={link.text} />
              ))}
            </div>
          </section>
        )}
        {history.length === 0 && pending.length === 0 && steps.length === 0 ? null : (
          <section className="wb-longTaskDetailSection">
            {props.stepsTitle === undefined ? null : (
              <h2 className="wb-longTaskDetailHeading">{props.stepsTitle}</h2>
            )}
            {history.length === 0 ? (
              <ul className="wb-longTaskSteps">
                {steps.map((text, index) => (
                  <li className="wb-longTaskStepRow" key={`${String(index)}:${text}`}>
                    <span className="wb-longTaskStepText">{text}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <StepsList
                history={history}
                pending={pending}
                live={live}
                attemptLabel={props.attemptLabel}
              />
            )}
          </section>
        )}
        {raw === '' || props.rawTitle === undefined ? null : (
          <section className="wb-longTaskDetailSection">
            <DumpBlock
              icon={<IconCodeOutlineRegular size={14} />}
              title={props.rawTitle}
              open={rawOpen}
              onToggle={() => setRawOpen(!rawOpen)}
            >
              <CodeBlock
                code={raw}
                className="wb-longTaskDump"
                showHeader={props.copyLabel !== undefined}
                copyLabel={props.copyLabel ?? ''}
                copiedLabel={props.copiedLabel ?? ''}
              />
            </DumpBlock>
          </section>
        )}
      </article>
    );
  }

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
      <div className="wb-longTaskHead" data-expanded={expandable && stepsOpen ? '' : undefined}>
        <button
          type="button"
          className="wb-longTaskToggle"
          aria-expanded={props.onOpenDetail === undefined && expandable ? stepsOpen : undefined}
          disabled={props.onOpenDetail === undefined && !expandable}
          onClick={props.onOpenDetail ?? (() => setStepsOpen((value) => !value))}
        >
          <span
            className="wb-longTaskDot"
            role={props.dotLabel === undefined ? undefined : 'img'}
            aria-label={props.dotLabel}
          >
            <StateDot state={dot} size={10} />
          </span>
          <span className="wb-longTaskHeadline">{props.headline}</span>
          <StateWord state={state} tone={stateTone} />
          <span className="wb-longTaskTrail" title={props.durationTitle}>
            {trail}
          </span>
        </button>
        <span className="wb-longTaskStopSlot">
          {stop === undefined ? null : <StopControl stop={stop} onFired={() => setStopFired(true)} />}
        </span>
        {expandable || props.onOpenDetail !== undefined ? (
          <IconChevronRightOutlineRegular className="wb-longTaskChevron" size={12} aria-hidden="true" />
        ) : (
          <span className="wb-longTaskChevronGap" aria-hidden="true" />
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
        {metaText === '' || state !== '' || trail !== '' ? null : (
          <span className="wb-longTaskMeta">{metaText}</span>
        )}
        {progressText === '' ? null : <span className="wb-longTaskProgressText">{progressText}</span>}
        {(props.links ?? []).map((link) => (
          <RowLink href={link.href} key={`${link.text}@${link.href}`} text={link.text} />
        ))}
        {props.action === undefined ? null : (
          <SubAction label={props.action.label} onPress={props.action.onPress} />
        )}
        {props.login === undefined ? null : (
          <SubAction label={props.login.label} onPress={props.login.onOpen} />
        )}
      </div>
      {showBar ? (
        <div className="wb-longTaskProgress">
          <ProgressBar
            progress={progress}
            size={props.dense === true ? 2 : 4}
            tone={progressTone}
            {...(props.progressLabel === undefined ? {} : { label: props.progressLabel })}
          />
        </div>
      ) : null}
      {problem === '' ? null : <p className="wb-longTaskProblem">{problem}</p>}
      {stopPending === '' ? null : <p className="wb-longTaskStopPending">{stopPending}</p>}
      {props.intervention === undefined ? null : (
        <div className="wb-longTaskNeedBlock">
          <InterventionNeed intervention={props.intervention} />
        </div>
      )}
      {stopWhy === '' ? null : <p className="wb-longTaskStopWhy">{stopWhy}</p>}
      {props.onOpenDetail !== undefined || !expandable || !stepsOpen ? null : (
        <div className="wb-longTaskBody">
          {history.length === 0 && pending.length === 0 ? (
            <CodeBlock
              code={steps.join('\n')}
              className="wb-longTaskDump"
              showHeader={props.copyLabel !== undefined}
              copyLabel={props.copyLabel ?? ''}
              copiedLabel={props.copiedLabel ?? ''}
            />
          ) : (
            <StepsList
              history={history}
              pending={pending}
              live={live}
              attemptLabel={props.attemptLabel}
            />
          )}
        </div>
      )}
      {raw === '' || props.rawTitle === undefined ? null : (
        <DumpBlock
          icon={<IconCodeOutlineRegular size={14} />}
          title={props.rawTitle}
          open={rawOpen}
          onToggle={() => setRawOpen(!rawOpen)}
        >
          <CodeBlock
            code={raw}
            className="wb-longTaskDump"
            showHeader={props.copyLabel !== undefined}
            copyLabel={props.copyLabel ?? ''}
            copiedLabel={props.copiedLabel ?? ''}
          />
        </DumpBlock>
      )}
    </div>
  );
}
