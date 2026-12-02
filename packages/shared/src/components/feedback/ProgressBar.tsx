import { h } from '../../lib/react.js';
import {
  LONG_TASK_SEGMENT_MAX,
  longTaskProgressIsValid,
  longTaskProgressPercent,
  type LongTaskProgress,
  type LongTaskSegment,
} from '../../contract/long-task/tree.js';
import './ProgressBar.css';

/**
 * 进度条的色档：与卡片指标的档位同一套令牌。
 */
export type ProgressBarTone = 'neutral' | 'ok' | 'warn' | 'bad' | 'busy';

/**
 * `ProgressBar` 的契约：走到哪、一共多少、多高、什么色。
 */
export interface ProgressBarProps {
  /** 进度：`done` / `total` 两个数。不合法时整根条不画。 */
  readonly progress: LongTaskProgress;
  /** 条高像素：6 是长任务与卡片指标档，4 是紧凑档，3 / 2 更紧。默认 4。 */
  readonly size?: 6 | 4 | 3 | 2;
  /** 色档，默认按「在走」取主色。 */
  readonly tone?: ProgressBarTone;
  /** 填充贴哪一头：`start` 从左往右长（进度），`end` 贴右边（剩余量）。默认 `start`。 */
  readonly align?: 'start' | 'end';
  /** 读屏用的名字；给了才挂读屏可见的进角色。 */
  readonly label?: string | undefined;
  /** 分段进度：段数等于 `progress.total` 时按段画（`tone` / `align` 不参与），否则退回连续条。 */
  readonly segments?: readonly LongTaskSegment[] | undefined;
}

const FILL: Readonly<Record<ProgressBarTone, string>> = {
  neutral: 'wb-progressFillNeutral',
  ok: 'wb-progressFillOk',
  warn: 'wb-progressFillWarn',
  bad: 'wb-progressFillBad',
  busy: 'wb-progressFillBusy',
};

/**
 * 一根进度条：轨道 + 填充，宽度按百分比。
 * @param props 进度、分段、条高、色档与读屏名。
 * @returns 有进度时是一根带 `progressbar` 角色的条；没有合法进度时什么都不画。
 */
export function ProgressBar({ progress, size = 4, tone = 'busy', align = 'start', label, segments }: ProgressBarProps) {
  if (!longTaskProgressIsValid(progress)) return null;
  const barProps = {
    role: 'progressbar' as const,
    'aria-valuemin': 0,
    'aria-valuemax': progress.total,
    'aria-valuenow': progress.done,
    'aria-valuetext': `${String(progress.done)}/${String(progress.total)}`,
    ...(label === undefined ? {} : { 'aria-label': label }),
  };
  const shownSegments =
    segments !== undefined &&
    segments.length > 1 &&
    segments.length === progress.total &&
    segments.length <= LONG_TASK_SEGMENT_MAX
      ? segments
      : undefined;
  if (shownSegments !== undefined) {
    return (
      <div className={`wb-progress wb-progressSegmented wb-progress-${String(size)}`} {...barProps}>
        {shownSegments.map((segment) => (
          <span
            key={segment.id}
            className="wb-progressSegment"
            data-state={segment.state}
            title={segment.title}
            aria-hidden="true"
          />
        ))}
      </div>
    );
  }
  const width = longTaskProgressPercent(progress) ?? 0;
  return (
    <div
      className={`wb-progress wb-progress-${String(size)}${align === 'end' ? ' wb-progressEnd' : ''}`}
      {...barProps}
    >
      <div
        className={`wb-progressFill ${FILL[tone]}`}
        style={{ width: `${String(width)}%` }}
      />
    </div>
  );
}
