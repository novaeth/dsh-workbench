import { createElement as h, type ReactNode } from 'react';
import styles from './AddModule.module.css';

export function AddModuleWarning({ children }: { readonly children: ReactNode }) {
  return h('p', { className: styles.resultWarn, role: 'alert' }, children);
}
