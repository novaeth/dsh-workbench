export const HAND_ROLLED_BUTTONS = [
  'wb-primaryButton',
  'wb-linkButton',
  'wb-outlineButton',
  'wb-marketAction',
  'wb-marketActionPrimary',
  'wb-marketActionDanger',
  'wb-addModuleRun',
  'wb-addModuleRunGhost',
  'wb-switch',
  'wb-switchKnob',
];

export const OWN_ICONS = new Set([
  'IconBrandMark',
  'IconBrandMarkColor',
  'IconModuleMark',
  'IconModules',
  'IconNpm',
  'IconPanelScreen',
  'IconConversation',
  'IconCommand',
  'IconEnv',
]);

const sharedImportsOf = (text) =>
  [...text.matchAll(/import \{([^}]*)\} from '@dsh-workbench\/shared';/g)].flatMap((match) =>
    match[1].split(',').map((name) => name.trim()),
  );

const buttonHitsOf = (sources) => {
  const hits = [];
  for (const source of sources) {
    for (const cls of HAND_ROLLED_BUTTONS) {
      if (new RegExp(`\\b${cls}\\b`).test(source.text)) hits.push(`${source.where} → ${cls}`);
    }
  }
  return hits;
};

export function handRolledButtonsOf(sources) {
  const hits = buttonHitsOf(sources);
  return { passed: hits.length === 0, detail: hits.join('、') };
}

export function handRolledIconsOf(sources) {
  const hits = [];
  for (const source of sources) {
    const icons = sharedImportsOf(source.text).filter((name) => name.startsWith('Icon') && !OWN_ICONS.has(name));
    if (icons.length > 0) hits.push(`${source.where} → ${icons.join('、')}`);
  }
  return { passed: hits.length === 0, detail: hits.join('、') };
}

export function stateDotImportsOf(sources) {
  const hits = [];
  for (const source of sources) {
    if (sharedImportsOf(source.text).includes('StateDot')) hits.push(source.where);
  }
  return { passed: hits.length === 0, detail: hits.join('、') };
}

export function handRolledButtonStylesOf(declared) {
  const leftover = HAND_ROLLED_BUTTONS.filter((cls) => declared.has(cls));
  return {
    passed: leftover.length === 0,
    detail: leftover.length === 0 ? '0 个' : `还剩：${leftover.join('、')}`,
  };
}

export function registryCloseTimingOf(session) {
  const choiceStart = session.indexOf('const setChoice =');
  const customStart = session.indexOf('const setCustom =');
  const choiceBody = choiceStart === -1 || customStart === -1 ? '' : session.slice(choiceStart, customStart);
  const checkStart = session.indexOf('const check =');
  const autoCheckStart = session.indexOf('const maybeAutoCheck =');
  const checkBody = checkStart === -1 || autoCheckStart === -1 ? '' : session.slice(checkStart, autoCheckStart);
  const closesOnSelect = /registryOpen\s*=\s*false|closeRegistry\(\)/.test(choiceBody);
  const closesOnInspect = /registryOpen\s*=\s*false;\s*\n\s*setRawPhase\('inspecting'\)/.test(checkBody);
  return {
    passed: !closesOnSelect && closesOnInspect,
    detail: `选中${closesOnSelect ? '会关' : '不关'} / 开始检查${closesOnInspect ? '会关' : '没关'}`,
  };
}

export function sharedHandRolledButtonsOf(sources) {
  const hits = buttonHitsOf(sources);
  return {
    passed: hits.length === 0,
    detail: hits.length === 0 ? '0 处' : `${hits.length} 处：${hits.join('、')}`,
  };
}
