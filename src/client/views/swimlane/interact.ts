import type { TimeAxis } from "./axis.ts";
import type { LaneRenderer, HitResult } from "./renderer.ts";

export interface InteractOpts {
  axis: TimeAxis;
  renderer: LaneRenderer;
  now: () => number;
  onHover: (hit: HitResult | null, clientX: number, clientY: number) => void;
}

/** Wire pan (drag / wheel), zoom (ctrl+wheel / pinch) and hover onto the canvas. */
export function attachInteractions(canvas: HTMLCanvasElement, opts: InteractOpts): () => void {
  const { axis, renderer } = opts;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) {
      axis.zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - rect.left, opts.now());
    } else {
      if (e.deltaX !== 0) axis.panBy(-e.deltaX, opts.now());
      if (e.deltaY !== 0) {
        renderer.scrollY += e.deltaY;
        renderer.clampScroll();
      }
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = "grabbing";
  };

  const onPointerMove = (e: PointerEvent) => {
    if (dragging) {
      axis.panBy(e.clientX - lastX, opts.now());
      renderer.scrollY -= e.clientY - lastY;
      renderer.clampScroll();
      lastX = e.clientX;
      lastY = e.clientY;
      opts.onHover(null, 0, 0);
    } else {
      const rect = canvas.getBoundingClientRect();
      const hit = renderer.hitTest(e.clientX - rect.left, e.clientY - rect.top, opts.now());
      opts.onHover(hit, e.clientX, e.clientY);
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    dragging = false;
    canvas.releasePointerCapture(e.pointerId);
    canvas.style.cursor = "default";
  };

  const onLeave = () => opts.onHover(null, 0, 0);

  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointerleave", onLeave);

  return () => {
    canvas.removeEventListener("wheel", onWheel);
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointerleave", onLeave);
  };
}
