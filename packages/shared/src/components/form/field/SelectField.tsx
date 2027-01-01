import type { ReactNode } from 'react';
import type { MenuEntry, MenuItem } from '@deepseek-ai/dsh-client-ui-primitives';
import { h, useEffect, useMemo, useReducer, useRef } from '../../../lib/react.js';
import { Menu } from '@deepseek-ai/dsh-client-ui-primitives';
import { selectLoadingNode, selectSearchNode, selectTriggerNode } from './SelectFieldNodes.js';
import { useSelectedRowScroll } from './use-select-scroll.js';
import { Field } from './Field.js';
import {
  SELECT_FIELD_INITIAL_STATE,
  selectFieldClosedOf,
  selectFieldStateOf,
} from './select-field-machine.js';
import { TextField } from './TextField.js';
import './SelectField.css';

/** 一个候选项：值、人看的标签，可带搜索词、图标、分组与禁用标记。 */
export interface SelectFieldOption {
  /** 给 `onChange` 的值。 */
  readonly value: string;
  /** 人看的标签。 */
  readonly label: ReactNode;
  /** 搜它时用的文本（标签之外的可搜词）；不给搜 `label`。 */
  readonly searchText?: string | undefined;
  /** 触发器左侧那枚图标。 */
  readonly icon?: ReactNode | undefined;
  /** 分组标题；同组连续排（怎么排归菜单）。 */
  readonly group?: string | undefined;
  /** 禁用整颗；默认 false。 */
  readonly disabled?: boolean | undefined;
}

/** 名单读不到时的退路：值 + 变更回调，`SelectField` 会由下拉改成手填输入框。 */
export interface SelectFieldFallback {
  readonly value: string;
  readonly onChange: (next: string) => void;
}

/** 列表底部固定那一条（如"添加工作区"）：文案 + 可选图标。 */
export interface SelectFieldFooter {
  /** 底部那一条的文案。 */
  readonly label: ReactNode;
  /** 底部那一条左侧的图标。 */
  readonly icon?: ReactNode | undefined;
}

/** 值、候选与选中项的样子。 */
export interface SelectFieldDataProps {
  /** 当前值；在 `options` 里找不到就按"没选"画 `placeholder`。 */
  readonly value: string;
  /** 全量候选；空数组且给了 `fallback` 时改画手填输入框。 */
  readonly options: readonly SelectFieldOption[];
  /** 选中一项后的回调，回的是那一项的 `value`。 */
  readonly onChange: (value: string) => void;
  /** 触发器左侧那枚图标。 */
  readonly icon?: ReactNode | undefined;
  /** 自己渲染触发器上那份当前值；不给就用候选项的 `label`。 */
  readonly renderValue?: ((current: SelectFieldOption | undefined) => ReactNode) | undefined;
  /** 没选中时那句话；不给是 `—`。 */
  readonly placeholder?: ReactNode | undefined;
}

/** 搜索框与筛选口径。 */
export interface SelectFieldSearchProps {
  /** 是否可搜（默认 true）；`false` 时不画搜索框、也不自动聚焦。 */
  readonly search?: boolean | undefined;
  /** 搜索框的读屏名；不给用默认。 */
  readonly searchLabel?: string | undefined;
  /** 搜索框的占位文案；不给用默认。 */
  readonly searchPlaceholder?: string | undefined;
  /** 自定义匹配；不给用 `defaultSelectFilter`（空白查询一律命中）。 */
  readonly filter?: ((option: SelectFieldOption, query: string) => boolean) | undefined;
  /** 无匹配时的文案，或按查询生成文案的函数（能说"没有匹配 X 的项"）。 */
  readonly emptyText?: string | ((query: string) => string) | undefined;
}

