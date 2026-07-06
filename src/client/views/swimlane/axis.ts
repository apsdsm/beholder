/**
 * Linear time axis with follow mode (right edge pinned to now + lead) and
 * optional gap compression: real-time gaps longer than GAP_THRESHOLD_MS are
 * squeezed to a fixed GAP_VIRTUAL_MS so idle/thinking stretches don't leave
 * the timeline mostly empty. All view math (pan, zoom, view window) runs in
 * "virtual" time; conversion happens at the edges (x(), timeAt(), ticks()).
 */

const FOLLOW_LEAD_MS = 2_000;
const MIN_PX_PER_SEC = 0.2;
const MAX_PX_PER_SEC = 200;
const TICK_STEPS_S = [1, 2, 5, 15, 30, 60, 120, 300, 900, 1800, 3600, 7200];
const MIN_TICK_PX = 90;

export const GAP_THRESHOLD_MS = 30_000;
const GAP_VIRTUAL_MS = 4_000;

export interface Tick {
  x: number;
  label: string;
}

export interface GapBand {
  x0: number;
  x1: number;
  label: string;
}

interface Gap {
  startReal: number;
  endReal: number;
  startVirtual: number; // toVirtual(startReal), precomputed
}

export class TimeAxis {
  pxPerSec = 6;
  follow = true;
  compress = true;
  /** Canvas width in CSS px; set by the renderer on resize. */
  width = 0;

  /** Left-edge virtual time when not following. */
  private manualStartV = 0;
  private gaps: Gap[] = [];

  /** Provide closed gaps (sorted, non-overlapping) found in the event stream. */
  setGaps(ranges: Array<{ start: number; end: number }>): void {
    let offset = 0;
    this.gaps = ranges.map((r) => {
      const gap = { startReal: r.start, endReal: r.end, startVirtual: r.start - offset };
      offset += r.end - r.start - GAP_VIRTUAL_MS;
      return gap;
    });
  }

  toVirtual(t: number): number {
    if (!this.compress || this.gaps.length === 0) return t;
    let v = t;
    for (const gap of this.gaps) {
      if (t <= gap.startReal) break;
      if (t >= gap.endReal) v -= gap.endReal - gap.startReal - GAP_VIRTUAL_MS;
      else return gap.startVirtual + ((t - gap.startReal) / (gap.endReal - gap.startReal)) * GAP_VIRTUAL_MS;
    }
    return v;
  }

  fromVirtual(v: number): number {
    if (!this.compress || this.gaps.length === 0) return v;
    let offset = 0;
    for (const gap of this.gaps) {
      if (v <= gap.startVirtual) break;
      if (v >= gap.startVirtual + GAP_VIRTUAL_MS) offset += gap.endReal - gap.startReal - GAP_VIRTUAL_MS;
      else return gap.startReal + ((v - gap.startVirtual) / GAP_VIRTUAL_MS) * (gap.endReal - gap.startReal);
    }
    return v + offset;
  }

  private viewStartV(now: number): number {
    if (this.follow) return this.toVirtual(now) + FOLLOW_LEAD_MS - (this.width / this.pxPerSec) * 1000;
    return this.manualStartV;
  }

  private viewEndV(now: number): number {
    return this.viewStartV(now) + (this.width / this.pxPerSec) * 1000;
  }

  viewStart(now: number): number {
    return this.fromVirtual(this.viewStartV(now));
  }

  viewEnd(now: number): number {
    return this.fromVirtual(this.viewEndV(now));
  }

  x(t: number, now: number): number {
    return ((this.toVirtual(t) - this.viewStartV(now)) / 1000) * this.pxPerSec;
  }

  timeAt(x: number, now: number): number {
    return this.fromVirtual(this.viewStartV(now) + (x / this.pxPerSec) * 1000);
  }

  /** Pan by pixels; any pan disengages follow. */
  panBy(dx: number, now: number): void {
    this.manualStartV = this.viewStartV(now) - (dx / this.pxPerSec) * 1000;
    this.follow = false;
  }

  /** Zoom keeping the time under anchorX fixed. Follow mode stays engaged. */
  zoomAt(factor: number, anchorX: number, now: number): void {
    const anchorV = this.viewStartV(now) + (anchorX / this.pxPerSec) * 1000;
    this.pxPerSec = Math.min(MAX_PX_PER_SEC, Math.max(MIN_PX_PER_SEC, this.pxPerSec * factor));
    if (!this.follow) {
      this.manualStartV = anchorV - (anchorX / this.pxPerSec) * 1000;
    }
  }

  engageFollow(): void {
    this.follow = true;
  }

  toggleCompress(): void {
    this.compress = !this.compress;
    this.follow = true; // manual offsets don't survive the domain change
  }

  ticks(now: number): Tick[] {
    const step = (TICK_STEPS_S.find((s) => s * this.pxPerSec >= MIN_TICK_PX) ?? 7200) * 1000;
    const startV = this.viewStartV(now);
    const endV = this.viewEndV(now);
    const out: Tick[] = [];
    for (let v = Math.ceil(startV / step) * step; v <= endV; v += step) {
      out.push({
        x: ((v - startV) / 1000) * this.pxPerSec,
        label: fmtTick(this.fromVirtual(v), step / 1000),
      });
    }
    return out;
  }

  /** Visible compressed-gap bands, for the renderer to mark. */
  gapBands(now: number): GapBand[] {
    if (!this.compress) return [];
    const startV = this.viewStartV(now);
    const endV = this.viewEndV(now);
    const out: GapBand[] = [];
    for (const gap of this.gaps) {
      const v0 = gap.startVirtual;
      const v1 = gap.startVirtual + GAP_VIRTUAL_MS;
      if (v1 < startV || v0 > endV) continue;
      out.push({
        x0: ((v0 - startV) / 1000) * this.pxPerSec,
        x1: ((v1 - startV) / 1000) * this.pxPerSec,
        label: "≈ " + fmtDuration(gap.endReal - gap.startReal),
      });
    }
    return out;
  }
}

function fmtTick(t: number, stepS: number): string {
  const d = new Date(t);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (stepS >= 60) return `${hh}:${mm}`;
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

function fmtDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m}m${s % 60}s` : `${m}m`;
  return `${Math.floor(m / 60)}h${m % 60}m`;
}
