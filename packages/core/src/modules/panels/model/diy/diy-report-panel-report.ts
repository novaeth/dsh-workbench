import type { PanelUnitReport } from '@dsh-workbench/shared/host-internal/unit';
import { clockStampOf } from '@dsh-workbench/shared/host-internal/runtime';
import { ageText, healthText, type SuiteHealth } from './diy-report-suite-health';

export function readText(read: PanelUnitReport['cards'][number], now: number): string {
  const when = `${clockStampOf(read.at)} · ${ageText(read.at, now)}`;
  if (read.phase === 'ready') return `${read.route} 已读取（${when}）`;
  if (read.phase === 'loading') return `${read.route} 正在读取（${when}）`;
  if (read.phase === 'idle') return `${read.route} 未在取数（${when}）`;
  const code = read.error?.code ?? 'unknown';
  const message = read.error?.message ?? '';
  return `${read.route} 读取失败（${code}）${message === '' ? '' : `：${message}`}（${when}）`;
}

export function renderPanel(options: {
  readonly root: string;
  readonly rows: readonly {
    readonly unit: string;
    readonly name: string;
    readonly health: SuiteHealth;
    readonly report?: PanelUnitReport;
  }[];
  readonly board: readonly string[];
  readonly at: number;
  readonly now: number;
}): string {
  const { root, rows, board, at, now } = options;
  const head = `工作区：${root}`;
  const note =
    at === 0
      ? '\n还没有面板运行态上报（面板没有取数或渲染记录）。请用户刷新一次页面后重调 workbench_diy_panel；仍无上报再按「面板未启用模块界面」查。'
      : `\n面板上有 ${String(board.length)} 个模块界面；运行态来自用户页面（最后一次上报 ${clockStampOf(at)}，${ageText(at, now)}）`;
  const body = rows.map((row) => {
    const title = `—— ${row.unit}${row.name === '' ? '' : `（${row.name}）`} · ${healthText(row.health)}`;
    const report = row.report;
    if (report === undefined) {
      return [title, `   未上报：请用户刷新一次页面后重调 workbench_diy_panel`].join('\n');
    }
    const reads = report.cards.slice(0, 6).map((one) => `   数据 · ${readText(one, now)}`);
    const more = report.cards.length > 6 ? [`   数据 · …还有 ${String(report.cards.length - 6)} 条`] : [];
    const crash =
      report.crash === undefined
        ? '   未发生崩溃'
        : `   发生过崩溃：${report.crash.reason}（${clockStampOf(report.crash.at)}，共 ${String(report.crash.count)} 次）`;
    return [title, ...reads, ...more, crash].join('\n');
  });
  return body.length === 0 ? `${head}${note}` : `${head}${note}\n${body.join('\n')}`;
}
