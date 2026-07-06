import type { BeholderEvent } from "../../../shared/events.ts";
import type { AppState, SessionModel } from "../../state.ts";

// Layout constants (SVG user units)
const CELL = 30;
const CLUSTER_PAD = 14;
const CLUSTER_HEADER = 18;
const CLUSTER_GAP = 18;
const TARGET_WIDTH = 1200;
const NODE_R = 6;
const MAX_HOPS = 40; // breadcrumb tail length
const NUMBERED_HOPS = 12; // most recent hops get sequence labels

interface Node {
  path: string;
  x: number;
  y: number;
  reads: number;
  edits: number;
}

function topDir(path: string): string {
  if (path.startsWith("…/")) return "…";
  const slash = path.indexOf("/");
  return slash === -1 ? "." : path.slice(0, slash);
}

function groupLabel(key: string): string {
  return key === "." ? "(root)" : key === "…" ? "outside project" : key + "/";
}

function groupOrder(a: string, b: string): number {
  const rank = (k: string) => (k === "." ? 0 : k === "…" ? 2 : 1);
  return rank(a) - rank(b) || a.localeCompare(b);
}

/** Is this event a file "visit" that belongs on the trail? */
function isVisit(ev: BeholderEvent): boolean {
  return ev.path !== undefined && (ev.kind === "read" || ev.kind === "edit" || ev.kind === "write");
}

