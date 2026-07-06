import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import type { BeholderEvent, SessionInfo } from "../shared/events.ts";

export interface Session {
  sessionId: string;
  cwd: string;
  startedAt: number;
  lastEventAt: number;
  ended: boolean;
  events: BeholderEvent[];
}

export type StoreListener = (event: BeholderEvent) => void;

const PERSIST_DIR = path.join(os.homedir(), ".beholder", "sessions");

export class Store {
  private sessions = new Map<string, Session>();
  private listeners = new Set<StoreListener>();
  private seq = 0;
  private persist: boolean;

  constructor(opts: { persist?: boolean } = {}) {
    this.persist = opts.persist ?? true;
    if (this.persist) fs.mkdirSync(PERSIST_DIR, { recursive: true });
  }

  /** Reload today's persisted sessions (server restart recovery). Call before serving. */
  loadFromDisk(): number {
    if (!fs.existsSync(PERSIST_DIR)) return 0;
    const today = new Date().toISOString().slice(0, 10);
    const persistWas = this.persist;
    this.persist = false; // don't re-append what we're reading back
    let loaded = 0;
    for (const name of fs.readdirSync(PERSIST_DIR).sort()) {
      if (!name.startsWith(today) || !name.endsWith(".jsonl")) continue;
      const lines = fs.readFileSync(path.join(PERSIST_DIR, name), "utf8").split("\n");
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const { seq: _seq, ts, ...partial } = JSON.parse(line) as BeholderEvent;
          this.add(partial, ts);
          loaded++;
        } catch {
          // tolerate torn writes from a crashed server
        }
      }
    }
    this.persist = persistWas;
    return loaded;
  }

  /** Ingest a normalized (seq/ts-less) event: stamp, index, persist, broadcast. */
  add(partial: Omit<BeholderEvent, "seq" | "ts">, ts = Date.now()): BeholderEvent {
    const event: BeholderEvent = { ...partial, seq: ++this.seq, ts };

    let session = this.sessions.get(event.sessionId);
    if (!session) {
      session = {
        sessionId: event.sessionId,
        cwd: event.cwd,
        startedAt: event.ts,
        lastEventAt: event.ts,
        ended: false,
        events: [],
      };
      this.sessions.set(event.sessionId, session);
    }
    if (event.cwd && !session.cwd) session.cwd = event.cwd;
    session.lastEventAt = event.ts;
    if (event.kind === "session-end") session.ended = true;
    session.events.push(event);

    if (this.persist) this.appendToDisk(event);
    for (const listener of this.listeners) listener(event);
    return event;
  }

  onEvent(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** All events with seq greater than afterSeq, across sessions, in order. */
  eventsSince(afterSeq: number): BeholderEvent[] {
    const out: BeholderEvent[] = [];
    for (const session of this.sessions.values()) {
      for (const ev of session.events) if (ev.seq > afterSeq) out.push(ev);
    }
    return out.sort((a, b) => a.seq - b.seq);
  }

  sessionIndex(): SessionInfo[] {
    return [...this.sessions.values()].map((s) => ({
      sessionId: s.sessionId,
      cwd: s.cwd,
      startedAt: s.startedAt,
      lastEventAt: s.lastEventAt,
      eventCount: s.events.length,
      ended: s.ended,
    }));
  }

  private appendToDisk(event: BeholderEvent): void {
    const day = new Date(event.ts).toISOString().slice(0, 10);
    const file = path.join(PERSIST_DIR, `${day}-${event.sessionId}.jsonl`);
    fs.appendFile(file, JSON.stringify(event) + "\n", () => {});
  }
}
