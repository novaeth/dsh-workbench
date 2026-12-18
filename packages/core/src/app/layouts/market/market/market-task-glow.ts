export const GLOW = {
  speedPxPerSecond: 48, minDurationMs: 3600, maxDurationMs: 6750, arcShare: 0.3, minArcLengthPx: 30,
  headShare: 0.2, minHeadPx: 6, maxHeadPx: 12, tailMinRadiusRatio: 0.92, tailOppositeClearancePx: 4,
  tailLagRadiusRatio: 0.72, tailStepRatio: 0.82, tailFinalMergeRatio: 0.35, tailDecaySpan: 0.92,
  tailDecayExponent: 1.5, tailDecayScale: 0.92, tailOpacityFitSteps: 8, tailMinOpacity: 0.02,
  cornerSegments: 3, resizeEpsilonPx: 0.05, fadeFallbackExtraMs: 50,
} as const;

export interface GlowBeadClasses {
  
  readonly head: string | undefined
  
  readonly tail: string | undefined
}

export interface GlowBeadSpec {
  
  readonly kind: 'head' | 'tail'
  
  readonly lag: number
  
  readonly diameter: number
  
  readonly opacity: number
}

export interface GlowTrack {
  
  readonly width: number
  
  readonly height: number
  
  readonly radius: number
  
  readonly top: number
  
  readonly side: number
  
  readonly arc: number
  
  readonly perimeter: number
  
  readonly duration: number
  
  readonly keyframes: Keyframe[]
}

export interface BorderGlowController {
  
  setActive(active: boolean, immediate: boolean): void
  
  dispose(): void
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function wrapDistance(distance: number, perimeter: number): number {
  return ((distance % perimeter) + perimeter) % perimeter
}

export function glowBeadSpecs(perimeter: number, minSide: number): readonly GlowBeadSpec[] {
  const totalLength = Math.max(GLOW.minArcLengthPx, perimeter * GLOW.arcShare)
  const headDiameter = clamp(totalLength * GLOW.headShare, GLOW.minHeadPx, GLOW.maxHeadPx)
  const minTailRadius = headDiameter * GLOW.tailMinRadiusRatio
  const maxTailRadius = Math.max(minTailRadius, minSide - GLOW.tailOppositeClearancePx)
  const tailSpan = totalLength - headDiameter
  let previous = { lag: headDiameter, radius: minTailRadius, target: 1, opacity: 1 }
  const tails = [previous]
  const makeTail = (beadLag: number, beadRadius: number): typeof previous => {
    const t = clamp((beadLag - headDiameter) / tailSpan, 0, 1)
    const target = ((1 - t * GLOW.tailDecaySpan) ** GLOW.tailDecayExponent) * GLOW.tailDecayScale
    return { lag: beadLag, radius: beadRadius, target, opacity: target }
  }
  let lag = headDiameter + minTailRadius * GLOW.tailStepRatio
  while (true) {
    const radius = Math.min(maxTailRadius, Math.max(minTailRadius, lag * GLOW.tailLagRadiusRatio))
    if (lag + radius >= totalLength - 0.5) {
      const finalRadius = clamp(
        totalLength * (GLOW.tailLagRadiusRatio / (1 + GLOW.tailLagRadiusRatio)),
        minTailRadius,
        maxTailRadius,
      )
      const finalLag = totalLength - finalRadius
      const cap = makeTail(finalLag, finalRadius)
      if (finalLag - previous.lag > finalRadius * GLOW.tailFinalMergeRatio) {
        tails.push(cap)
      } else {
        previous.lag = cap.lag
        previous.radius = cap.radius
        previous.target = cap.target
        previous.opacity = cap.opacity
      }
      break
    }
    previous = makeTail(lag, radius)
    tails.push(previous)
    lag += radius * GLOW.tailStepRatio
  }

  const backToFront = [...tails].reverse()
  for (let iter = 0; iter < GLOW.tailOpacityFitSteps; iter += 1) {
    for (const [index, bead] of tails.entries()) {
      if (index === 0) continue
      let alpha = 0
      for (const other of backToFront) {
        const weight = Math.max(0, 1 - Math.abs(bead.lag - other.lag) / other.radius)
        if (weight > 0) alpha += other.opacity * weight * (1 - alpha)
      }
      bead.opacity = clamp(bead.opacity * (bead.target / alpha), GLOW.tailMinOpacity, 1)
    }
  }

  const specs: GlowBeadSpec[] = backToFront.map(bead => ({
    kind: 'tail',
    lag: bead.lag,
    diameter: bead.radius * 2,
    opacity: bead.opacity,
  }))
  specs.push({
    kind: 'head',
    lag: headDiameter / 2,
    diameter: headDiameter,
    opacity: 1,
  })
  return specs
}

export function buildGlowTrack(width: number, height: number, radius: number): GlowTrack | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null
  const r = Number.isFinite(radius) ? clamp(radius, 0, Math.min(width, height) / 2) : 0
  const top = Math.max(0, width - 2 * r)
  const side = Math.max(0, height - 2 * r)
  const arc = (Math.PI / 2) * r
  const perimeter = 2 * top + 2 * side + 4 * arc

