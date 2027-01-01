import { createElement as h, useEffect, useRef, useState } from 'react';
import { Button, IconTerminalOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import {
  createBorderGlowController,
  type BorderGlowController,
} from './market-task-glow';
import styles from '../market-shared.module.css';

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = (): void => setReduced(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  return reduced;
}

export interface MarketTaskPillProps {
  readonly label: string;
  readonly status: string;
  readonly running: boolean;
  readonly onOpen: () => void;
}

export function MarketTaskPill({ label, status, running, onOpen }: MarketTaskPillProps): JSX.Element {
  const glowRef = useRef<HTMLSpanElement>(null);
  const trackRef = useRef<HTMLSpanElement>(null);
  const controllerRef = useRef<BorderGlowController | null>(null);
  const reduced = usePrefersReducedMotion();

  useEffect(() => {
    const glow = glowRef.current;
    const track = trackRef.current;
    if (glow === null || track === null) return;
    const controller = createBorderGlowController(glow, track, {
      head: styles.marketTaskBeadHead,
      tail: styles.marketTaskBeadTail,
    });
    controllerRef.current = controller;
    return () => {
      controller.dispose();
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.setActive(running && !reduced, reduced);
  }, [running, reduced]);

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={
        running ? `${styles.marketTaskButton} ${styles.marketTaskRunning}` : styles.marketTaskButton
      }
      icon={<IconTerminalOutlineRegular size={13} />}
      aria-label={label}
      onClick={onOpen}
    >
      {status}
      <span className={styles.marketTaskCount}>1</span>
      <span ref={glowRef} className={styles.marketTaskGlow} aria-hidden="true">
        <span ref={trackRef} className={styles.marketTaskTrack} />
      </span>
    </Button>
  );
}
