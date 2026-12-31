import { describe, expect, it } from 'vitest';
import {
  GLOW,
  buildGlowTrack,
  glowBeadSpecs,
  remapGlowDistance,
  wrapDistance,
} from '../market/market-task-glow-geometry';

describe('buildGlowTrack', () => {
  it('非正或非有限尺寸返回 null', () => {
    expect(buildGlowTrack(0, 10, 2)).toBeNull();
    expect(buildGlowTrack(10, 0, 2)).toBeNull();
    expect(buildGlowTrack(-10, 10, 2)).toBeNull();
    expect(buildGlowTrack(Number.NaN, 10, 2)).toBeNull();
    expect(buildGlowTrack(10, Number.POSITIVE_INFINITY, 2)).toBeNull();
  });

  it('半径夹到 min(w, h) / 2，坏半径当 0', () => {
    expect(buildGlowTrack(100, 40, 100)?.radius).toBe(20);
    expect(buildGlowTrack(100, 40, -5)?.radius).toBe(0);
    expect(buildGlowTrack(100, 40, Number.NaN)?.radius).toBe(0);
  });

  it('周长按 2top + 2side + 4arc 算，keyframes 首尾 offset 为 0 与 1 且递增', () => {
    const track = buildGlowTrack(200, 100, 16);
    if (track === null) throw new Error('missing track');
    expect(track.top).toBeCloseTo(168, 10);
    expect(track.side).toBeCloseTo(68, 10);
    expect(track.arc).toBeCloseTo((Math.PI / 2) * 16, 10);
    expect(track.perimeter).toBeCloseTo(2 * track.top + 2 * track.side + 4 * track.arc, 10);
    expect(track.keyframes[0]?.offset).toBe(0);
    expect(track.keyframes.at(-1)?.offset).toBe(1);
    for (let index = 1; index < track.keyframes.length; index += 1) {
      const prev = track.keyframes[index - 1]?.offset ?? 0;
      const current = track.keyframes[index]?.offset ?? 0;
      expect(current).toBeGreaterThan(prev);
    }
    expect(track.keyframes[0]?.transform).toBe('translate3d(16.00px, 0.00px, 0)');
    expect(track.keyframes.at(-1)?.transform).toBe('translate3d(16.00px, 0.00px, 0)');
  });

  it('零半径只走四段直线的 keyframe', () => {
    const track = buildGlowTrack(10, 10, 0);
    if (track === null) throw new Error('missing track');
    expect(track.perimeter).toBe(40);
    expect(track.keyframes.map((frame) => frame.offset)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  it('duration 按周长算并夹在 minDurationMs / maxDurationMs', () => {
    expect(buildGlowTrack(200, 100, 16)?.duration).toBe(GLOW.maxDurationMs);
    expect(buildGlowTrack(10, 10, 0)?.duration).toBe(GLOW.minDurationMs);
    const middle = buildGlowTrack(60, 40, 0);
    expect(middle?.duration).toBeCloseTo((200 / GLOW.speedPxPerSecond) * 1000, 6);
  });
});

describe('glowBeadSpecs', () => {
  const tailTotalOf = (perimeter: number): number => Math.max(GLOW.minArcLengthPx, perimeter * GLOW.arcShare);

  it('末尾是 head，diameter 夹在 minHeadPx / maxHeadPx 之间', () => {
    const small = glowBeadSpecs(20, 20);
    const head = small.at(-1);
    expect(head?.kind).toBe('head');
    expect(head?.opacity).toBe(1);
    expect(head?.diameter).toBe(GLOW.minHeadPx);
    const large = glowBeadSpecs(800, 180).at(-1);
    expect(large?.kind).toBe('head');
    expect(large?.opacity).toBe(1);
    expect(large?.diameter).toBe(GLOW.maxHeadPx);
    expect(large?.diameter).toBeLessThanOrEqual(GLOW.maxHeadPx);
    expect(large?.diameter).toBeGreaterThanOrEqual(GLOW.minHeadPx);
  });

  it('tail 都在合法区间，lag 自前向后递减且不越过周长', () => {
    const specs = glowBeadSpecs(400, 100);
    const tails = specs.filter((spec) => spec.kind === 'tail');
    expect(tails.length).toBeGreaterThan(0);
    const total = tailTotalOf(400);
    for (const [index, tail] of tails.entries()) {
      expect(tail.opacity).toBeGreaterThanOrEqual(GLOW.tailMinOpacity);
      expect(tail.opacity).toBeLessThanOrEqual(1);
      expect(tail.diameter).toBeGreaterThan(0);
      expect(tail.lag).toBeGreaterThan(0);
      expect(tail.lag).toBeLessThanOrEqual(total);
      if (index > 0) expect(tail.lag).toBeLessThan(tails[index - 1]?.lag ?? 0);
    }
    expect(tails.at(-1)?.lag).toBeGreaterThan(GLOW.minHeadPx);
  });

  it('不同周长的尾珠数与尺寸随之变化', () => {
    const short = glowBeadSpecs(200, 60);
    const long = glowBeadSpecs(800, 180);
    expect(long.length).toBeGreaterThan(short.length);
    const longestTail = long.find((spec) => spec.kind === 'tail');
    const shortestTail = short.find((spec) => spec.kind === 'tail');
    expect(longestTail?.diameter).toBeGreaterThan(shortestTail?.diameter ?? 0);
    expect(longestTail?.diameter).not.toBe(shortestTail?.diameter);
  });
});

describe('remapGlowDistance', () => {
  const prev = buildGlowTrack(200, 100, 16);
  const next = buildGlowTrack(300, 120, 20);
  if (prev === null || next === null) throw new Error('missing tracks');

  const boundsOf = (track: typeof prev): number[] => {
    const values = [0];
    let base = 0;
    for (const length of [track.top, track.arc, track.side, track.arc, track.top, track.arc, track.side, track.arc]) {
      base += length;
      values.push(base);
    }
    return values;
  };

  it('同形状恒等', () => {
    const bounds = boundsOf(prev);
    for (let index = 0; index < 8; index += 1) {
      const start = bounds[index] ?? 0;
      const end = bounds[index + 1] ?? 0;
      const mid = (start + end) / 2;
      expect(remapGlowDistance(prev, start, prev)).toBeCloseTo(start, 8);
      expect(remapGlowDistance(prev, mid, prev)).toBeCloseTo(mid, 8);
    }
  });

  it('八段边界点映射到目标轨道的对应边界', () => {
    const fromBounds = boundsOf(prev);
    const toBounds = boundsOf(next);
    for (let index = 0; index < 8; index += 1) {
      expect(remapGlowDistance(prev, fromBounds[index] ?? 0, next)).toBeCloseTo(toBounds[index] ?? 0, 8);
    }
    for (let index = 0; index < 8; index += 1) {
      const start = fromBounds[index] ?? 0;
      const end = fromBounds[index + 1] ?? 0;
      const toStart = toBounds[index] ?? 0;
      const toEnd = toBounds[index + 1] ?? 0;
      const mid = (start + end) / 2;
      expect(remapGlowDistance(prev, mid, next)).toBeCloseTo((toStart + toEnd) / 2, 8);
    }
  });

  it('起点 0 与周长回绕到同一处', () => {
    expect(remapGlowDistance(prev, 0, next)).toBe(0);
    expect(remapGlowDistance(prev, prev.perimeter, next)).toBe(0);
    expect(remapGlowDistance(prev, prev.perimeter + 10, next)).toBeCloseTo(
      remapGlowDistance(prev, 10, next),
      8,
    );
    expect(remapGlowDistance(prev, -10, next)).toBeCloseTo(
      remapGlowDistance(prev, prev.perimeter - 10, next),
      8,
    );
  });
});

describe('wrapDistance', () => {
  it('负数与超周长都归一到 [0, perimeter)', () => {
    expect(wrapDistance(0, 10)).toBe(0);
    expect(wrapDistance(10, 10)).toBe(0);
    expect(wrapDistance(25, 10)).toBe(5);
    expect(wrapDistance(-5, 10)).toBe(5);
    expect(wrapDistance(-25, 10)).toBe(5);
  });
});
