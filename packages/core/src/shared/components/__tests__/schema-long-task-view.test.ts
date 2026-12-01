import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8').replaceAll('\r\n', '\n');

const VIEW = read('long-task/SchemaLongTaskView.tsx');
const INTERVENTION = read('long-task/long-task-intervention.ts');
const FORMAT = read('long-task/long-task-format.ts');
const CARD = read('SchemaCard.tsx');
const CARD_VIEW = read('SchemaCardView.tsx');
const EXTERNAL = read('../hooks/use-external-actions.ts');
const WIRING = read('../hooks/use-long-task.ts');
const HANDLERS = read('long-task/long-task-handlers.ts');
const LINKS = read('long-task/long-task-links.ts');

describe('needs-human 投影成行上的一块（接线，node 环境读源码断言）', () => {
  it('★★ 旧 needs-login 那一支一个字没动：还是那条判定、那颗「去登录」', () => {
    expect(VIEW).toContain('const loginUrl = row.loginUrl;');
    expect(VIEW).toContain("row.status === 'needs-login' && loginUrl !== undefined");
    expect(VIEW).toContain("{ label: t('longTask.login'), onOpen: () => onLogin(loginUrl) }");
    expect(VIEW).toContain('...(login === undefined ? {} : { login }),');
  });

  it('★★ 干预那一块只有一份实现：视图与详情共用 long-task-intervention', () => {
    expect(VIEW).toContain("import { interventionOf } from './long-task-intervention';");
    expect(INTERVENTION).toContain("if (row.status !== 'needs-human' || intervention === undefined) return undefined;");
    expect(INTERVENTION).toContain('const actions: LongTaskRowInterventionAction[] = [];');
  });

  it('★★ label 缺省走 i18n：open-url 用 longTask.act.open，copy 用 longTask.act.copy', () => {
    expect(INTERVENTION).toContain("label: action.label ?? t('longTask.act.open'),");
    expect(INTERVENTION).toContain(
      "label: handlers.copied === action.text ? t('env.copied') : action.label ?? t('longTask.act.copy'),",
    );
  });

  it('★★ 第一个画出来的 open-url 是 primary，后面那颗让位；copy 不做主按钮', () => {
    expect(INTERVENTION).toContain('...(primary ? { primary: true } : {}),');
    expect(INTERVENTION).toContain('primary = false;');
    expect(INTERVENTION).toContain('let primary = true;');
  });

  it('★★ 只放行 ^https?://：不合法就不画那颗钮（空 URL 不再有死按钮）', () => {
    expect(INTERVENTION).toContain('const URL_PATTERN = /^https?:\\/\\//i;');
    expect(INTERVENTION).toContain('if (!URL_PATTERN.test(action.url)) return;');
  });

  it('★ 没有 actions 也合法：只画标题（actions 键不出现）', () => {
    expect(INTERVENTION).toContain('title: intervention.title,');
    expect(INTERVENTION).toContain('...(actions.length === 0 ? {} : { actions }),');
    expect(INTERVENTION).toContain('...(intervention.hint === undefined ? {} : { hint: intervention.hint }),');
  });

  it('★★ 可重查的行追加「我处理完了」：key / 文案 / busy 跟 rechecking 走、onPress 调 onRecheck', () => {
    expect(INTERVENTION).toContain('if (row.resumable === true) {');
    expect(INTERVENTION).toContain('key: `${row.id}:handled`,');
    expect(INTERVENTION).toContain("label: t('longTask.handled'),");
    expect(INTERVENTION).toContain('busy: handlers.rechecking === row.id,');
    expect(INTERVENTION).toContain('onPress: () => handlers.onRecheck(row.id),');
  });

  it('★★ recheckFailed 非空才往 intervention 上传 failed（照 stopFailed 那条）', () => {
    expect(INTERVENTION).toContain('...(handlers.recheckFailed === null ? {} : { failed: handlers.recheckFailed }),');
  });

  it('★★ 有 fields 且 answerable 才带表单：声明照抄、submit 调 onAnswer(id, values)、failed 透传', () => {
    expect(INTERVENTION).toContain('const fields = intervention.fields ?? [];');
    expect(INTERVENTION).toContain('const withForm = row.answerable === true && fields.length > 0;');
    expect(INTERVENTION).toContain("label: intervention.submitLabel ?? t('longTask.submit'),");
    expect(INTERVENTION).toContain('busy: handlers.answering === row.id,');
    expect(INTERVENTION).toContain('failed: handlers.answerFailed,');
    expect(INTERVENTION).toContain(
      'onSubmit: (values: Readonly<Record<string, string>>) => handlers.onAnswer(row.id, values),',
    );
  });

  it('★★ 行内那块：没有详情入口时把干预整块画出来，有入口就收成「去处理」', () => {
    expect(VIEW).toContain('const inlineIntervention =');
    expect(VIEW).toContain('...(inlineIntervention === undefined ? {} : { intervention: inlineIntervention }),');
    expect(VIEW).toContain("label: t('longTask.act.open'),");
    expect(VIEW).toContain('onPress: () => onOpenDetail(row),');
  });
});

