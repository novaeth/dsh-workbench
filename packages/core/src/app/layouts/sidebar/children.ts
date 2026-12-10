import type { ChildrenDecl } from '@dsh-workbench/shared';

function singleChild(): { kind: 'single'; scope: 'root' } {
  return { kind: 'single', scope: 'root' };
}

function listChild(): { kind: 'list'; scope: 'root' } {
  return { kind: 'list', scope: 'root' };
}

export function sidebarChildren(): ChildrenDecl {
  return {
    'sidebar.brand.mark': singleChild(),
    'sidebar.brand.name': singleChild(),
    'sidebar.toggle.badge': singleChild(),
    'sidebar.panellist.actions': listChild(),
    'sidebar.settings': singleChild(),
    'sidebar.footer.action': listChild(),
    'sidebar.workspaces.session.row.action': listChild(),
    'sidebar.session.row.leading': listChild(),
    'sidebar.session.row.hover': listChild(),
  };
}
