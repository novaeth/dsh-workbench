export interface LatestTicket {
  readonly id: number;
  current(): boolean;
}

export interface LatestTickets {
  open(): LatestTicket;
  invalidate(): void;
  reset(): void;
  currentId(): number;
}

export function createLatestTickets(): LatestTickets {
  let seq = 0;
  let newest: LatestTicket | null = null;
  return {
    open() {
      seq += 1;
      const ticket: LatestTicket = {
        id: seq,
        current: () => newest === ticket,
      };
      newest = ticket;
      return ticket;
    },
    invalidate() {
      newest = null;
    },
    reset() {
      newest = null;
      seq = 0;
    },
    currentId: () => newest?.id ?? seq,
  };
}