describe('open-url / copy 只有一份实现：useExternalActions 供 BlockerState 与长任务行共用', () => {
  it('★★ open：先撤上一次回跳监听，再开窗，再挂新的（回来 onRetry）', () => {
    expect(EXTERNAL).toContain('watch.current?.();');
    expect(EXTERNAL).toContain("window.open(url, '_blank', 'noopener')");
    expect(EXTERNAL).toContain('watch.current = watchLoginReturn({ onRetry: () => returnRef.current() });');
  });

  it('★★ copy：writeClipboard 成功后 1.5s 「已复制」再落回', () => {
    expect(EXTERNAL).toContain('void writeClipboard(text).then((ok) => {');
    expect(EXTERNAL).toContain('setCopied(text);');
    expect(EXTERNAL).toContain('setTimeout(() => setCopied(null), 1500);');
    expect(EXTERNAL).toContain('return { copied, open, copy };');
  });

  it('★★ 卸载时撤掉回跳监听（旧 useCardLongTasks 那条 cleanup 的责任没丢）', () => {
    expect(EXTERNAL).toContain('watch.current = null;');
  });

  it('★★ BlockerState 那条路行为不变：copy 走 copy，open-url 走 open，run-fix/retry 原样', () => {
    expect(EXTERNAL).toContain('export function useExternalActions(');
    expect(WIRING).toContain("import { useExternalActions } from './use-external-actions';");
    expect(read('../hooks/use-blocker-actions.ts')).toContain(
      'const external = useExternalActions(() => retryRef.current());',
    );
  });
});

describe('SchemaCard / SchemaCardView：两条卡片路径都接上 openExternal 与 copyText', () => {
  it('★★ 读写接线收到一份共用实现里：SchemaCard 只拿 wiring.feed / open / copy', () => {
    expect(WIRING).toContain('const external = useExternalActions(feed.refresh);');
    expect(WIRING).toContain('return { feed, open, copy: external.copy, copied: external.copied };');
    expect(CARD).toContain('return useLongTaskWiring({');
    expect(CARD).toContain('const longTasks = wiring.feed;');
  });

  it('★★ 开 URL 前仍然只放行 ^https?://（旧的 openLogin 守卫没丢）', () => {
    expect(WIRING).toContain('if (!WIRING_URL_PATTERN.test(url)) return;');
    expect(WIRING).toContain('const WIRING_URL_PATTERN = /^https?:');
  });

  it('★★ FrameCard 直连 SchemaLongTaskView：回调由共用的那支一次给全', () => {
    expect(CARD).toContain('...longTaskHandlers(wiring, props.t),');
    expect(HANDLERS).toContain('onLogin: wiring.open,');
    expect(HANDLERS).toContain('onOpenUrl: wiring.open,');
    expect(HANDLERS).toContain('onCopy: wiring.copy,');
    expect(HANDLERS).toContain('copied: wiring.copied,');
  });

  it('★★ ReadCard 经 SchemaCardView：props 只做加法', () => {
    expect(CARD).toContain('const handlers = longTaskHandlers(wiring, props.t);');
    expect(CARD).toContain('onLongTaskLogin: handlers.onLogin,');
    expect(CARD).toContain('onLongTaskOpenUrl: handlers.onOpenUrl,');
    expect(CARD).toContain('onLongTaskCopy: handlers.onCopy,');
    expect(CARD).toContain('longTaskCopied: handlers.copied,');
  });

  it('★★ 两条路径都接上 recheck / answer（props 只加法、缺省空回调）', () => {
    expect(HANDLERS).toContain('rechecking: feed.rechecking,');
    expect(HANDLERS).toContain('recheckFailed: feed.recheckFailed,');
    expect(HANDLERS).toContain('answering: feed.answering,');
    expect(HANDLERS).toContain('answerFailed: feed.answerFailed,');
    expect(CARD_VIEW).toContain('readonly longTaskRechecking?: string | null | undefined;');
    expect(CARD_VIEW).toContain('readonly onLongTaskAnswer?:');
    expect(CARD_VIEW).toContain('onRecheck: onLongTaskRecheck ?? (() => {}),');
    expect(CARD_VIEW).toContain('onAnswer: onLongTaskAnswer ?? (() => {}),');
  });
});

