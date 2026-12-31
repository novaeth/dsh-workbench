import { isRecord } from '../../../contract/guards.js';
import type {
  CardView,
  CardViewAction,
  CardViewActionBase,
  CardViewRead,
  CardViewSections,
  CardViewSettingField,
  CardViewSettingLoad,
  CardViewSettingOption,
  CardViewSettings,
} from './board-module.js';

/**
 * 跑一遍 schema 卡的运行时形状检查：空数组 = 可用；否则是给人看的原因。
 * 模块产物是 JS，类型挡不住漏字段或拼错的 section，外壳在挂卡之前用这条挡一次。
 */
export function cardViewProblemsOf(value: unknown): readonly string[] {
  const reasons: string[] = [];
  if (!isRecord(value)) return ['CardView 必须是对象'];
  for (const check of Object.values(CARD_VIEW_CHECKS)) check(value, reasons);
  return reasons;
}

type FieldCheck = (value: unknown, path: string, reasons: string[]) => void;
type CheckTable<T> = Readonly<Record<keyof T & string, FieldCheck>>;

function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function requiredText(value: unknown, path: string, reasons: string[]): void {
  if (!isText(value)) reasons.push(`${path} 必须是非空字符串`);
}

function optionalString(value: unknown, path: string, reasons: string[]): void {
  if (value !== undefined && typeof value !== 'string') reasons.push(`${path} 必须是字符串`);
}

function optionalFunction(value: unknown, path: string, reasons: string[]): void {
  if (value !== undefined && typeof value !== 'function') reasons.push(`${path} 必须是函数`);
}

function requiredFunction(value: unknown, path: string, reasons: string[]): void {
  if (typeof value !== 'function') reasons.push(`${path} 必须是函数`);
}

function optionalBoolean(value: unknown, path: string, reasons: string[]): void {
  if (value !== undefined && typeof value !== 'boolean') reasons.push(`${path} 必须是布尔值`);
}

function checkWithTable<T>(
  checks: CheckTable<T>,
  value: unknown,
  path: string,
  reasons: string[],
): value is Record<string, unknown> {
  if (!isRecord(value)) {
    reasons.push(`${path} 必须是对象`);
    return false;
  }
  const entries = Object.entries(checks) as unknown as readonly (readonly [keyof T & string, FieldCheck])[];
  for (const [key, check] of entries) {
    check(value[key], `${path}.${key}`, reasons);
  }
  return true;
}

function eachArrayItem(
  value: unknown,
  path: string,
  reasons: string[],
  visit: (item: unknown, at: string) => void,
): void {
  if (!Array.isArray(value)) {
    reasons.push(`${path} 必须是数组`);
    return;
  }
  value.forEach((item, index) => visit(item, `${path}[${String(index)}]`));
}

function checkQuery(value: unknown, path: string, reasons: string[]): void {
  if (value !== undefined && !isRecord(value) && typeof value !== 'function') {
    reasons.push(`${path} 必须是对象或函数`);
  }
}

const PLATFORM_CHECKS: CheckTable<NonNullable<CardView['platform']>> = {
  href: requiredText,
  labelKey: requiredText,
};

const READ_CHECKS: CheckTable<CardViewRead<unknown>> = {
  route: requiredText,
  query: checkQuery,
  fact: optionalString,
  enabled: optionalFunction,
  map: requiredFunction,
};

const SECTION_NAMES = ['metrics', 'rows', 'activity'] as const;
type SectionName = (typeof SECTION_NAMES)[number];

const SECTION_CHECKS: CheckTable<CardViewSections<unknown>> = {
  order: (value, path, reasons) => {
    if (value === undefined) return;
    if (!Array.isArray(value)) {
      reasons.push(`${path} 必须是数组`);
    } else if (
      value.some(
        (name) => typeof name !== 'string' || !SECTION_NAMES.includes(name as SectionName),
      )
    ) {
      reasons.push(`${path} 只认 metrics / rows / activity`);
    }
  },
  frame: optionalBoolean,
  metrics: optionalFunction,
  rows: optionalFunction,
  activity: optionalFunction,
};

const OPTION_CHECKS: CheckTable<CardViewSettingOption> = {
  value: requiredText,
  label: optionalString,
  labelKey: optionalString,
};

const LOAD_CHECKS: CheckTable<CardViewSettingLoad> = {
  route: requiredText,
  query: checkQuery,
  pick: requiredFunction,
};

