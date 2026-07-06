import type { BeholderEvent } from "../../../shared/events.ts";
import type { SessionModel } from "../../state.ts";

export const ROW_HEIGHT = 18;

export interface LaneRow {
  id: string;
  label: string;
  type: "shell" | "group" | "file";
  /** Group key this row belongs to (group + file rows). */
  groupKey?: string;
  indent: number;
  /** Marks drawn on this row, in ts order. */
  events: BeholderEvent[];
  /** True when this is a collapsed group header showing descendants' marks. */
  aggregate: boolean;
}

const SHELL_ID = "$shell";
const ROOT = ".";
const OUTSIDE = "…";

/** Top-level directory of a cwd-relative path ("." for root files, "…" for outside-project). */
function topDir(path: string): string {
  if (path.startsWith("…/")) return OUTSIDE;
  const slash = path.indexOf("/");
  return slash === -1 ? ROOT : path.slice(0, slash);
}

function groupLabel(key: string): string {
  if (key === ROOT) return "(root)";
  if (key === OUTSIDE) return "outside project";
  return key + "/";
}

function groupOrder(a: string, b: string): number {
  // root first, outside-project last, rest alphabetical
  const rank = (k: string) => (k === ROOT ? 0 : k === OUTSIDE ? 2 : 1);
  return rank(a) - rank(b) || a.localeCompare(b);
}

/**
 * Lane layout for one session: a pinned shell lane, then per top-level
 * directory a group header row followed by file rows (unless collapsed,
 * in which case the header aggregates its descendants' marks).
 */
export class LaneModel {
  rows: LaneRow[] = [];
  /** Vertical hairline markers (user prompts). */
  prompts: BeholderEvent[] = [];
  collapsed = new Set<string>();

  private sessionId: string | null = null;
  private rowById = new Map<string, LaneRow>();
  private knownGroups = new Set<string>();
  private eventCount = 0;

  /** Bring the model up to date with the session; returns true if rows were added/removed. */
  sync(session: SessionModel): boolean {
    if (session.info.sessionId !== this.sessionId) {
      this.sessionId = session.info.sessionId;
      this.collapsed.clear();
      return this.rebuild(session);
    }
    let structureChanged = false;
    for (; this.eventCount < session.events.length; ) {
      const ev = session.events[this.eventCount]!;
      if (this.needsNewRow(ev)) {
        return this.rebuild(session); // rebuild consumes all pending events
      }
      this.place(ev);
      this.eventCount++;
    }
    return structureChanged;
  }

  toggle(groupKey: string, session: SessionModel): void {
    if (this.collapsed.has(groupKey)) this.collapsed.delete(groupKey);
    else this.collapsed.add(groupKey);
    this.rebuild(session);
  }

  setAllCollapsed(collapse: boolean, session: SessionModel): void {
    this.collapsed.clear();
    if (collapse) for (const g of this.knownGroups) this.collapsed.add(g);
    this.rebuild(session);
  }

  rowAt(y: number, scrollY: number): LaneRow | null {
    const idx = Math.floor((y + scrollY) / ROW_HEIGHT);
    return idx >= 0 && idx < this.rows.length ? (this.rows[idx] ?? null) : null;
  }

  totalHeight(): number {
    return this.rows.length * ROW_HEIGHT;
  }

  /** Which row a mark-worthy event lands on; null for hairline/lifecycle events. */
  private laneIdFor(ev: BeholderEvent): string | null {
    switch (ev.kind) {
      case "command":
      case "task":
        return SHELL_ID;
      case "search":
        return ev.path ? "g:" + topDir(ev.path) : SHELL_ID;
      case "read":
      case "edit":
      case "write":
      case "other": {
        if (!ev.path) return ev.kind === "other" ? SHELL_ID : null;
        const group = topDir(ev.path);
        return this.collapsed.has(group) ? "g:" + group : "f:" + ev.path;
      }
      default:
        return null; // prompt/session/subagent lifecycle → not lane marks
    }
  }

  private needsNewRow(ev: BeholderEvent): boolean {
    const laneId = this.laneIdFor(ev);
    return laneId !== null && !this.rowById.has(laneId);
  }

  private place(ev: BeholderEvent): void {
    if (ev.kind === "prompt") {
      this.prompts.push(ev);
      return;
    }
    const laneId = this.laneIdFor(ev);
    if (laneId) this.rowById.get(laneId)?.events.push(ev);
  }

  private rebuild(session: SessionModel): boolean {
    // Collect structure from all path-bearing events.
    const groups = new Map<string, Set<string>>(); // groupKey → file paths
    const ensureGroup = (key: string) => {
      let set = groups.get(key);
      if (!set) groups.set(key, (set = new Set()));
      return set;
    };
    for (const ev of session.events) {
      if (!ev.path) continue;
      if (ev.kind === "search") ensureGroup(topDir(ev.path));
      else ensureGroup(topDir(ev.path)).add(ev.path);
    }
    this.knownGroups = new Set(groups.keys());

    const rows: LaneRow[] = [
      { id: SHELL_ID, label: "$ shell", type: "shell", indent: 0, events: [], aggregate: false },
    ];
    for (const key of [...groups.keys()].sort(groupOrder)) {
      const isCollapsed = this.collapsed.has(key);
      rows.push({
        id: "g:" + key,
        label: groupLabel(key),
        type: "group",
        groupKey: key,
        indent: 0,
        events: [],
        aggregate: isCollapsed,
      });
      if (!isCollapsed) {
        const stripPrefix = key === ROOT ? 0 : key.length + 1;
        for (const path of [...groups.get(key)!].sort()) {
          rows.push({
            id: "f:" + path,
            label: key === OUTSIDE ? path.slice(2) : path.slice(stripPrefix),
            type: "file",
            groupKey: key,
            indent: 1,
            events: [],
            aggregate: false,
          });
        }
      }
    }

    this.rows = rows;
    this.rowById = new Map(rows.map((r) => [r.id, r]));
    this.prompts = [];
    for (const ev of session.events) this.place(ev);
    this.eventCount = session.events.length;
    return true;
  }
}