  const keyframes: Keyframe[] = []
  let distance = 0
  const push = (x: number, y: number, at: number): void => {
    keyframes.push({
      offset: at / perimeter,
      transform: `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`,
    })
  }
  const pushArc = (cx: number, cy: number, startAngle: number, endAngle: number, isFinal = false): void => {
    if (arc === 0) return
    const limit = isFinal ? GLOW.cornerSegments - 1 : GLOW.cornerSegments
    for (let step = 1; step <= limit; step += 1) {
      const fraction = step / GLOW.cornerSegments
      const angle = startAngle + (endAngle - startAngle) * fraction
      push(cx + r * Math.cos(angle), cy + r * Math.sin(angle), distance + arc * fraction)
    }
    distance += arc
  }

  push(r, 0, 0)
  if (top > 0) {
    distance += top
    push(width - r, 0, distance)
  }
  pushArc(width - r, r, -Math.PI / 2, 0)
  if (side > 0) {
    distance += side
    push(width, height - r, distance)
  }
  pushArc(width - r, height - r, 0, Math.PI / 2)
  if (top > 0) {
    distance += top
    push(r, height, distance)
  }
  pushArc(r, height - r, Math.PI / 2, Math.PI)
  if (side > 0) {
    distance += side
    if (arc > 0) push(0, r, distance)
  }
  pushArc(r, r, Math.PI, Math.PI * 1.5, true)
  keyframes.push({
    offset: 1,
    transform: `translate3d(${r.toFixed(2)}px, 0.00px, 0)`,
  })

  return {
    width,
    height,
    radius: r,
    top,
    side,
    arc,
    perimeter,
    duration: clamp((perimeter / GLOW.speedPxPerSecond) * 1000, GLOW.minDurationMs, GLOW.maxDurationMs),
    keyframes,
  }
}

export function remapGlowDistance(previous: GlowTrack, distance: number, next: GlowTrack): number {
  const s = wrapDistance(distance, previous.perimeter)

  if (s < previous.top) {
    return (s / previous.top) * next.top
  }
  let base = previous.top

  if (s < base + previous.arc) {
    return next.top + ((s - base) / previous.arc) * next.arc
  }
  base += previous.arc

  if (s < base + previous.side) {
    return next.top + next.arc + ((s - base) / previous.side) * next.side
  }
  base += previous.side

  if (s < base + previous.arc) {
    return next.top + next.arc + next.side + ((s - base) / previous.arc) * next.arc
  }
  base += previous.arc

  if (s < base + previous.top) {
    return next.top + 2 * next.arc + next.side + ((s - base) / previous.top) * next.top
  }
  base += previous.top

  if (s < base + previous.arc) {
    return 2 * next.top + 2 * next.arc + next.side + ((s - base) / previous.arc) * next.arc
  }
  base += previous.arc

  if (s < base + previous.side) {
    return 2 * next.top + 3 * next.arc + next.side + ((s - base) / previous.side) * next.side
  }
  base += previous.side

  const fraction = previous.arc > 0 ? (s - base) / previous.arc : 0
  return 2 * next.top + 3 * next.arc + 2 * next.side + fraction * next.arc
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
      const timer = setTimeout(() => {
        
        if (!active) cancel()
      }, fadeMs + GLOW.fadeFallbackExtraMs)
      glow.addEventListener('transitionend', onTransitionEnd)
      clearFadeWait = (): void => {
        glow.removeEventListener('transitionend', onTransitionEnd)
        clearTimeout(timer)
      }
    },
    dispose(): void {
      active = false
      cancel()
    },
  }
}