type SelectField = Extract<CardViewSettingField<unknown>, { kind: 'select' }>;
type TextField = Extract<CardViewSettingField<unknown>, { kind: 'text' }>;

const SELECT_FIELD_CHECKS: CheckTable<SelectField> = {
  kind: () => undefined,
  key: requiredText,
  labelKey: requiredText,
  hintKey: optionalString,
  options: (value, path, reasons) => {
    if (value !== undefined) checkOptions(value, path, reasons);
  },
  optionsOf: optionalFunction,
  load: (value, path, reasons) => {
    if (value !== undefined) checkWithTable(LOAD_CHECKS, value, path, reasons);
  },
  search: optionalBoolean,
  placeholderKey: optionalString,
};

const TEXT_FIELD_CHECKS: CheckTable<TextField> = {
  kind: () => undefined,
  key: requiredText,
  labelKey: requiredText,
  hintKey: optionalString,
  placeholderKey: optionalString,
};

const SAVE_CHECKS: CheckTable<CardViewSettings<unknown>['save']> = {
  route: requiredText,
  body: requiredFunction,
};

const LABEL_CHECKS: CheckTable<CardViewSettings<unknown>['labels']> = {
  cancelKey: requiredText,
  saveKey: requiredText,
  savingKey: requiredText,
  failedKey: requiredText,
};

const SETTINGS_CHECKS: CheckTable<CardViewSettings<unknown>> = {
  gearKey: requiredText,
  labelKey: optionalString,
  titleKey: requiredText,
  fields: (value, path, reasons) => checkFields(value, path, reasons),
  values: requiredFunction,
  openWhen: optionalFunction,
  save: (value, path, reasons) => checkWithTable(SAVE_CHECKS, value, path, reasons),
  labels: (value, path, reasons) => checkWithTable(LABEL_CHECKS, value, path, reasons),
};

type OpenAction = Extract<CardViewAction, { kind: 'open-url' }>;
type RetryAction = Extract<CardViewAction, { kind: 'retry' }>;
type ChatAction = Extract<CardViewAction, { kind: 'chat' }>;

const ACTION_BASE_CHECKS: CheckTable<
  Pick<CardViewActionBase, 'label' | 'labelKey' | 'icon' | 'iconOnly'>
> & { readonly kind: FieldCheck } = {
  kind: () => undefined,
  label: optionalString,
  labelKey: optionalString,
  icon: (value, path, reasons) => {
    if (value !== undefined && value !== 'open' && value !== 'chat' && value !== 'retry') {
      reasons.push(`${path} 只支持 open / chat / retry`);
    }
  },
  iconOnly: optionalBoolean,
};

const OPEN_ACTION_CHECKS: CheckTable<OpenAction> = {
  ...ACTION_BASE_CHECKS,
  href: requiredText,
};

const RETRY_ACTION_CHECKS: CheckTable<RetryAction> = {
  ...ACTION_BASE_CHECKS,
};

const CHAT_ACTION_CHECKS: CheckTable<ChatAction> = {
  ...ACTION_BASE_CHECKS,
  title: optionalString,
  titleKey: optionalString,
  chip: (value, path, reasons) => {
    if (!isRecord(value) || !isText(value.kind) || !Array.isArray(value.parts)) {
      reasons.push(`${path} 要有 kind 与 parts`);
      return;
    }
    optionalString(value.label, `${path}.label`, reasons);
    optionalString(value.labelKey, `${path}.labelKey`, reasons);
  },
};

function checkOptions(value: unknown, path: string, reasons: string[]): void {
  eachArrayItem(value, path, reasons, (option, at) => {
    if (!checkWithTable(OPTION_CHECKS, option, at, reasons)) return;
    if (!isText(option.labelKey) && !isText(option.label)) {
      reasons.push(`${at} 要有 label 或 labelKey`);
    }
  });
}

function checkFields(value: unknown, path: string, reasons: string[]): void {
  eachArrayItem(value, path, reasons, (field, at) => {
    if (!isRecord(field)) {
      reasons.push(`${at} 必须是对象`);
      return;
    }
    if (field.kind === 'select') {
      checkWithTable(SELECT_FIELD_CHECKS, field, at, reasons);
      if (field.options === undefined && field.optionsOf === undefined && field.load === undefined) {
        reasons.push(`${at} 要有 options / optionsOf / load`);
      }
      return;
    }
    if (field.kind !== 'text') {
      reasons.push(`${at}.kind 只支持 select / text`);
      return;
    }
    checkWithTable(TEXT_FIELD_CHECKS, field, at, reasons);
  });
}

