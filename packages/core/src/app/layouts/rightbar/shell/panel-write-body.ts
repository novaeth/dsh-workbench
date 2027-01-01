export type PanelWriteBody =
  | { readonly action: 'move'; readonly id: string; readonly index: number }
  | { readonly action: 'show' | 'hide'; readonly id: string }
  | { readonly action: 'reset' };