/** 受控打开与默认高亮。 */
export interface SelectFieldOpenProps {
  /** 受控打开状态；不给就内部自己管。 */
  readonly open?: boolean | undefined;
  /** 打开 / 关闭时通知；和 `open` 一起用才是受控。 */
  readonly onOpenChange?: ((open: boolean) => void) | undefined;
  /** 游标还没动时默认高亮哪一项（不给就回退到当前值）；回车也选它，方向键从它那行走。给 `null` 表示明确没有默认目标：不画默认高亮、回车不动作。 */
  readonly initialSelectedId?: string | null | undefined;
  /** 打开时把选中的那一项滚进列表可视区；默认开，给 `false` 关掉。 */
  readonly scrollToSelected?: boolean | undefined;
}

/** 加载中与无候选的退路。 */
export interface SelectFieldLoadingProps {
  /** 正在读候选：触发器换成转圈；默认 false。 */
  readonly loading?: boolean | undefined;
  /** 正在读时那句文案；不给是 `正在加载…`。 */
  readonly loadingText?: string | undefined;
  /** 退路：`options` 为空时改成手填（`value` + `onChange`）。 */
  readonly fallback?: SelectFieldFallback | undefined;
}

/** 菜单底部、选中标记与外部触发判定。 */
export interface SelectFieldMenuProps {
  /** 菜单底部那一条（如「新建」）；不给不画。 */
  readonly footer?: SelectFieldFooter | undefined;
  /** 点菜单底部那一条做什么。 */
  readonly onFooter?: (() => void) | undefined;
  /** 选中行标记：`fill`（整行底色，默认）或 `check`（行尾勾）。 */
  readonly selection?: 'check' | 'fill' | undefined;
  /** 指针按在这些节点上时不把菜单当外部点击关掉（菜单里再叠一层菜单时用）。 */
  readonly isExternalTrigger?: ((node: Node) => boolean) | undefined;
}

/** 外观、触发器属性与类名。 */
export interface SelectFieldLookProps {
  /** `boxed`（默认，带边框）或 `ghost`（无边框）。 */
  readonly variant?: 'ghost' | 'boxed' | undefined;
  /** 只画图标、不画当前值；默认 false。 */
  readonly iconOnly?: boolean | undefined;
  /** 箭头留着位置但不画：调用方在那个位置叠自己的操作钮。 */
  readonly chevronHidden?: boolean | undefined;
  /** 没有可见 label 时的读屏名。 */
  readonly ariaLabel?: string | undefined;
  /** 触发器的 `title` 属性。 */
  readonly title?: string | undefined;
  /** 触发器 id；`FormRow` 的 `htmlFor` 用它。 */
  readonly id?: string | undefined;
  /** 隐藏 input 的 name；表单提交用。 */
  readonly name?: string | undefined;
  /** 触发器额外类名。 */
  readonly className?: string | undefined;
  /** 菜单额外类名。 */
  readonly menuClassName?: string | undefined;
}

/** 标签、说明与校验状态。 */
export interface SelectFieldFrameProps {
  /** 没进 `FormRow` 时的标签回退；进了那一行就别再给它和 `hint`，否则会多一个标签。 */
  readonly label?: ReactNode | undefined;
  /** 控件下面那行说明；进了 `FormRow` 就别再给，否则会多一行。 */
  readonly hint?: ReactNode | undefined;
  /** 禁用整颗；默认 false。 */
  readonly disabled?: boolean | undefined;
  /** 置真标红并写 `aria-invalid`；默认 false。 */
  readonly invalid?: boolean | undefined;
}

/** `SelectField` 的契约；兼容旧的扁平 props，按行为分成有名字的组。 */
export interface SelectFieldProps
  extends SelectFieldDataProps,
    SelectFieldSearchProps,
    SelectFieldOpenProps,
    SelectFieldLoadingProps,
    SelectFieldMenuProps,
    SelectFieldLookProps,
    SelectFieldFrameProps {}

