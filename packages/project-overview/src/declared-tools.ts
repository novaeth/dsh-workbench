export const DECLARED_TOOLS = {
  run: { name: 'project-overview_run', writes: false },
  addNote: { name: 'project-overview_add_note', writes: true },
} as const;

export type DeclaredToolKey = keyof typeof DECLARED_TOOLS;
