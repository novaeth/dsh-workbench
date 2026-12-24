import { RIGHTBAR_FULLSCREEN_WIDTH } from '@dsh-workbench/shared';

export interface RightbarPresentation {
  readonly track: boolean;
  readonly fullscreen: boolean;
  readonly collapse: boolean;
}

export function rightbarPresentation(input: {
  shown: boolean;
  viewportWidth: number;
  canShow: boolean;
}): RightbarPresentation {
  const fullscreen = input.shown && input.viewportWidth < RIGHTBAR_FULLSCREEN_WIDTH;
  const track = input.shown && !fullscreen;
  const collapse = track && !input.canShow;
  return { track, fullscreen, collapse };
}

export function rightbarShown(expanded: boolean, mainPanelActive: boolean): boolean {
  return expanded && !mainPanelActive;
}
