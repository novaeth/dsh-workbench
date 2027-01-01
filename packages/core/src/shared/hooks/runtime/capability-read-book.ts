import { createLatestTicketSequence } from '@dsh-workbench/shared';

export interface CapabilityReadTicket {
  readonly force: boolean;
  readonly seq: number;
  readonly epoch: number;
}

export interface CapabilityReadBook {
  open(force: boolean): CapabilityReadTicket;
  mayLand(ticket: CapabilityReadTicket): boolean;
  landed(ticket: CapabilityReadTicket): void;
  share<T>(force: boolean, load: (force: boolean) => Promise<T>): Promise<T>;
  epoch(): number;
  bumpEpoch(): void;
  reset(): void;
}

export function createCapabilityReadBook(): CapabilityReadBook {
  const epochs = createLatestTicketSequence();
  const reads = createLatestTicketSequence();
  let newestForceSeq = -1;
  let lastForceDone = 0;
  let shared: { readonly force: boolean; readonly epoch: number; readonly promise: Promise<unknown> } | null = null;

  function open(force: boolean): CapabilityReadTicket {
    const seq = reads.latest().id;
    if (force) newestForceSeq = seq;
    return { force, seq, epoch: epochs.currentId() };
  }

  function mayLand(ticket: CapabilityReadTicket): boolean {
    if (ticket.epoch !== epochs.currentId()) return false;
    if (!ticket.force && ticket.seq < newestForceSeq) return false;
    if (!ticket.force && ticket.seq <= lastForceDone) return false;
    return true;
  }

  function landed(ticket: CapabilityReadTicket): void {
    if (ticket.force) lastForceDone = reads.currentId();
  }

  function share<T>(force: boolean, load: (force: boolean) => Promise<T>): Promise<T> {
    const at = epochs.currentId();
    if (shared !== null && shared.force === force && shared.epoch === at) {
      return shared.promise as Promise<T>;
    }
    const promise = load(force).finally(() => {
      if (shared?.promise === promise) shared = null;
    });
    shared = { force, epoch: at, promise };
    return promise;
  }

  function reset(): void {
    shared = null;
    epochs.latest();
    reads.reset();
    newestForceSeq = -1;
    lastForceDone = 0;
  }

  return {
    open,
    mayLand,
    landed,
    share,
    epoch: () => epochs.currentId(),
    bumpEpoch: () => {
      epochs.latest();
    },
    reset,
  };
}