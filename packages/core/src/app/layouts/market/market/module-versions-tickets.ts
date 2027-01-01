import type { CapabilityProbeState } from '@/shared/hooks/runtime/capability-store';

export type VersionsScope = 'all' | 'modules' | 'plugins';
export type VersionsPart = Exclude<VersionsScope, 'all'>;

export type VersionsCheck = CapabilityProbeState;

export interface ReadTicket {
  readonly part: VersionsPart;
  readonly check: boolean;
  readonly force: boolean;
  readonly epoch: number;
  readonly seq: number;
  readonly checkSeq: number;
}

export interface ReadTicketRun {
  readonly kind: 'data' | 'check' | 'source';
  readonly force: boolean;
  readonly scope: VersionsScope;
}

export interface CheckSeats {
  readonly modulesCheck: VersionsCheck;
  readonly pluginsCheck: VersionsCheck;
  readonly allChecking: boolean;
}

export interface ReadTickets {
  open(run: ReadTicketRun): readonly ReadTicket[];
  superseded(ticket: ReadTicket): boolean;
  land(ticket: ReadTicket, outcome: { readonly ok: boolean; readonly at: number }): VersionsCheck;
  release(ticket: ReadTicket): VersionsCheck | undefined;
  markChecking(scope: VersionsScope): CheckSeats;
  openCheckAll(run: ReadTicketRun): number | undefined;
  checkAllSettled(ticket: number): boolean;
  openWorkbench(): number;
  workbenchSettled(ticket: number): boolean;
  epoch(): number;
  bumpEpoch(): void;
}

const IDLE: VersionsCheck = { checking: false, failed: false, checkedAt: null };

function partsOf(scope: VersionsScope): readonly VersionsPart[] {
  return scope === 'all' ? ['modules', 'plugins'] : [scope];
}

export function createReadTickets(): ReadTickets {
  const seq: Record<VersionsPart, number> = { modules: 0, plugins: 0 };
  const checkSeq: Record<VersionsPart, number> = { modules: 0, plugins: 0 };
  const newestForceSeq: Record<VersionsPart, number> = { modules: -1, plugins: -1 };
  const newestDataSeq: Record<VersionsPart, number> = { modules: -1, plugins: -1 };
  const seats: Record<VersionsPart, VersionsCheck> = { modules: IDLE, plugins: IDLE };
  let epoch = 0;
  let checkAllSeq = 0;
  let workbenchCheckSeq = 0;
  let allChecking = false;

  return {
    open(run) {
      const check = run.kind === 'check';
      const tickets: ReadTicket[] = [];
      for (const part of partsOf(run.scope)) {
        const ticket = (seq[part] += 1);
        const checkTicket = check ? (checkSeq[part] += 1) : 0;
        if (run.force) newestForceSeq[part] = ticket;
        if (!check) newestDataSeq[part] = ticket;
        tickets.push({ part, check, force: run.force, epoch, seq: ticket, checkSeq: checkTicket });
      }
      return tickets;
    },
    superseded(ticket) {
      if (!ticket.check) return ticket.seq < newestDataSeq[ticket.part];
      return !ticket.force && ticket.seq < newestForceSeq[ticket.part];
    },
    land(ticket, outcome) {
      const seat = seats[ticket.part];
      const next: VersionsCheck = {
        checking: ticket.checkSeq === checkSeq[ticket.part] ? false : seat.checking,
        failed: !outcome.ok,
        checkedAt: outcome.ok ? outcome.at : seat.checkedAt,
      };
      seats[ticket.part] = next;
      return next;
    },
    release(ticket) {
      const seat = seats[ticket.part];
      if (!(ticket.checkSeq === checkSeq[ticket.part] && seat.checking)) return undefined;
      const next = { ...seat, checking: false };
      seats[ticket.part] = next;
      return next;
    },
    markChecking(scope) {
      const mark = (seat: VersionsCheck): VersionsCheck => (seat.checking ? seat : { ...seat, checking: true });
      if (scope !== 'plugins') seats.modules = mark(seats.modules);
      if (scope !== 'modules') seats.plugins = mark(seats.plugins);
      allChecking = scope === 'all' || allChecking;
      return { modulesCheck: seats.modules, pluginsCheck: seats.plugins, allChecking };
    },
    openCheckAll(run) {
      if (run.kind !== 'check' || run.scope !== 'all') return undefined;
      checkAllSeq += 1;
      return checkAllSeq;
    },
    checkAllSettled(ticket) {
      if (ticket !== checkAllSeq || !allChecking) return false;
      allChecking = false;
      return true;
    },
    openWorkbench() {
      workbenchCheckSeq += 1;
      return workbenchCheckSeq;
    },
    workbenchSettled(ticket) {
      return ticket === workbenchCheckSeq;
    },
    epoch: () => epoch,
    bumpEpoch() {
      epoch += 1;
    },
  };
}