/** 归一化后的下拉配置：默认值已填，组件只读这一份。 */
export interface SelectFieldConfig
  extends Omit<
    SelectFieldProps,
    | 'search'
    | 'filter'
    | 'scrollToSelected'
    | 'loading'
    | 'selection'
    | 'variant'
    | 'iconOnly'
    | 'chevronHidden'
    | 'disabled'
    | 'invalid'
  > {
  /** 是否可搜（默认 true）。 */
  readonly search: boolean;
  /** 自定义匹配（默认 `defaultSelectFilter`）。 */
  readonly filter: (option: SelectFieldOption, query: string) => boolean;
  /** 打开时滚动到选中项（默认 true）。 */
  readonly scrollToSelected: boolean;
  /** 是否正在加载（默认 false）。 */
  readonly loading: boolean;
  /** 选中行标记（默认 `fill`）。 */
  readonly selection: 'check' | 'fill';
  /** 触发器外观（默认 `boxed`）。 */
  readonly variant: 'ghost' | 'boxed';
  /** 只画图标（默认 false）。 */
  readonly iconOnly: boolean;
  /** 箭头留位不画（默认 false）。 */
  readonly chevronHidden: boolean;
  /** 禁用（默认 false）。 */
  readonly disabled: boolean;
  /** 校验失败（默认 false）。 */
  readonly invalid: boolean;
}

const FOOTER_ID = '__wb-select-footer__';
const EMPTY_ID = '__wb-select-empty__';

function mergeClass(...parts: readonly (string | undefined)[]): string {
  return parts.filter((one) => one !== undefined && one !== '').join(' ');
}

function triggerClassOf(variantClass: string | undefined, iconOnly: boolean): string {
  return mergeClass('wb-selectTrigger', variantClass, iconOnly ? 'wb-selectIconOnly' : undefined);
}

function itemOf(option: SelectFieldOption): MenuItem {
  return {
    id: option.value,
    label: option.label,
    ...(option.icon === undefined ? {} : { icon: option.icon }),
    ...(option.disabled === true ? { disabled: true } : {}),
  };
}

function selectValueNode(
  current: SelectFieldOption | undefined,
  renderValue: SelectFieldProps['renderValue'],
  placeholder: ReactNode,
): ReactNode {
  if (current === undefined) {
    return <span className="wb-selectPlaceholder">{placeholder ?? '—'}</span>;
  }
  return renderValue === undefined ? current.label : renderValue(current);
}

function menuNode(args: {
  readonly open: boolean;
  readonly listClassName: string;
  readonly anchor: ReactNode;
  readonly selection: 'check' | 'fill';
  readonly selectedId: string | undefined;
  readonly items: readonly MenuEntry[];
  readonly footer: readonly MenuEntry[] | undefined;
  readonly marker: ReactNode;
  readonly onPick: (id: string) => void;
  readonly onCancel: () => void;
  readonly isExternalTrigger?: ((node: Node) => boolean) | undefined;
}): ReactNode {
  return (
    <Menu
      open={args.open}
      portal
      className="wb-selectAnchor"
      listClassName={args.listClassName}
      anchor={args.anchor}
      align="start"
      side="bottom"
      selection={args.selection}
      selectedId={args.selectedId}
      items={args.items}
      footer={args.footer}
      onSelect={args.onPick}
      onClose={args.onCancel}
      isExternalTrigger={args.isExternalTrigger}
    >
      {args.marker}
    </Menu>
  );
}

function framed(
  label: ReactNode | undefined,
  hint: ReactNode | undefined,
  className: string | undefined,
  control: ReactNode,
): ReactNode {
  const inner =
    label === undefined
      ? hint === undefined
        ? control
        : (
            <span className="wb-select">
              {control}
              <span className="wb-selectHint">{hint}</span>
            </span>
          )
      : (
          <Field label={label} hint={hint}>
            {control}
          </Field>
        );
  return className === undefined ? inner : <div className={className}>{inner}</div>;
}

