export interface RecordFlowPort {
  readonly flowOf: (session: string) => { readonly id: string } | null;
  readonly stepOf: (session: string) => { readonly id: string; readonly title?: string | undefined } | null;
  readonly start: (session: string) => void;
  readonly advance: (session: string, value: unknown) => Promise<void>;
  readonly finish: (session: string) => Promise<void>;
  readonly gaps: (session: string) => readonly string[];
}

export const RECORD_FLOW_ID = 'diy-write-record';
export const RECORD_SEGMENT_CAP = 3;
