import { createLifetime, systemTimers, parseFactFrame, type ApiResponse, type CapabilityPayload, type FactTransport } from '@dsh-workbench/shared';
import { apiGet } from '@dsh-workbench/shared';
import { CHANGES_ROUTE, EVENTS_PATH, PANEL_POLL_MS } from '@dsh-workbench/shared';

function sseTransport(options: { readonly onGiveUp: () => void }): FactTransport {
  return {
    start({ onFrame, cursor, onMode }) {
      const lifetime = createLifetime();
      let source: EventSource | null = null;
      let timer: unknown | undefined;
      let attempts = 0;

      const open = (): void => {
        source = new EventSource(`${EVENTS_PATH}?since=${cursor()}`);
        source.onopen = () => onMode?.('sse');
        source.onmessage = (event: MessageEvent) => {
          attempts = 0;
          const frame = parseFactFrame(event.data);
          if (frame !== null) onFrame(frame);
        };
        source.onerror = () => {
          source?.close();
          source = null;
          if (lifetime.disposed) return;
          attempts += 1;
          if (attempts > 1) {
            options.onGiveUp();
            return;
          }
          timer = systemTimers.setTimeout(open, 1000);
        };
      };

      lifetime.onDispose(() => {
        if (timer !== undefined) systemTimers.clearTimeout(timer);
        source?.close();
      });
      open();
      return () => {
        lifetime.dispose();
      };
    },
  };
}

function pollTransport(): FactTransport {
  return {
    start({ onFrame, cursor, onMode }) {
      const lifetime = createLifetime();
      let timer: unknown | undefined;

      onMode?.('polling');

      const tick = async (): Promise<void> => {
        const response = await apiGet<{ epoch?: string; rev?: number; facts?: string[] }>(CHANGES_ROUTE, {
          since: cursor(),
        }).catch(() => null);
        if (lifetime.disposed) return;
        if (response?.ok === true) {
          const frame = parseFactFrame(
            JSON.stringify({ epoch: response.epoch, rev: response.rev, facts: response.facts }),
          );
          if (frame !== null) onFrame(frame);
        }
        if (lifetime.disposed) return;
        timer = systemTimers.setTimeout(() => void tick(), PANEL_POLL_MS);
      };

      lifetime.onDispose(() => {
        if (timer !== undefined) systemTimers.clearTimeout(timer);
      });
      void tick();
      return () => {
        lifetime.dispose();
      };
    },
  };
}

export function createAdaptiveTransport(): FactTransport {
  return {
    start(handlers) {
      const lifetime = createLifetime();
      let stopCurrent: (() => void) | null = null;
      const runPoll = (): void => {
        if (lifetime.disposed) return;
        stopCurrent = pollTransport().start(handlers);
      };
      lifetime.onDispose(() => {
        stopCurrent?.();
      });
      if (typeof EventSource === 'function') {
        stopCurrent = sseTransport({ onGiveUp: runPoll }).start(handlers);
      } else {
        runPoll();
      }
      return () => {
        lifetime.dispose();
      };
    },
  };
}

export function readCapabilityTransport(
  route: string,
  query?: Record<string, string | number | boolean | undefined>,
): Promise<ApiResponse<{ units?: CapabilityPayload[] }>> {
  return apiGet<{ units?: CapabilityPayload[] }>(route, query);
}