/** 算候选项用来匹配搜索的文本：有 `searchText` 就用它，否则取字符串标签；标签不是字符串又没给它是空串（这项搜不到）。 */
export function searchTextOf(option: SelectFieldOption): string {
  if (option.searchText !== undefined) return option.searchText;
  return typeof option.label === 'string' ? option.label : '';
}

/** 默认匹配：查询去空白折成小写后看它是不是 `searchTextOf` 的子串；查询为空或纯空白时一律命中（留在列表里）。 */
export function defaultSelectFilter(option: SelectFieldOption, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === '') return true;
  return searchTextOf(option).toLowerCase().includes(needle);
}

/** 按查询过滤候选 —— 组件与模块自己算列表都用它，好让同一份口径管两处：`filter` 不给就用 `defaultSelectFilter`，顺序不变。 */
export function filterSelectOptions(
  options: readonly SelectFieldOption[],
  query: string,
  filter: (option: SelectFieldOption, query: string) => boolean = defaultSelectFilter,
): readonly SelectFieldOption[] {
  return options.filter((option) => filter(option, query));
}

/** 把键盘游标换算成当前该高亮那项的 value：游标 `null`（还没动过键盘）或列表为空时没有高亮；太大的游标收到最后一项，负游标取不到项也回 `null`。 */
export function selectCursorValue(
  shown: readonly SelectFieldOption[],
  cursor: number | null,
): string | null {
  if (cursor === null || shown.length === 0) return null;
  return shown[Math.min(cursor, shown.length - 1)]?.value ?? null;
}

/** 按上下键移动游标（两头环绕）：还没选过时向下取第一项、向上取最后一项；列表为空回 `null`（一步都动不了）。`step` 1 向下、-1 向上。 */
export function stepSelectCursor(
  shown: readonly SelectFieldOption[],
  cursor: number | null,
  step: 1 | -1,
): number | null {
  if (shown.length === 0) return null;
  if (cursor === null) return step === 1 ? 0 : shown.length - 1;
  return (cursor + step + shown.length) % shown.length;
}

/** 方向键的起点：游标动过就接着游标走；游标还没动时从默认高亮那项算，高亮不在列表里就回旧口径（`null` → 第一项 / 最后一项）。 */
export function selectKeyboardOrigin(
  shown: readonly SelectFieldOption[],
  cursor: number | null,
  highlightId: string | null | undefined,
): number | null {
  if (cursor !== null) return cursor;
  if (highlightId === null || highlightId === undefined) return null;
  const at = shown.findIndex((option) => option.value === highlightId);
  return at === -1 ? null : at;
}

/** 把候选排成 `Menu` 要的条目表：按 `group` 插分组标题（`groups: false` 时平铺）；一项都没有时退回 `emptyText` 那一行（不给就是空表）。 */
export function selectEntries(
  shown: readonly SelectFieldOption[],
  emptyText: string | undefined,
  options: { readonly groups?: boolean } = {},
): readonly MenuEntry[] {
  if (shown.length === 0) {
    return emptyText === undefined ? [] : [{ type: 'label', id: EMPTY_ID, text: emptyText }];
  }
  const grouped = options.groups ?? true;
  const out: MenuEntry[] = [];
  let group: string | null = null;
  for (const option of shown) {
    if (grouped && option.group !== undefined && option.group !== group) {
      out.push({ type: 'label', id: `__wb-select-group-${String(out.length)}`, text: option.group });
      group = option.group;
    }
    out.push(itemOf(option));
  }
  return out;
}