describe('行本身只回答「现在要不要我」', () => {
  it('★★ 七态都有读屏词；点的 warning 覆盖与左栏一致', () => {
    expect(VIEW).toContain("running: 'longTask.state.running',");
    expect(VIEW).toContain("stopping: 'longTask.state.stopping',");
    expect(VIEW).toContain("'needs-human': 'longTask.state.needsHuman',");
    expect(VIEW).toContain("'needs-login': 'longTask.state.needsLogin',");
    expect(VIEW).toContain("stopped: 'longTask.state.stopped',");
    expect(VIEW).toContain("ok: 'longTask.state.ok',");
    expect(VIEW).toContain("failed: 'longTask.state.failed',");
    expect(VIEW).toContain(
      "row.status === 'needs-human' || row.status === 'needs-login' ? 'warning' : undefined",
    );
    expect(VIEW).toContain('dotLabel: t(STATE_KEYS[row.status]),');
  });

  it('★★ 耗时只有紧凑一档，完整耗时挂 title；格式化收进 long-task-format', () => {
    expect(VIEW).toContain('elapsedOf(row, live, now)');
    expect(VIEW).toContain('compactDuration(t, elapsed)');
    expect(VIEW).toContain('fullDurationText(t, elapsed)');
    expect(FORMAT).toContain("t('longTask.duration.hourMin', { h: hours, m: minutes })");
    expect(FORMAT).toContain("t('longTask.duration.minSec', { m: minutes, s: seconds })");
    expect(FORMAT).toContain("t('longTask.duration.sec', { s: seconds })");
    expect(FORMAT).toContain("if (trail.kind === 'running' || trail.kind === 'waiting') return compact;");
    expect(FORMAT).not.toContain('longTask.time.running');
    expect(FORMAT).not.toContain('longTask.time.waiting');
  });

  it('★★ 停止钮只在「活着 + 模块声明了 stoppable + 不在停止中」时给', () => {
    expect(VIEW).toContain(
      "longTaskIsLive(row.status) && row.status !== 'stopping' && row.stoppable === true",
    );
  });

  it('★★ 当前步骤只要这趟还活着（含人待 / 待登录）或已停止就传', () => {
    expect(VIEW).toContain(
      "longTaskIsLive(row.status) || row.status === 'stopped' ? row.step : undefined",
    );
    expect(VIEW).toContain("...(step === undefined || step === '' ? {} : { step }),");
  });

  it('★★ 两档都把 progress 与读屏名交给行；步数与历史不再进列表；停止中带一句', () => {
    expect(VIEW).toContain("progressLabel: t('longTask.progress.label'),");
    expect(VIEW).toContain('...(row.progress === undefined ? {} : { progress: row.progress }),');
    expect(VIEW).toContain("const pending = row.status === 'stopping' ? t('longTask.stopPending') : undefined;");
    expect(VIEW).not.toContain('row.history');
    expect(VIEW).not.toContain('attemptLabel');
  });

  it('★★ 没有标题时用当前步骤当标题（步骤不挂在下面），再退到 target', () => {
    expect(VIEW).toContain("const stepText = row.step ?? '';");
    expect(VIEW).toContain(
      'const headline = [override?.headline, row.headline, row.target, stepText].find(',
    );
  });

  it('★★ 紧凑档透传给行（菜单里用）', () => {
    expect(VIEW).toContain('...(dense === true ? { dense: true } : {}),');
  });

  it('★★ 详情那一面已经搬走：视图里没有回执表单、没有步骤列表、没有返回', () => {
    expect(VIEW).not.toContain("variant");
    expect(VIEW).not.toContain('onBack');
    expect(VIEW).not.toContain('StepsList');
    expect(VIEW).not.toContain('<Tag');
  });
});

describe('行尾链接：行上不画，只进详情', () => {
  it('★★ 合并去重那一份留给详情用；视图不再把链接传给行', () => {
    expect(LINKS).toContain('for (const link of [...(row.links ?? []), ...extra])');
    expect(LINKS).toContain('if (longTaskUrlOf(link.href) === null || seen.has(link.href)) continue;');
    expect(LINKS).toContain('links.slice(0, LONG_TASK_LINK_MAX)');
    expect(VIEW).not.toContain('longTaskLinksOf(');
    expect(VIEW).not.toContain('{ links }');
  });
});

describe('行内落位：rows 上的 longTaskTarget 把那一趟长任务拴在它自己那一行下面', () => {
  const ROW_CONTRACT = readFileSync(
    new URL('../../../../../shared/src/components/card/board-module.ts', import.meta.url),
    'utf8',
  );

  it('★★ 行契约多一个可选 longTaskTarget（旧行不写就不变）', () => {
    expect(ROW_CONTRACT).toContain('readonly longTaskTarget?: string | undefined;');
  });

  it('★★ 同一 target 只画一次：行内拿走，底部就不再重复', () => {
    expect(CARD_VIEW).toContain('const target = item.longTaskTarget;');
    expect(CARD_VIEW).toContain('const placed = target === undefined ? undefined : longTaskOf?.(target);');
    expect(CARD_VIEW).toContain("return placed === undefined ? row : h(Fragment, { key: item.key }, row, placed);");
    expect(CARD_VIEW).toContain('.map((row) => row.longTaskTarget)');
    expect(CARD_VIEW).toContain('runs.filter((row) => !placedTargets.has(row.target))');
  });
});
