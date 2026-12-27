import type { SelectFieldOption, Translate } from '@dsh-workbench/shared';
import type { WorkbenchDiyPresetSource } from '@dsh-workbench/shared/contract/protocol/workbench-settings';

const BUILT_IN_COPY_KEYS: Readonly<Record<string, string>> = {
  standard: 'presetStandardName',
  chat: 'presetChatName',
  ptc: 'presetPtcName',
  minimal: 'presetMinimalName',
  cordis: 'presetCordisName',
};

function builtInNameOf(official: Translate | undefined, id: string): string | null {
  if (official === undefined) return null;
  const key = BUILT_IN_COPY_KEYS[id];
  if (key === undefined) return null;
  const text = official(key);
  return text === key ? null : text;
}

export function diyPresetLabelOf(source: WorkbenchDiyPresetSource, official?: Translate): string {
  return source.name ?? builtInNameOf(official, source.id) ?? source.id;
}

export interface DiyPresetChoices {
  readonly options: readonly SelectFieldOption[];
  readonly selected: string;
  readonly unavailable: boolean;
}

export function diyPresetChoicesOf(input: {
  readonly t: Translate;
  readonly official?: Translate | undefined;
  readonly sources: readonly WorkbenchDiyPresetSource[];
  readonly stored: string;
}): DiyPresetChoices {
  const options: SelectFieldOption[] = [];
  let present = false;
  for (const source of input.sources) {
    const label = diyPresetLabelOf(source, input.official);
    if (source.id === input.stored) present = true;
    options.push({
      value: source.id,
      label: source.usable ? label : input.t('diyPresetSource.unusable', { name: label }),
      searchText: `${source.id} ${source.name ?? ''} ${label}`,
      ...(source.usable ? {} : { disabled: true }),
    });
  }
  if (!present) {
    options.push({
      value: input.stored,
      label: input.t('diyPresetSource.unusable', {
        name: builtInNameOf(input.official, input.stored) ?? input.stored,
      }),
      disabled: true,
      searchText: input.stored,
    });
  }
  const selected = options.find((option) => option.value === input.stored);
  return { options, selected: input.stored, unavailable: selected?.disabled === true };
}