function checkRead(value: unknown, reasons: string[]): void {
  checkWithTable(READ_CHECKS, value, 'read', reasons);
}

function checkSections(value: unknown, reasons: string[]): void {
  if (value === undefined) return;
  if (!checkWithTable(SECTION_CHECKS, value, 'sections', reasons)) return;
  for (const key of Object.keys(value)) {
    if (key in SECTION_CHECKS) continue;
    reasons.push(`不认识的 section：${key}`);
  }
}

function checkActions(value: unknown, reasons: string[]): void {
  if (value === undefined) return;
  eachArrayItem(value, 'actions', reasons, (action, at) => {
    if (!isRecord(action)) {
      reasons.push(`${at} 必须是对象`);
      return;
    }
    if (!isText(action.labelKey) && !isText(action.label)) {
      reasons.push(`${at} 要有 label 或 labelKey`);
    }
    if (action.kind === 'open-url') {
      checkWithTable(OPEN_ACTION_CHECKS, action, at, reasons);
      return;
    }
    if (action.kind === 'chat') {
      checkWithTable(CHAT_ACTION_CHECKS, action, at, reasons);
      return;
    }
    if (action.kind !== 'retry') {
      reasons.push(`${at}.kind 只支持 open-url / retry / chat`);
      return;
    }
    checkWithTable(RETRY_ACTION_CHECKS, action, at, reasons);
  });
}

type CardViewFieldCheck = (value: Record<string, unknown>, reasons: string[]) => void;

function optionalFunctionCheck(
  key: 'meta' | 'platformOf' | 'customBody' | 'custom',
  message: string,
): CardViewFieldCheck {
  return (value, reasons) => {
    if (value[key] !== undefined && typeof value[key] !== 'function') reasons.push(message);
  };
}

function delegateCheck<K extends keyof CardView>(
  key: K,
  check: (value: unknown, reasons: string[]) => void,
): CardViewFieldCheck {
  return (value, reasons) => check(value[key], reasons);
}

const CARD_VIEW_CHECKS: Readonly<Record<keyof CardView, CardViewFieldCheck>> = {
  version: (value, reasons) => {
    if (value.version !== 1) reasons.push('CardView.version 必须是 1');
  },
  titleKey: (value, reasons) => {
    if (!isText(value.titleKey)) reasons.push('titleKey 必须是非空字符串');
  },
  idleKey: (value, reasons) => {
    if (value.idleKey !== undefined && typeof value.idleKey !== 'string') {
      reasons.push('idleKey 必须是字符串');
    }
  },
  meta: optionalFunctionCheck('meta', 'meta 必须是函数'),
  platform: (value, reasons) => {
    if (value.platform !== undefined) {
      checkWithTable(PLATFORM_CHECKS, value.platform, 'platform', reasons);
    }
  },
  platformOf: optionalFunctionCheck('platformOf', 'platformOf 必须是函数'),
  refreshMs: (value, reasons) => {
    if (value.refreshMs !== undefined && !(typeof value.refreshMs === 'number' && value.refreshMs > 0)) {
      reasons.push('refreshMs 必须是正数');
    }
  },
  loadingRows: (value, reasons) => {
    const loadingRows = value.loadingRows;
    if (
      loadingRows !== undefined &&
      !(
        typeof loadingRows === 'number' &&
        Number.isInteger(loadingRows) &&
        loadingRows >= 1 &&
        loadingRows <= 12
      )
    ) {
      reasons.push('loadingRows 必须是 1 到 12 的整数');
    }
  },
  customBody: optionalFunctionCheck('customBody', 'customBody 必须是函数'),
  settingsGearKey: (value, reasons) => {
    if (value.settingsGearKey !== undefined && !isText(value.settingsGearKey)) {
      reasons.push('settingsGearKey 必须是非空字符串');
    }
  },
  read: delegateCheck('read', checkRead),
  sections: delegateCheck('sections', checkSections),
  settings: (value, reasons) => {
    if (value.settings !== undefined) {
      checkWithTable(SETTINGS_CHECKS, value.settings, 'settings', reasons);
    }
  },
  actions: delegateCheck('actions', checkActions),
  custom: optionalFunctionCheck('custom', 'custom 必须是函数'),
};
