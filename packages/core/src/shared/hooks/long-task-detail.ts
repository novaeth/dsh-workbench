type LongTaskDetailOpener = (unit: string, id: string) => void;

let opener: LongTaskDetailOpener | null = null;

export function setLongTaskDetailOpener(next: LongTaskDetailOpener | null): void {
  opener = next;
}

export function openLongTaskDetailOf(unit: string, id: string): void {
  opener?.(unit, id);
}
