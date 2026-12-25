export function scrollActiveRowIntoView(list: HTMLElement | null): void {
  if (list === null) return;
  const active = list.querySelector<HTMLElement>('[role="treeitem"][aria-selected="true"]');
  active?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
