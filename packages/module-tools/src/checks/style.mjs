import { flagOf } from '../support/check-context.mjs';
import { scopedModulePackages } from '../support/scope.mjs';
import {
  borrowOf,
  contractsOf,
  exemptRatchetOf,
  fontAuditOf,
  shellFormOf,
  tokensOf,
} from './style-runners.mjs';

function resultOf({ modules, contracts, parseProblems, tokens, rules, borrow, stale }) {
  const problems = [...tokens.problems, ...rules.problems];
  const tokenNote = tokens.note;
  const { bindings, borrowed } = borrow;
  const { anchors, controls, rows, actionAreas, forms, hits } = rules;
  const { staleRows, staleActionRows, staleFormRows, staleAnchorRows } = stale;
  if (bindings.length + problems.length + parseProblems.length + borrowed.length + anchors.length
    + controls.length + rows.length + actionAreas.length + forms.length + staleRows.length
    + staleActionRows.length + staleFormRows.length + staleAnchorRows.length > 0) {
    const notes = [];
    if (tokenNote !== null) notes.push(tokenNote);
    if (parseProblems.length > 0) {
      notes.push(
        `${parseProblems.length} 处样式表解析不了：这几项检查对它们**没有检查过**（不是通过）—— 先把 CSS 修到能解析，再看这份清单`,
      );
    }
    if (bindings.length > 0) {
      notes.push(
        `${bindings.length} 处是「样式绑定指向了 CSS 中不存在的类」：（CSS Modules 的哈希类名依靠"同一份文件、同一个导出"配对：` +
          '调用点得到的是 undefined，实际渲染为 class="undefined" —— 元素完全没有样式，而且控制台没有任何提示）',
      );
    }
    if (problems.length > 0) {
      notes.push(
        `${problems.length} 处是「模块不得定义工作台类（wb-*）的 CSS 规则」：（wb-* 是工作台的命名空间：` +
          '两份同名规则按注入顺序互相覆盖，用户看到的会是随机生效的那一份。判据检查**复合选择器** —— ' +
          '`:global(.wb-x)` 与 `.row :global(.wb-x)` 都算，只有同一个复合选择器中包含模块自己的类才允许）',
      );
    }
    if (borrowed.length > 0) {
      notes.push(
        `${borrowed.length} 处是「模块借用了契约中没有的 wb-* 类」：模块只允许借用工作台发布的 board.css 中存在的类。` +
          '缺少的类要么是拼写错误或改名后遗漏，要么本应进入 board.css —— 空类名在实际渲染中没有样式，而且不会产生报错。' +
          '名单是**工作台发布的那份**（`@dsh-workbench/core/dist/board.css` + 工作台组件自己的样式表）',
      );
    }
    if (anchors.length > 0) {
      notes.push(
        `${anchors.length} 处是「手写了裸 <a>」：（**正文中的文字链接**使用 kit 的 Link —— 样式只有一份，` +
          '修改一处即可全局一致；裸 <a> 使用浏览器默认样式，外观与卡片其他区域不一致。' +
          '三种不属于"绕过"的形态 —— 图标链接 / 按钮外观的链接 / 整行链接 —— 逐文件收在 `ANCHOR_EXEMPT` 中，' +
          '口径见 style.mjs 中 `BARE_ANCHOR` 那一段注释与 README 的 `style` 那一行）',
      );
    }
    if (controls.length > 0) {
      notes.push(
        `${controls.length} 处是「手写了裸 <button>/<input>/<select>」：（kit 与 dsh 原语里都有对应形态 —— ` +
          'Button / TextField / SelectField / ChoiceGroup；手写版本使用浏览器默认样式，' +
          '悬停、禁用、焦点环、字号都需要自行实现，且不跟随主题。只有多行输入 <textarea> 与 ' +
          '`type="hidden"` / `type="file"` 例外：这两种形态在两处都不存在）',
      );
    }
    if (rows.length > 0) {
      notes.push(
        `${rows.length} 处是「手写的标签+控件行 或 模块自己管的行距」：（面 → 行 → 控件，` +
          '中间那层归 `FormRow(s)`。行里自己写 `<span className=…label>` 配 `SelectField` / `TextField` / ' +
          '`ChoiceGroup` / `Input`、或给 field/form 容器设置 `gap` / 上下 `margin`，就是这一层缺少归属的信号 —— ' +
          '请换成 `<FormRow label={…}>{控件}</FormRow>`，行距一并归它。窄口径与已知漏报见 style.mjs 中那两段注释）',
      );
    }
    if (actionAreas.length > 0) {
      notes.push(
        `${actionAreas.length} 处是「手写了操作区（借了工作台的槽类 wb-formActions）」：（` +
          '操作区那一层归 `FormActions` —— 顺序（主操作在右、danger 紧挨其左侧）、一个区一个 `primary`、' +
          '间距、窄容器换行都由组件决定；调用点只提供"有哪些动作、哪个是主要、点击后做什么"。' +
          '`wb-formActions` 这个槽类只为操作区存在，出现它就说明自行排版了一套：请换成 `<FormActions actions={…} />`。' +
          '窄口径与已知漏报见 style.mjs 中那一段注释）',
      );
    }
    if (forms.length > 0) {
      notes.push(
        `${forms.length} 处是「手写了整张表单（裸 <form> 元素，或借了工作台的槽类 wb-formRow / wb-formRows / wb-field）」：（` +
          '表单那一层归 `Form` —— fields 传入，其余全部归它：行的排布、校验的时机（尚未提交时一格错误都不显示）、' +
          '错误位置、提交如何被阻止、第一处错误如何带入视口、操作区如何排列都由组件决定，调用点只提供数据与语义。' +
          '`wb-formRow` / `wb-formRows` / `wb-field` 这三个槽类只为"行 / 字段"这一层存在，出现它们就说明自行排版了一套：' +
          '改用 kit 的 `Form`（`<Form fields={…} onSubmit={…} submit={…} />`）。' +
          '窄口径与已知漏报见 style.mjs 中那一段注释）',
      );
    }
    if (staleRows.length > 0) {
      notes.push(
        `${staleRows.length} 条 FORM_ROW_EXEMPT 已不再命中：（棘轮：迁移一处删除一行 —— ` +
          '一个包迁移完 FormRow 之后，对应几行豁免要随之删除，不要保留使表格增长）',
      );
    }
    if (staleActionRows.length > 0) {
      notes.push(
        `${staleActionRows.length} 条 FORM_ACTIONS_EXEMPT 已不再命中：（棘轮：迁移一处删除一行 —— ` +
          '一个包迁移完 FormActions 之后，对应几行豁免要随之删除，不要保留使表格增长）',
      );
    }
    if (staleFormRows.length > 0) {
      notes.push(
        `${staleFormRows.length} 条 FORM_EXEMPT 已不再命中：（棘轮：迁移一处删除一行 —— ` +
          '一个包迁移完 Form 之后，对应几行豁免要随之删除，不要保留使表格增长）',
      );
    }
    if (staleAnchorRows.length > 0) {
      notes.push(
        `${staleAnchorRows.length} 条 ANCHOR_EXEMPT 已不再命中：（棘轮：迁移一处删除一行 —— ` +
          '一个文件中的裸 <a> 都迁移为 Link（或该文件已删除）之后，对应那一行豁免要随之删除，不要保留使表格增长）',
      );
    }

    return {
      status: 'fail',
      notes,
      problems: [
        ...parseProblems,
        ...bindings,
        ...problems,
        ...borrowed,
        ...anchors,
        ...controls,
        ...rows,
        ...actionAreas,
        ...forms,
        ...staleRows,
        ...staleActionRows,
        ...staleFormRows,
        ...staleAnchorRows,
      ],
    };
  }

  if (modules.length === 0) {
    return {
      status: 'skip',
      notes: ['没有模块包（没有声明 dsh.workbench 的包）—— 没有样式需要检查归属'],
      problems: [],
    };
  }

  const noContract = modules
    .filter((pkg) => contracts.get(pkg.dir) === null)
    .map((pkg) => pkg.manifest.name);
  if (noContract.length === modules.length) {
    return {
      status: 'skip',
      notes: [
        '找不到工作台发布的那份契约（`@dsh-workbench/core/dist/board.css` 与 `@dsh-workbench/shared` 的组件样式表都不存在）' +
          '—— 模块借用的 wb-* 类这一项本次均未检查，不代表没有问题',
        ...(tokenNote === null ? [] : [tokenNote]),
      ],
      problems: [],
    };
  }
  const contractNote =
    noContract.length === 0
      ? '借用的类都在契约中（工作台发布的 board.css + 工作台组件自己的样式表）'
      : `${noContract.join(' / ')} 一侧找不到工作台的契约，借用这一项未检查`;
  const exemptNote =
    hits.formRow.size === 0
      ? '没有手写的「标签 + 控件」行，也没有模块自行管理的行距'
      : `表单「行」这一层还有 ${hits.formRow.size} 个文件在 FORM_ROW_EXEMPT 中等待工作台发版后迁移（棘轮：迁移一处删除一行）`;
  const actionNote =
    hits.actionArea.size === 0
      ? '没有手写的操作区'
      : `操作区这一层还有 ${hits.actionArea.size} 个文件在 FORM_ACTIONS_EXEMPT 中等待工作台发版后迁移（棘轮：迁移一处删除一行）`;
  const formNote =
    hits.form.size === 0
      ? '没有手写的整张表单（没有裸 <form>，也没有借用表单槽类自行排列行）'
      : `表单这一层还有 ${hits.form.size} 个文件在 FORM_EXEMPT 中等待工作台发版后迁移（棘轮：迁移一处删除一行）`;

  const fontNotes = fontAuditOf(modules, tokens.dshTokens);
  return {
    status: 'pass',
    notes: [
      `${modules.length} 个模块均未定义工作台前缀（wb-*）的 CSS 规则；${contractNote}；${exemptNote}；${actionNote}；${formNote}`,
      ...(tokenNote === null ? [] : [tokenNote]),
      ...fontNotes,
    ],
    problems: [],
  };
}

export async function run(options = {}) {
  const modules = scopedModulePackages(options);
  const parseProblems = [];
  const onBroken = (message) => {
    if (!parseProblems.includes(message)) parseProblems.push(message);
  };
  const contracts = contractsOf(modules, onBroken);
  const tokens = tokensOf(modules, { tokensFile: flagOf(options.context, '--tokens') });
  const rules = shellFormOf(modules, { onBroken });
  const borrow = borrowOf(modules, contracts);
  const stale = exemptRatchetOf(modules, rules.hits);
  return resultOf({ modules, contracts, parseProblems, tokens, rules, borrow, stale });
}
