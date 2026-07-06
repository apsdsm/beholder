/** Linear time axis with follow mode: right edge pinned to now + lead. */

const FOLLOW_LEAD_MS = 2_000;
const MIN_PX_PER_SEC = 0.2;
const MAX_PX_PER_SEC = 200;
const TICK_STEPS_S = [1, 2, 5, 15, 30, 60, 120, 300, 900, 1800, 3600, 7200];
const MIN_TICK_PX = 90;

export interface Tick {
  x: number;
  label: string;
}

export class TimeAxis {
  pxPerSec = 6;
  follow = true;
  /** Canvas width in CSS px; set by the renderer on resize. */
  width = 0;
  /** Left-edge time when not following. */
  private manualStartMs = 0;

  viewStart(now: number): number {
    if (this.follow) return this.viewEnd(now) - (this.width / this.pxPerSec) * 1000;
    return this.manualStartMs;
  }

  viewEnd(now: number): number {
    if (this.follow) return now + FOLLOW_LEAD_MS;
    return this.manualStartMs + (this.width / this.pxPerSec) * 1000;
  }

  x(t: number, now: number): number {
    return ((t - this.viewStart(now)) / 1000) * this.pxPerSec;
  }

  timeAt(x: number, now: number): number {
    return this.viewStart(now) + (x / this.pxPerSec) * 1000;
  }

  /** Pan by pixels; any pan disengages follow. */
  panBy(dx: number, now: number): void {
    this.manualStartMs = this.viewStart(now) - (dx / this.pxPerSec) * 1000;
    this.follow = false;
  }

  /** Zoom keeping the time under anchorX fixed. Follow mode stays engaged. */
  zoomAt(factor: number, anchorX: number, now: number): void {
    const anchorT = this.timeAt(anchorX, now);
    this.pxPerSec = Math.min(MAX_PX_PER_SEC, Math.max(MIN_PX_PER_SEC, this.pxPerSec * factor));
    if (!this.follow) {
      this.manualStartMs = anchorT - (anchorX / this.pxPerSec) * 1000;
    }
  }

  engageFollow(): void {
    this.follow = true;
  }

  ticks(now: number): Tick[] {
    const step = TICK_STEPS_S.find((s) => s * this.pxPerSec >= MIN_TICK_PX) ?? 7200;
    const start = this.viewStart(now);
    const end = this.viewEnd(now);
    const out: Tick[] = [];
    let t = Math.ceil(start / (step * 1000)) * step * 1000;
    for (; t <= end; t += step * 1000) {
      out.push({ x: this.x(t, now), label: fmtTick(t, step) });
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
