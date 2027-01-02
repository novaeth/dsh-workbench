import {
  createEntryReportRuntime,
  currentEntryReportRuntime,
  installEntryReportRuntime,
  type EntryIssue,
  type EntryReportRuntime,
} from '../runtime/entry-report';

let active: EntryReportRuntime = createEntryReportRuntime();

export function resetEntryReport(): void {
  active = createEntryReportRuntime();
  installEntryReportRuntime(active);
}

export function entryIssues(): readonly EntryIssue[] {
  return currentEntryReportRuntime().issues();
}
