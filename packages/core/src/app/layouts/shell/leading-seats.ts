export type LeadingSeat = 'opener' | 'newSession';

export function leadingSeats(deployment: 'web' | 'desktop', canCreateSession: boolean): readonly LeadingSeat[] {
  return deployment === 'desktop' && canCreateSession ? ['opener', 'newSession'] : ['opener'];
}
