import type { AppState } from "../../state.ts";
import { LaneModel, ROW_HEIGHT } from "./lanes.ts";
import { TimeAxis, GAP_THRESHOLD_MS } from "./axis.ts";
import { LaneRenderer, RULER_H, type HitResult } from "./renderer.ts";
import { attachInteractions } from "./interact.ts";

function fmtTime(ts: number): string {
  return new Date(ts).toLocaleTimeString("en-GB", { hour12: false });
}

export function createSwimlanes(root: HTMLElement, state: AppState): { render: () => void; destroy: () => void } {
  root.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "view lanes-view";
  wrap.innerHTML = `
    <div class="lanes-toolbar">
      <button class="follow-btn">⏵ follow</button>
      <button class="gaps-btn active" title="compress idle gaps > 30s">≈ gaps</button>
      <button class="expand-btn">expand all</button>
      <button class="collapse-btn">collapse all</button>
      <span class="lanes-hint">drag/scroll to pan · ctrl+scroll to zoom</span>
    </div>
    <div class="lanes-body">
      <div class="lane-labels"><div class="lane-labels-inner"></div></div>
      <canvas class="lanes-canvas"></canvas>
      <div class="lane-tooltip" hidden></div>
    </div>`;
  root.appendChild(wrap);

  const canvas = wrap.querySelector<HTMLCanvasElement>(".lanes-canvas")!;
  const labelsInner = wrap.querySelector<HTMLElement>(".lane-labels-inner")!;
  const tooltip = wrap.querySelector<HTMLElement>(".lane-tooltip")!;
  const followBtn = wrap.querySelector<HTMLButtonElement>(".follow-btn")!;

  const model = new LaneModel();
  const axis = new TimeAxis();
  const renderer = new LaneRenderer(canvas, model, axis);

  let labelsStale = true;

  function rebuildLabels(): void {
    labelsInner.innerHTML = "";
    labelsInner.style.height = model.totalHeight() + "px";
    for (const row of model.rows) {
      const div = document.createElement("div");
      div.className = `lane-label lane-${row.type}`;
      div.style.height = ROW_HEIGHT + "px";
      if (row.type === "group") {
        const caret = row.aggregate ? "▸" : "▾";
        div.textContent = `${caret} ${row.label}`;
        div.title = "click to collapse/expand";
        const key = row.groupKey!;
        div.addEventListener("click", () => {
          const session = state.selected;
          if (session) {
            model.toggle(key, session);
            labelsStale = true;
          }
        });
      } else {
        div.textContent = row.label;
        div.title = row.label;
        if (row.indent) div.style.paddingLeft = "22px";
      }
      labelsInner.appendChild(div);
    }
  }

  wrap.querySelector(".expand-btn")!.addEventListener("click", () => {
    const session = state.selected;
    if (session) {
      model.setAllCollapsed(false, session);
      labelsStale = true;
    }
  });
  wrap.querySelector(".collapse-btn")!.addEventListener("click", () => {
    const session = state.selected;
    if (session) {
      model.setAllCollapsed(true, session);
      labelsStale = true;
    }
  });
  followBtn.addEventListener("click", () => axis.engageFollow());
  const gapsBtn = wrap.querySelector<HTMLButtonElement>(".gaps-btn")!;
  gapsBtn.addEventListener("click", () => {
    axis.toggleCompress();
    gapsBtn.classList.toggle("active", axis.compress);
  });

  // Recompute compressed gaps when the event stream grows.
  let gapSessionId: string | null = null;
  let gapEventCount = -1;
  function syncGaps(session: NonNullable<typeof state.selected>): void {
    if (session.info.sessionId === gapSessionId && session.events.length === gapEventCount) return;
    gapSessionId = session.info.sessionId;
    gapEventCount = session.events.length;
    const ranges: Array<{ start: number; end: number }> = [];
    for (let i = 1; i < session.events.length; i++) {
      const prev = session.events[i - 1]!.ts;
      const cur = session.events[i]!.ts;
      if (cur - prev > GAP_THRESHOLD_MS) ranges.push({ start: prev, end: cur });
    }
    axis.setGaps(ranges);
  }

  // Live sessions follow wall-clock; ended sessions pin to their last event
  // so follow mode frames the actual activity instead of empty present time.
  function effectiveNow(): number {
    const session = state.selected;
    return session?.info.ended ? session.info.lastEventAt : Date.now();
  }

  const detachInteract = attachInteractions(canvas, {
    axis,
    renderer,
    now: effectiveNow,
    onHover: (hit: HitResult | null, clientX: number, clientY: number) => {
      if (!hit) {
        tooltip.hidden = true;
        return;
      }
      const ev = hit.event;
      const lines = [
        `<b class="k-${ev.kind}">${ev.kind === "other" ? ev.tool : ev.kind}</b>${ev.ok ? "" : ' <b class="k-fail">✗ failed</b>'}`,
        ev.path ? escapeHtml(ev.path) : "",
        ev.detail ? `<span class="dim">${escapeHtml(ev.detail)}</span>` : "",
        `<span class="dim">${fmtTime(ev.ts)}${ev.actor !== "main" ? " · " + escapeHtml(ev.actor) : ""}</span>`,
      ].filter(Boolean);
      tooltip.innerHTML = lines.join("<br>");
      tooltip.hidden = false;
      const bodyRect = wrap.querySelector(".lanes-body")!.getBoundingClientRect();
      const x = Math.min(clientX - bodyRect.left + 14, bodyRect.width - 320);
      tooltip.style.left = x + "px";
      tooltip.style.top = clientY - bodyRect.top + 14 + "px";
    },
  });

  const resizeObserver = new ResizeObserver(() => renderer.resize());
  resizeObserver.observe(canvas);
  renderer.resize();

  let raf = 0;
  function frame(): void {
    const session = state.selected;
    if (session) {
      if (model.sync(session)) labelsStale = true;
      syncGaps(session);
      if (labelsStale) {
        rebuildLabels();
        labelsStale = false;
      }
      renderer.clampScroll();
      renderer.draw(effectiveNow());
      labelsInner.style.transform = `translateY(${RULER_H - renderer.scrollY}px)`;
      followBtn.classList.toggle("active", axis.follow);
    }
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  return {
    render: () => {}, // rAF loop pulls from state directly
    destroy: () => {
      cancelAnimationFrame(raf);
      detachInteract();
      resizeObserver.disconnect();
      root.innerHTML = "";
    },
  };
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
