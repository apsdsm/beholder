import type { BeholderEvent, SessionInfo } from "../shared/events.ts";

export interface SessionModel {
  info: SessionInfo;
  events: BeholderEvent[];
  /** Ordered list of distinct file paths in first-touch order. */
  files: string[];
  fileSet: Set<string>;
}

export type StateListener = () => void;

/**
 * Client-side model: all sessions, events grouped per session, plus which
 * session the user is looking at. Views subscribe and re-render on change.
 */
export class AppState {
  sessions = new Map<string, SessionModel>();
  /** sessionId the UI displays; auto-follows most recent unless pinned. */
  selectedId: string | null = null;
  /** true once the user manually picked a session. */
  pinned = false;
  connected = false;

  private listeners = new Set<StateListener>();

  subscribe(fn: StateListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    for (const fn of this.listeners) fn();
  }

  setConnected(connected: boolean): void {
    this.connected = connected;
    this.notify();
  }

  applySnapshot(sessions: SessionInfo[]): void {
    for (const info of sessions) {
      const existing = this.sessions.get(info.sessionId);
      if (existing) existing.info = info;
      else this.sessions.set(info.sessionId, { info, events: [], files: [], fileSet: new Set() });
    }
    this.autoSelect();
    this.notify();
  }

  addEvent(ev: BeholderEvent): void {
    let session = this.sessions.get(ev.sessionId);
    if (!session) {
      session = {
        info: {
          sessionId: ev.sessionId,
          cwd: ev.cwd,
          startedAt: ev.ts,
          lastEventAt: ev.ts,
          eventCount: 0,
          ended: false,
        },
        events: [],
        files: [],
        fileSet: new Set(),
      };
      this.sessions.set(ev.sessionId, session);
    }
    session.events.push(ev);
    session.info.eventCount = session.events.length;
    session.info.lastEventAt = ev.ts;
    if (ev.cwd && !session.info.cwd) session.info.cwd = ev.cwd;
    if (ev.kind === "session-end") session.info.ended = true;
    const isFileTouch = ev.kind === "read" || ev.kind === "edit" || ev.kind === "write";
    if (ev.path && isFileTouch && !session.fileSet.has(ev.path)) {
      session.fileSet.add(ev.path);
      session.files.push(ev.path);
    }
    this.autoSelect();
    this.notify();
  }

  select(sessionId: string): void {
    this.selectedId = sessionId;
    this.pinned = true;
    this.notify();
  }

  get selected(): SessionModel | null {
    return this.selectedId ? (this.sessions.get(this.selectedId) ?? null) : null;
  }

  private autoSelect(): void {
    if (this.pinned && this.selectedId && this.sessions.has(this.selectedId)) return;
    let latest: SessionModel | null = null;
    for (const s of this.sessions.values()) {
      if (!latest || s.info.lastEventAt > latest.info.lastEventAt) latest = s;
    }
    this.selectedId = latest?.info.sessionId ?? null;
  }
}
