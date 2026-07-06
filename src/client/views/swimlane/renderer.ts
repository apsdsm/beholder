import type { BeholderEvent, EventKind } from "../../../shared/events.ts";
import { ROW_HEIGHT, type LaneModel, type LaneRow } from "./lanes.ts";
import type { TimeAxis } from "./axis.ts";

export const RULER_H = 24;

const COLORS = {
  bg: "#12141a",
  rowAlt: "#161923",
  groupRow: "#1a1d26",
  grid: "#232735",
  ruler: "#7a8194",
  nowLine: "#4ade8055",
  prompt: "#4ade80",
  fail: "#ef4444",
  read: "#5aa9e6",
  edit: "#f4a259",
  write: "#f4a259",
  command: "#9d8cff",
  search: "#6b7280",
  task: "#8b93a7",
  other: "#8b93a7",
} as const;

function markColor(kind: EventKind): string {
  return (COLORS as Record<string, string>)[kind] ?? COLORS.other;
}

export interface HitResult {
  event: BeholderEvent;
  row: LaneRow;
  x: number;
  y: number;
}

export class LaneRenderer {
  scrollY = 0;

  private canvas: HTMLCanvasElement;
  private model: LaneModel;
  private axis: TimeAxis;
  private ctx: CanvasRenderingContext2D;
  private cssWidth = 0;
  private cssHeight = 0;

  constructor(canvas: HTMLCanvasElement, model: LaneModel, axis: TimeAxis) {
    this.canvas = canvas;
    this.model = model;
    this.axis = axis;
    this.ctx = canvas.getContext("2d")!;
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.cssWidth = rect.width;
    this.cssHeight = rect.height;
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.axis.width = rect.width;
  }

  get lanesHeight(): number {
    return this.cssHeight - RULER_H;
  }

  clampScroll(): void {
    const max = Math.max(0, this.model.totalHeight() - this.lanesHeight);
    this.scrollY = Math.min(max, Math.max(0, this.scrollY));
  }

  draw(now: number): void {
    const { ctx, cssWidth: w, cssHeight: h } = this;
    if (w === 0) return;
    ctx.clearRect(0, 0, w, h);

    // ruler + vertical grid
    const ticks = this.axis.ticks(now);
    ctx.font = "10px ui-monospace, Menlo, monospace";
    ctx.textBaseline = "middle";
    for (const tick of ticks) {
      ctx.strokeStyle = COLORS.grid;
      ctx.beginPath();
      ctx.moveTo(tick.x + 0.5, RULER_H);
      ctx.lineTo(tick.x + 0.5, h);
      ctx.stroke();
      ctx.fillStyle = COLORS.ruler;
      ctx.fillText(tick.label, tick.x + 4, RULER_H / 2);
    }

    // rows
    const firstRow = Math.floor(this.scrollY / ROW_HEIGHT);
    const lastRow = Math.min(this.model.rows.length - 1, Math.ceil((this.scrollY + this.lanesHeight) / ROW_HEIGHT));
    const viewStart = this.axis.viewStart(now);
    const viewEnd = this.axis.viewEnd(now);

    for (let i = firstRow; i <= lastRow; i++) {
      const row = this.model.rows[i]!;
      const y = RULER_H + i * ROW_HEIGHT - this.scrollY;
      if (row.type === "group") {
        ctx.fillStyle = COLORS.groupRow;
        ctx.fillRect(0, y, w, ROW_HEIGHT);
      } else if (i % 2 === 1) {
        ctx.fillStyle = COLORS.rowAlt;
        ctx.fillRect(0, y, w, ROW_HEIGHT);
      }
    }

    // compressed-gap bands sit above row backgrounds, below marks
    for (const band of this.axis.gapBands(now)) {
      ctx.fillStyle = "#0c0e13";
      ctx.fillRect(band.x0, RULER_H, band.x1 - band.x0, h - RULER_H);
      ctx.strokeStyle = COLORS.grid;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(band.x0 + 0.5, RULER_H);
      ctx.lineTo(band.x0 + 0.5, h);
      ctx.moveTo(band.x1 + 0.5, RULER_H);
      ctx.lineTo(band.x1 + 0.5, h);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = COLORS.ruler;
      ctx.textAlign = "center";
      ctx.fillText(band.label, (band.x0 + band.x1) / 2, RULER_H / 2);
      ctx.textAlign = "left";
    }

    for (let i = firstRow; i <= lastRow; i++) {
      const row = this.model.rows[i]!;
      const y = RULER_H + i * ROW_HEIGHT - this.scrollY;
      this.drawRowMarks(row, y, viewStart, viewEnd, now);
    }

    // prompt hairlines
    for (const prompt of this.model.prompts) {
      if (prompt.ts < viewStart || prompt.ts > viewEnd) continue;
      const x = this.axis.x(prompt.ts, now);
      ctx.strokeStyle = COLORS.prompt;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.moveTo(x + 0.5, RULER_H);
      ctx.lineTo(x + 0.5, h);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = COLORS.prompt;
      ctx.fillRect(x - 2, RULER_H - 6, 5, 5);
    }

    // now line
    if (now >= viewStart && now <= viewEnd) {
      const x = this.axis.x(now, now);
      ctx.strokeStyle = COLORS.nowLine;
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
      ctx.stroke();
    }
  }

  private drawRowMarks(row: LaneRow, y: number, viewStart: number, viewEnd: number, now: number): void {
    const { ctx } = this;
    const events = row.events;
    // events are ts-ordered; find first visible via binary search
    let lo = lowerBound(events, viewStart);
    const dim = row.aggregate;
    for (let i = lo; i < events.length; i++) {
      const ev = events[i]!;
      if (ev.ts > viewEnd) break;
      const x = this.axis.x(ev.ts, now);
      const color = markColor(ev.kind);
      ctx.globalAlpha = dim ? 0.55 : 1;
      const markH = dim ? 8 : ev.kind === "read" || ev.kind === "search" ? 10 : 12;
      const markY = y + (ROW_HEIGHT - markH) / 2;
      if (ev.kind === "read" || ev.kind === "search") {
        ctx.strokeStyle = color;
        ctx.strokeRect(x - 1.5, markY + 0.5, 3, markH - 1);
      } else {
        ctx.fillStyle = color;
        ctx.fillRect(x - 2, markY, 4, markH);
      }
      if (!ev.ok) {
        ctx.strokeStyle = COLORS.fail;
        ctx.strokeRect(x - 3.5, markY - 1.5, 7, markH + 3);
      }
      ctx.globalAlpha = 1;
    }
  }

  /** Find the mark under (x, y) in canvas CSS coordinates, if any. */
  hitTest(x: number, y: number, now: number): HitResult | null {
    if (y < RULER_H) return null;
    const row = this.model.rowAt(y - RULER_H, this.scrollY);
    if (!row) return null;
    const t = this.axis.timeAt(x, now);
    const toleranceMs = (5 / this.axis.pxPerSec) * 1000;
    const events = row.events;
    let best: BeholderEvent | null = null;
    let bestDist = Infinity;
    for (let i = lowerBound(events, t - toleranceMs); i < events.length; i++) {
      const ev = events[i]!;
      if (ev.ts > t + toleranceMs) break;
      const dist = Math.abs(ev.ts - t);
      if (dist < bestDist) {
        best = ev;
        bestDist = dist;
      }
    }
    return best ? { event: best, row, x: this.axis.x(best.ts, now), y } : null;
  }
}

/** First index whose ts >= t. */
function lowerBound(events: BeholderEvent[], t: number): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid]!.ts < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
