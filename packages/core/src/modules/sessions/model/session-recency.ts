export interface RecencyKey {
  readonly id: string;
  readonly updatedAt: number;
}

export function compareByRecency(left: RecencyKey, right: RecencyKey): number {
  if (left.updatedAt !== right.updatedAt) return right.updatedAt - left.updatedAt;
  if (left.id === right.id) return 0;
  return left.id < right.id ? -1 : 1;
}
