const BUILT_IN_PRESET_NAMES: Readonly<Record<string, string>> = {
  standard: '标准模式',
  chat: '聊天模式',
  ptc: 'PTC 模式',
  minimal: '极简模式',
  cordis: '创造模式',
};

export function presetSourceNameOf(id: string, name?: string | null): string {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (trimmed !== '') return trimmed;
  return BUILT_IN_PRESET_NAMES[id] ?? id;
}
