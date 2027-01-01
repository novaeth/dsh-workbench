export function visible(): boolean {
  return typeof document === 'undefined' ? true : document.visibilityState !== 'hidden';
}

export function subscribe(listener: () => void): () => void {
  if (typeof document === 'undefined') return () => {};
  document.addEventListener('visibilitychange', listener);
  return () => {
    document.removeEventListener('visibilitychange', listener);
  };
}