function useSelectState(config: SelectFieldConfig) {
  const { options, filter, emptyText, search: searchEnabled, open: openProp, onOpenChange } = config;
  const [machine, dispatch] = useReducer(selectFieldStateOf, SELECT_FIELD_INITIAL_STATE);
  const boxRef = useRef<HTMLSpanElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const open = openProp ?? machine.open;
  const setOpen = (next: boolean): void => {
    if (openProp === undefined) dispatch({ kind: 'set-open', open: next });
    onOpenChange?.(next);
  };

  useEffect(() => {
    if (!open || !searchEnabled) return;
    boxRef.current?.querySelector('input')?.focus();
  }, [open, searchEnabled]);

  useEffect(() => {
    if (open) {
      dispatch({ kind: 'sync-open' });
      return;
    }
    const outcome = selectFieldClosedOf(machine);
    if (outcome === null) return;
    dispatch({ kind: 'settle-close' });
    if (outcome.refocus) triggerRef.current?.focus();
  }, [open, machine]);

  const shown = useMemo(() => filterSelectOptions(options, machine.query, filter), [options, machine.query, filter]);
  const close = (picked: boolean): void => {
    dispatch({ kind: 'close', picked });
    setOpen(false);
  };

  return {
    open,
    setOpen,
    query: machine.query,
    cursor: machine.cursor,
    setCursor: (update: number | null | ((current: number | null) => number | null)): void => {
      dispatch({ kind: 'cursor', update });
    },
    setQuery: (next: string): void => {
      dispatch({ kind: 'query', query: next });
    },
    shown,
    close,
    boxRef,
    triggerRef,
    empty: typeof emptyText === 'function' ? emptyText(machine.query) : emptyText,
  };
}

interface SelectDefaultTarget {
  readonly preferredId: string | undefined;
  readonly noTarget: boolean;
  readonly fromHighlight: boolean;
}

function selectDefaultTarget(initialSelectedId: string | null | undefined): SelectDefaultTarget {
  return {
    preferredId:
      initialSelectedId === undefined || initialSelectedId === null || initialSelectedId === ''
        ? undefined
        : initialSelectedId,
    noTarget: initialSelectedId === null,
    fromHighlight: initialSelectedId !== undefined && initialSelectedId !== '',
  };
}

function selectHighlightId(
  shown: readonly SelectFieldOption[],
  cursor: number | null,
  query: string,
  preferredId: string | undefined,
  noTarget: boolean,
  value: string,
): string | undefined {
  return (
    selectCursorValue(shown, cursor) ??
    (query.trim() !== ''
      ? shown[0]?.value
      : noTarget
        ? undefined
        : (preferredId ?? value))
  );
}

function selectEnterPick(
  shown: readonly SelectFieldOption[],
  cursor: number | null,
  query: string,
  preferredId: string | undefined,
  noTarget: boolean,
): SelectFieldOption | undefined {
  if (cursor !== null) return shown[Math.min(cursor, shown.length - 1)];
  if (query.trim() !== '') return shown[0];
  if (noTarget) return undefined;
  if (preferredId === undefined) return shown[0];
  return shown.find((option) => option.value === preferredId) ?? shown[0];
}

function selectStepFrom(
  shown: readonly SelectFieldOption[],
  cursor: number | null,
  step: 1 | -1,
  fromHighlight: boolean,
  highlightId: string | undefined,
): number | null {
  return stepSelectCursor(shown, fromHighlight ? selectKeyboardOrigin(shown, cursor, highlightId) : cursor, step);
}

function selectFieldConfigOf(props: SelectFieldProps): SelectFieldConfig {
  const {
    search = true,
    filter = defaultSelectFilter,
    scrollToSelected = true,
    loading = false,
    selection = 'fill',
    variant = 'boxed',
    iconOnly = false,
    chevronHidden = false,
    disabled = false,
    invalid = false,
    ...rest
  } = props;
  return { ...rest, search, filter, scrollToSelected, loading, selection, variant, iconOnly, chevronHidden, disabled, invalid };
}

/**
 * 下拉选择：默认是跟 `TextField` 一套的常规下拉框（不是原生 `<select>`），无边框那种给 `variant: 'ghost'`。
 * `open` 不给就内部自己管（两种接法下 `onOpenChange` 都会通知），`loading` 把触发器换成转圈 + `loadingText`（默认 `正在加载…`），
 * `selection` 选选中行标记（`fill` 整行底色 / `check` 行尾勾），`footer` 是列表底部那一条（点它走 `onFooter`，不改当前值）。
 * @returns 触发器，以及打开时的搜索框与列表。
 */
