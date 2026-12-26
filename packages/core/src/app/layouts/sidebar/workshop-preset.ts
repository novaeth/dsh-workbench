import type {
  DshClientContext,
  EnvironmentView,
  SessionId,
  SessionsSnapshot,
  WorkspaceView,
} from '@dsh-workbench/shared';
import { LOCALE_NS } from '@dsh-workbench/shared';
import { isWorkshopPath, workshopPresetUpgrade } from '@/shared/api/diy';
import { findWorkshop, workshopStateOf } from '@/shared/api/workshop-state';
import { currentSessionId } from '@/modules/sessions';
import { currentContextOf } from '@/app/layouts/current-context';
import { selectedProjectId } from '@/app/layouts/project-selection';

export function installWorkshopPreset(ctx: DshClientContext): () => void {
  const sessions = ctx.get('sessions');
  if (sessions === undefined) return () => {};

  const asked = new Set<string>();
  const pending = new Set<string>();
  const failures = new Map<string, number>();
  const retryAt = new Map<string, number>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const notified = new Set<string>();
  const presets = ctx.remote.agentPresets;
  let defaultPreset: string | undefined;
  let learnedDefault = false;
  let learning = false;

  const environmentsOf = (): readonly EnvironmentView[] => ctx.workspaces.environments.getSnapshot();

  const workshopOf = (): WorkspaceView | undefined =>
    findWorkshop(ctx.workspaces.list.getSnapshot().items, environmentsOf())?.workspace;

  const reasonOf = (error: unknown): string =>
    error instanceof Error ? error.message : JSON.stringify(error) ?? String(error);

  const notice = (sessionId: string): void => {
    if (notified.has(sessionId)) return;
    notified.add(sessionId);
    ctx.get('contextMenus')?.notify(ctx.locale.bind(LOCALE_NS)('project.workshop.presetFailed'), false);
  };

  const failed = (sessionId: string, error: unknown): void => {
    pending.delete(sessionId);
    const count = (failures.get(sessionId) ?? 0) + 1;
    failures.set(sessionId, count);
    if (count >= 3) notice(sessionId);
    console.warn(`[dsh-workbench] 工坊会话未切换到 DIY 模式：${reasonOf(error)}`);
    const delay = Math.min(1000 * 2 ** (count - 1), 8000);
    retryAt.set(sessionId, Date.now() + delay);
    const timer = setTimeout(() => {
      timers.delete(sessionId);
      retryAt.delete(sessionId);
      upgrade();
    }, delay);
    timers.set(sessionId, timer);
  };

  const learnDefault = (): void => {
    if (learnedDefault || learning || presets === undefined) return;
    learning = true;
    void presets
      .list()
      .then((roster) => {
        learning = false;
        if (!roster.ok) return;
        defaultPreset = roster.value.presets.find((one) => one.isDefault)?.id;
        learnedDefault = true;
        upgrade();
      })
      .catch((error: unknown) => {
        learning = false;
        console.warn(`[dsh-workbench] 读不到 dsh 的默认模式，工坊会话按标准模式处理 —— ${String(error)}`);
      });
  };

  const upgrade = (): void => {
    learnDefault();
    const snapshot = sessions.list.getSnapshot() as SessionsSnapshot;
    const sessionId = currentSessionId(snapshot, false);
    if (sessionId === undefined || asked.has(sessionId) || pending.has(sessionId)) return;
    if ((retryAt.get(sessionId) ?? 0) > Date.now()) return;
    const workshop = workshopOf();
    if (workshop === undefined) return;
    if (presets === undefined) return;
    const environments = environmentsOf();
    if (workshopStateOf(workshop, environments) !== 'ready') return;
    const context = currentContextOf({
      workspaces: ctx.workspaces.list.getSnapshot().items,
      sessions: snapshot,
      environments,
      selectedWorkspaceId: selectedProjectId(),
      panelActive: false,
    });
    const workspace = context.workspace;
    const root = context.root;
    const preset = workshopPresetUpgrade({
      workshop:
        workspace?.workspaceId === workshop.workspaceId && root !== null && isWorkshopPath(root),
      blank: snapshot.byId[sessionId]?.blank === true,
      preset: snapshot.byId[sessionId]?.projectionValues?.agentPreset,
      ...(defaultPreset === undefined ? {} : { defaultPreset }),
    });
    if (preset === undefined) return;
    pending.add(sessionId);
    void presets.select(sessionId as SessionId, preset).then(
      (result) => {
        if (result.ok) {
          asked.add(sessionId);
          failures.delete(sessionId);
          retryAt.delete(sessionId);
          pending.delete(sessionId);
          const timer = timers.get(sessionId);
          if (timer !== undefined) clearTimeout(timer);
          timers.delete(sessionId);
          return;
        }
        failed(sessionId, result);
      },
      (error: unknown) => {
        failed(sessionId, error);
      },
    );
  };

  const offSessions = sessions.list.subscribe?.(upgrade) ?? (() => {});
  const offWorkspaces = ctx.workspaces.list.subscribe(upgrade);
  const offEnvironments = ctx.workspaces.environments.subscribe?.(upgrade) ?? (() => {});
  upgrade();
  return () => {
    offSessions();
    offWorkspaces();
    offEnvironments();
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    retryAt.clear();
  };
}