export function createTrailGraph(root: HTMLElement, state: AppState): { render: () => void; destroy: () => void } {
  root.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "view trail-view";
  wrap.innerHTML = `
    <svg class="trail-svg" width="100%" height="100%" preserveAspectRatio="xMidYMid meet">
      <g class="clusters"></g>
      <g class="edges"></g>
      <g class="hop-labels"></g>
      <g class="nodes"></g>
      <!-- v2: dependency edges slot in as another <g> here -->
    </svg>
    <div class="lane-tooltip" hidden></div>`;
  root.appendChild(wrap);

  const svg = wrap.querySelector<SVGSVGElement>(".trail-svg")!;
  const clustersG = svg.querySelector<SVGGElement>(".clusters")!;
  const edgesG = svg.querySelector<SVGGElement>(".edges")!;
  const hopLabelsG = svg.querySelector<SVGGElement>(".hop-labels")!;
  const nodesG = svg.querySelector<SVGGElement>(".nodes")!;
  const tooltip = wrap.querySelector<HTMLElement>(".lane-tooltip")!;

  let renderedSession: string | null = null;
  let renderedEvents = 0;
  let renderedFiles = 0;

  function layout(session: SessionModel): Map<string, Node> {
    // group files by top-level dir, stable-sorted
    const groups = new Map<string, string[]>();
    for (const path of session.files) {
      const key = topDir(path);
      let arr = groups.get(key);
      if (!arr) groups.set(key, (arr = []));
      arr.push(path);
    }
    const nodes = new Map<string, Node>();
    clustersG.innerHTML = "";

    let cursorX = 0;
    let cursorY = 0;
    let rowMaxH = 0;
    for (const key of [...groups.keys()].sort(groupOrder)) {
      const files = groups.get(key)!.sort();
      const cols = Math.max(1, Math.ceil(Math.sqrt(files.length * 1.6)));
      const rows = Math.ceil(files.length / cols);
      const w = cols * CELL + CLUSTER_PAD * 2;
      const h = rows * CELL + CLUSTER_PAD * 2 + CLUSTER_HEADER;

      if (cursorX + w > TARGET_WIDTH && cursorX > 0) {
        cursorX = 0;
        cursorY += rowMaxH + CLUSTER_GAP;
        rowMaxH = 0;
      }

      const boxX = cursorX;
      const boxY = cursorY;
      clustersG.insertAdjacentHTML(
        "beforeend",
        `<rect x="${boxX}" y="${boxY}" width="${w}" height="${h}" rx="8" class="cluster-box"/>
         <text x="${boxX + CLUSTER_PAD}" y="${boxY + CLUSTER_HEADER - 3}" class="cluster-label">${escapeXml(groupLabel(key))}</text>`,
      );
      files.forEach((path, i) => {
        nodes.set(path, {
          path,
          x: boxX + CLUSTER_PAD + (i % cols) * CELL + CELL / 2,
          y: boxY + CLUSTER_HEADER + CLUSTER_PAD + Math.floor(i / cols) * CELL + CELL / 2,
          reads: 0,
          edits: 0,
        });
      });

      cursorX += w + CLUSTER_GAP;
      rowMaxH = Math.max(rowMaxH, h);
    }

    const totalH = cursorY + rowMaxH;
    svg.setAttribute("viewBox", `-10 -10 ${TARGET_WIDTH + 20} ${totalH + 20}`);
    return nodes;
  }

  function render(): void {
    const session = state.selected;
    if (!session) {
      renderedSession = null;
      return;
    }
    const structureChanged =
      session.info.sessionId !== renderedSession || session.files.length !== renderedFiles;
    if (!structureChanged && session.events.length === renderedEvents) return;

    renderedSession = session.info.sessionId;
    renderedEvents = session.events.length;
    renderedFiles = session.files.length;

    const nodes = layout(session);

    // walk events → per-node counts + trail of distinct consecutive visits
    const trail: string[] = [];
    for (const ev of session.events) {
      if (!isVisit(ev)) continue;
      const node = nodes.get(ev.path!);
      if (!node) continue;
      if (ev.kind === "read") node.reads++;
      else node.edits++;
      if (trail[trail.length - 1] !== ev.path) trail.push(ev.path!);
    }

    // breadcrumb: last MAX_HOPS hops, fading with age
    const hops = Math.min(MAX_HOPS, trail.length - 1);
    const firstHop = trail.length - 1 - hops;
    let edges = "";
    let hopLabels = "";
    for (let i = firstHop; i < trail.length - 1; i++) {
      const a = nodes.get(trail[i]!)!;
      const b = nodes.get(trail[i + 1]!)!;
      const age = trail.length - 1 - (i + 1); // 0 = most recent hop
      const opacity = Math.max(0.07, 0.9 - (age / Math.max(1, hops)) * 0.85);
      // slight perpendicular bow so repeat traversals don't perfectly overlap
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const bow = Math.min(22, len * 0.12) * (i % 2 === 0 ? 1 : -1);
      const cx = mx - (dy / len) * bow;
      const cy = my + (dx / len) * bow;
      edges += `<path d="M ${a.x} ${a.y} Q ${cx} ${cy} ${b.x} ${b.y}" opacity="${opacity.toFixed(2)}"/>`;
      if (age < NUMBERED_HOPS) {
        hopLabels += `<circle cx="${cx}" cy="${cy}" r="7" opacity="${opacity.toFixed(2)}"/>
          <text x="${cx}" y="${cy + 3}" opacity="${Math.min(1, opacity + 0.2).toFixed(2)}">${i + 1}</text>`;
      }
    }
    edgesG.innerHTML = edges;
    hopLabelsG.innerHTML = hopLabels;

    // nodes: fill by edited/read, ring on the current file
    const current = trail[trail.length - 1];
    let nodesHtml = "";
    for (const node of nodes.values()) {
      const touched = node.reads + node.edits > 0;
      const cls = node.edits > 0 ? "n-edit" : touched ? "n-read" : "n-cold";
      const r = NODE_R + Math.min(4, Math.log2(1 + node.reads + node.edits));
      nodesHtml += `<circle cx="${node.x}" cy="${node.y}" r="${r}" class="${cls}${node.path === current ? " n-current" : ""}" data-path="${escapeXml(node.path)}" data-reads="${node.reads}" data-edits="${node.edits}"/>`;
      if (node.path === current) {
        nodesHtml += `<text x="${node.x}" y="${node.y - r - 6}" class="current-label">${escapeXml(basename(node.path))}</text>`;
      }
    }
    nodesG.innerHTML = nodesHtml;
  }

  function onMove(e: MouseEvent): void {
    const target = e.target as Element;
    if (target.tagName === "circle" && target.hasAttribute("data-path")) {
      const reads = target.getAttribute("data-reads");
      const edits = target.getAttribute("data-edits");
      tooltip.innerHTML = `${escapeHtml(target.getAttribute("data-path")!)}<br><span class="dim">${reads} reads · ${edits} edits</span>`;
      tooltip.hidden = false;
      const rect = wrap.getBoundingClientRect();
      tooltip.style.left = Math.min(e.clientX - rect.left + 14, rect.width - 320) + "px";
      tooltip.style.top = e.clientY - rect.top + 14 + "px";
    } else {
      tooltip.hidden = true;
    }
  }
  svg.addEventListener("mousemove", onMove);
  svg.addEventListener("mouseleave", () => (tooltip.hidden = true));

  render();
  return {
    render,
    destroy: () => {
      svg.removeEventListener("mousemove", onMove);
      root.innerHTML = "";
    },
  };
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

function escapeXml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