export function SelectField(props: SelectFieldProps) {
  return SelectFieldView(selectFieldConfigOf(props));
}

function SelectFieldView(config: SelectFieldConfig) {
  const {
    value, options, onChange, icon, renderValue, placeholder, search: searchEnabled, searchLabel, searchPlaceholder,
    initialSelectedId, scrollToSelected, footer, onFooter, selection, isExternalTrigger, loading, loadingText, fallback,
    variant, iconOnly, chevronHidden, ariaLabel, title, id, name, className, menuClassName, label, hint, disabled, invalid,
  } = config;
  const state = useSelectState(config);
  const markerRef = useSelectedRowScroll(state.open, scrollToSelected, value, state.shown);
  const { preferredId, noTarget, fromHighlight } = selectDefaultTarget(initialSelectedId);
  const highlightId = selectHighlightId(state.shown, state.cursor, state.query, preferredId, noTarget, value);
  const variantClass = variant === 'ghost' ? 'wb-selectGhost' : undefined;
  const triggerClass = triggerClassOf(variantClass, iconOnly);

  if (loading) {
    return framed(
      label,
      hint,
      className,
      selectLoadingNode({ id, className: triggerClass, invalid, ariaLabel, loadingText }),
    );
  }

  if (fallback !== undefined && options.length === 0) {
    return framed(
      label,
      hint,
      className,
      <TextField
        id={id}
        name={name}
        className="wb-selectFallback"
        invalid={invalid}
        aria-label={ariaLabel}
        value={fallback.value}
        onChange={(event) => fallback.onChange(event.currentTarget.value)}
      />,
    );
  }

  const trigger = selectTriggerNode({
    id,
    className: triggerClass,
    disabled,
    invalid,
    open: state.open,
    ariaLabel,
    title,
    icon,
    value: selectValueNode(options.find((option) => option.value === value), renderValue, placeholder),
    iconOnly,
    chevronHidden,
    onOpen: () => state.setOpen(true),
    ref: state.triggerRef,
  });

  const anchor =
    state.open && searchEnabled
      ? selectSearchNode({
          boxRef: state.boxRef,
          className: mergeClass('wb-selectSearch', variantClass),
          id,
          name,
          ariaLabel: searchLabel,
          placeholder: searchPlaceholder,
          query: state.query,
          onQuery: (next) => {
            state.setQuery(next);
          },
          onKey: (event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.stopPropagation();
              event.preventDefault();
              state.setCursor((at) =>
                selectStepFrom(state.shown, at, event.key === 'ArrowDown' ? 1 : -1, fromHighlight, highlightId),
              );
              return;
            }
            if (event.key !== 'Enter') return;
            event.stopPropagation();
            const pick = selectEnterPick(state.shown, state.cursor, state.query, preferredId, noTarget);
            if (pick === undefined) return;
            state.close(true);
            onChange(pick.value);
          },
        })
      : trigger;

  return framed(
    label,
    hint,
    className,
    menuNode({
      open: state.open,
      marker: <span ref={markerRef} hidden />,
      listClassName: mergeClass('wb-selectMenu', menuClassName),
      anchor,
      isExternalTrigger,
      selection,
      selectedId: highlightId,
      items: selectEntries(state.shown, state.empty, { groups: state.query.trim() === '' }),
      footer:
        footer === undefined
          ? undefined
          : [
              {
                id: FOOTER_ID,
                label: footer.label,
                ...(footer.icon === undefined ? {} : { icon: footer.icon }),
              },
            ],
      onPick: (picked) => {
        state.close(true);
        if (picked === FOOTER_ID) {
          onFooter?.();
          return;
        }
        onChange(picked);
      },
      onCancel: () => state.close(false),
    }),
  );
}
