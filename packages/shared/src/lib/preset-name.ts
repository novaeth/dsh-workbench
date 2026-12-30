const BUILT_IN_PRESET_NAMES: Readonly<Record<string, string>> = {
  standard: '传统模式',
  chat: '聊天模式',
  ptc: '智能体模式',
  minimal: '极简模式',
};

export function presetSourceNameOf(id: string, name?: string | null): string {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (trimmed !== '') return trimmed;
  return BUILT_IN_PRESET_NAMES[id] ?? id;
}
