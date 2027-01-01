import { bridgeOn } from './browser-door';
import { BROWSER_SCREEN_SESSION } from '@dsh-workbench/shared/host-internal/data';
import { sessionIdOf } from '@dsh-workbench/shared/host-internal/unit';
import { type DshHostContext, type DshToolRunContext } from '@dsh-workbench/shared/host-internal/dsh';
import { recordOf } from '@dsh-workbench/shared/host-internal/guards';
import { DIY_DEBUG_SERVICE, now } from '@dsh-workbench/shared/host-internal/runtime';
import { boardSituation, type BoardFactState, type BoardProbe } from '@dsh-workbench/shared/host-internal/workspace';
import { boardFactOf } from '@dsh-workbench/shared/host-internal/unit';
import { artifactsDirOf } from '@/shared/api/host/diy/diy-artifacts';
import { hostSurface } from '@dsh-workbench/shared/host-internal/platform';
import { portOf } from '@/kernel/host/host-ports';
import { unitPickOf, unitsOf, workspaceOf } from '../diy/diy-units';
import { text as asText } from '@dsh-workbench/shared/host-internal/guards';
import { readyPageOf, wireOf, type Wire, type WorkbenchPage } from './diy-browser';
import { pageGateOf, type PageOptions } from './diy-page-gate';

export type { PageOptions } from './diy-page-gate';

export type BoardState = BoardFactState;

export interface PageHandle {
  readonly root: string;
  readonly artifactsDir: string;
  readonly unit: string;
  readonly args: Record<string, unknown>;
  readonly session: string;
  readonly wire?: Wire;
  readonly bound: boolean;
  readonly board: BoardState;
  readonly boardPath: string;
}

export function boardProbeOf(page: WorkbenchPage): BoardProbe {
  return {
    workbench: page.ok,
    where: page.where,
    bar: page.open !== null,
    board: page.board,
    open: page.open === true,
    drawn: page.shown,
  };
}

export function boardStateOf(page: WorkbenchPage, workshop: string | null): BoardState {
  return boardFactOf(boardProbeOf(page), workshop);
}

export async function pageAt(
  ctx: DshHostContext,
  exec: DshToolRunContext,
  raw: unknown,
  options: PageOptions = {},
): Promise<PageHandle> {
  const { root, title } = await workspaceOf(ctx, exec);
  const args = recordOf(raw);
  const asked = asText(args['unit']);
  const { units } = unitsOf(ctx, root);
  const pool = units.map((one) => one.unit);
  const wanted = unitPickOf(pool, asked);
  const wire = wireOf(ctx);
  const store = portOf(ctx, DIY_DEBUG_SERVICE);
  const held = store?.live(now()) ?? null;
  const sessionId = sessionIdOf(exec);
  const facts = {
    options,
    pageDebug: hostSurface().capabilities.pageDebug,
    bridge: bridgeOn(wire) !== undefined,
    held,
    sessionId,
    unit: wanted,
    pool,
    title,
  };
  const before = pageGateOf(facts);
  if (before.verdict === 'refuse') throw new Error(before.text);
  const session = asText(args['session']) || BROWSER_SCREEN_SESSION;
  const handshake = await readyPageOf(wire, session);
  const board = boardStateOf(handshake.page, root);
  const situation = boardSituation(boardProbeOf(handshake.page), root);
  const gate = pageGateOf({ ...facts, handshake, board, situation });
  if (gate.verdict === 'refuse') throw new Error(gate.text);
  return {
    root,
    artifactsDir: artifactsDirOf(root),
    unit: wanted,
    args,
    session,
    wire,
    bound: handshake.bound,
    board,
    boardPath: handshake.page.board,
  };
}
