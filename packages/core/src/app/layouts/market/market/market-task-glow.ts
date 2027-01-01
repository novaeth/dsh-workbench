import {
  GLOW,
  buildGlowTrack,
  glowBeadSpecs,
  remapGlowDistance,
  wrapDistance,
  type GlowBeadSpec,
  type GlowTrack,
} from './market-task-glow-geometry';
import { systemTimers } from '@dsh-workbench/shared';

export interface GlowBeadClasses {
  readonly head: string | undefined
  readonly tail: string | undefined
}

export interface BorderGlowController {
  setActive(active: boolean, immediate: boolean): void
  dispose(): void
}

function readTransitionDurationMs(element: HTMLElement): number {
  const match = /^\s*([0-9]*\.?[0-9]+)\s*(m?s)/.exec(getComputedStyle(element).transitionDuration)
  if (match === null) return 0
  const value = Number(match[1])
  return match[2] === 'ms' ? value : value * 1000
}

function applyBeadSpec(element: HTMLSpanElement, spec: GlowBeadSpec, classes: GlowBeadClasses): void {
  const className = spec.kind === 'head' ? classes.head : classes.tail
  element.className = className ?? ''
  const radius = spec.diameter / 2
  element.style.width = `${spec.diameter.toFixed(2)}px`
  element.style.margin = `${(-radius).toFixed(2)}px`
  element.style.opacity = spec.opacity === 1 ? '' : spec.opacity.toFixed(3)
}

export function createBorderGlowController(
  glow: HTMLElement,
  track: HTMLElement,
  beadClasses: GlowBeadClasses,
): BorderGlowController {
  let entries: { readonly element: HTMLSpanElement; readonly animation: Animation }[] = []
  let currentTrack: GlowTrack | null = null
  let currentHeadLag = 0
  let observer: ResizeObserver | null = null
  let active = false
  let clearFadeWait: (() => void) | null = null

  const clearPendingFade = (): void => {
    clearFadeWait?.()
    clearFadeWait = null
  }

  const cancel = (): void => {
    clearPendingFade()
    for (const entry of entries) {
      entry.animation.cancel()
      entry.element.remove()
    }
    entries = []
    observer?.disconnect()
    observer = null
    track.removeAttribute('data-active')
    currentTrack = null
    currentHeadLag = 0
  }

  const sync = (): void => {
    const rect = glow.getBoundingClientRect()
    const radius = parseFloat(getComputedStyle(glow).borderTopLeftRadius) || 0
    const next = buildGlowTrack(rect.width, rect.height, radius)
    if (next === null) return
    if (
      currentTrack !== null
      && Math.abs(next.width - currentTrack.width) < GLOW.resizeEpsilonPx
      && Math.abs(next.height - currentTrack.height) < GLOW.resizeEpsilonPx
      && Math.abs(next.radius - currentTrack.radius) < GLOW.resizeEpsilonPx
    ) {
      return
    }
    const specs = glowBeadSpecs(next.perimeter, Math.min(next.width, next.height))
    let tipDistance = 0
    const headEntry = entries.at(-1)
    if (headEntry === undefined || currentTrack === null) {
      if (typeof track.animate !== 'function') return
      track.setAttribute('data-active', '')
    } else {
      const rawTime = typeof headEntry.animation.currentTime === 'number' ? headEntry.animation.currentTime : 0
      const oldHeadCenter = ((rawTime % currentTrack.duration) / currentTrack.duration) * currentTrack.perimeter
      const oldTip = wrapDistance(oldHeadCenter + currentHeadLag, currentTrack.perimeter)
      tipDistance = remapGlowDistance(currentTrack, oldTip, next)
    }
    for (const removed of entries.splice(specs.length)) {
      removed.animation.cancel()
      removed.element.remove()
    }
    const doc = track.ownerDocument
    for (const [index, spec] of specs.entries()) {
      const beadTime = (wrapDistance(tipDistance - spec.lag, next.perimeter) / next.perimeter) * next.duration
      const existing = entries[index]
      if (existing !== undefined) {
        applyBeadSpec(existing.element, spec, beadClasses)
        const effect = existing.animation.effect as KeyframeEffect
        effect.setKeyframes(next.keyframes)
        effect.updateTiming({ duration: next.duration })
        existing.animation.currentTime = beadTime
      } else {
        const element = doc.createElement('span')
        applyBeadSpec(element, spec, beadClasses)
        track.append(element)
        const animation = element.animate(next.keyframes, {
          duration: next.duration,
          iterations: Infinity,
          easing: 'linear',
        })
        animation.currentTime = beadTime
        if (!active) animation.pause()
        entries.push({ element, animation })
      }
      currentHeadLag = spec.lag
    }
    currentTrack = next
  }

  return {
    setActive(nextActive: boolean, immediate: boolean): void {
      active = nextActive
      clearPendingFade()
      if (nextActive) {
        for (const entry of entries) entry.animation.play()
        sync()
        if (observer === null && typeof ResizeObserver === 'function') {
          observer = new ResizeObserver(() => { sync() })
          observer.observe(glow)
        }
        return
      }
      if (entries.length === 0) {
        cancel()
        return
      }
      const fadeMs = immediate ? 0 : readTransitionDurationMs(glow)
      if (fadeMs <= 0 || getComputedStyle(glow).opacity === '0') {
        cancel()
        return
      }
      for (const entry of entries) entry.animation.pause()
      const onTransitionEnd = (event: TransitionEvent): void => {
        if (event.target === glow && event.propertyName === 'opacity' && !active) cancel()
      }
      const timer = systemTimers.setTimeout(() => {
        
        if (!active) cancel()
      }, fadeMs + GLOW.fadeFallbackExtraMs)
      glow.addEventListener('transitionend', onTransitionEnd)
      clearFadeWait = (): void => {
        glow.removeEventListener('transitionend', onTransitionEnd)
        systemTimers.clearTimeout(timer)
      }
    },
    dispose(): void {
      active = false
      cancel()
    },
  }
}
