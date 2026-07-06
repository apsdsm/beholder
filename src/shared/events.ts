// The normalized event contract shared by server and client.
// Everything downstream of normalization (store, SSE, views, future
// transcript replay) speaks only this shape.

export type EventKind =
  | "read"
  | "edit"
  | "write"
  | "command"
  | "search"
  | "task"
  | "prompt"
  | "session-start"
  | "session-end"
  | "subagent-start"
  | "subagent-stop"
  | "other";

export interface BeholderEvent {
  /** Server-assigned monotonic id, doubles as the SSE `id:` field. */
  seq: number;
  /** ms epoch, assigned at server receive time (hook payloads carry no timestamp). */
  ts: number;
  sessionId: string;
  /** "main" or "subagent:<id>" when attributable. */
  actor: string;
  kind: EventKind;
  /** false when the source hook was PostToolUseFailure. */
  ok: boolean;
  /** Raw tool_name ("Read", "Bash", "mcp__server__tool", ...); empty for lifecycle events. */
  tool: string;
  /** cwd-relative posix path when the tool targeted one. Paths outside cwd keep "…/" prefix. */
  path?: string;
  /** Bash command / search pattern / prompt snippet, truncated. */
  detail?: string;
  cwd: string;
}

export interface SessionInfo {
  sessionId: string;
  cwd: string;
  startedAt: number;
  lastEventAt: number;
  eventCount: number;
  ended: boolean;
}

/** First message sent on an SSE connect: the session index. */
export interface SessionsSnapshot {
  sessions: SessionInfo[];
}
