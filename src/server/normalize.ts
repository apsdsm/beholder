import path from "node:path";
import type { BeholderEvent, EventKind } from "../shared/events.ts";

// Raw hook payload as delivered by Claude Code's HTTP hooks. Only the
// fields we consume are declared; everything else is passed through untyped.
export interface HookPayload {
  session_id?: string;
  hook_event_name?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  tool_response?: unknown;
  cwd?: string;
  prompt?: string;
  agent_id?: string;
  agent_type?: string;
  [key: string]: unknown;
}

const DETAIL_MAX = 200;

const TOOL_KIND: Record<string, EventKind> = {
  Read: "read",
  Edit: "edit",
  MultiEdit: "edit",
  NotebookEdit: "edit",
  Write: "write",
  Bash: "command",
  Glob: "search",
  Grep: "search",
  WebSearch: "search",
  Task: "task",
  Agent: "task",
};

function truncate(s: string): string {
  return s.length > DETAIL_MAX ? s.slice(0, DETAIL_MAX - 1) + "…" : s;
}

function asString(v: unknown): string | undefined {
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

/** Extract the file/dir path a tool targeted, if any. */
function extractPath(input: Record<string, unknown> | undefined): string | undefined {
  if (!input) return undefined;
  return (
    asString(input.file_path) ??
    asString(input.notebook_path) ??
    asString(input.path)
  );
}

/** Extract a human-scannable detail string for the tooltip/list view. */
function extractDetail(tool: string, input: Record<string, unknown> | undefined): string | undefined {
  if (!input) return undefined;
  const raw =
    tool === "Bash"
      ? asString(input.command)
      : asString(input.pattern) ??
        asString(input.query) ??
        asString(input.description) ??
        asString(input.prompt);
  return raw ? truncate(raw) : undefined;
}

/** Relativize an absolute path against cwd; mark out-of-project paths with "…/". */
export function relativize(p: string, cwd: string): string {
  if (!cwd || !path.isAbsolute(p)) return p;
  const rel = path.relative(cwd, p);
  if (rel === "") return ".";
  if (rel.startsWith("..")) return "…/" + path.basename(p);
  return rel.split(path.sep).join("/");
}

/**
 * Normalize one raw hook payload into a BeholderEvent, or null if the
 * payload is not something we track. `seq` and `ts` are assigned by the
 * caller (store) — this function is pure for testability.
 */
export function normalize(
  payload: HookPayload,
): Omit<BeholderEvent, "seq" | "ts"> | null {
  const sessionId = payload.session_id;
  const hookEvent = payload.hook_event_name;
  if (!sessionId || !hookEvent) return null;

  const cwd = payload.cwd ?? "";
  const actor = payload.agent_id ? `subagent:${payload.agent_id}` : "main";

  const base = { sessionId, actor, ok: true, tool: "", cwd };

  switch (hookEvent) {
    case "PostToolUse":
    case "PostToolUseFailure": {
      const tool = payload.tool_name ?? "unknown";
      const kind: EventKind = TOOL_KIND[tool] ?? "other";
      const rawPath = extractPath(payload.tool_input);
      return {
        ...base,
        kind,
        ok: hookEvent === "PostToolUse",
        tool,
        path: rawPath ? relativize(rawPath, cwd) : undefined,
        detail: extractDetail(tool, payload.tool_input),
      };
    }
    case "UserPromptSubmit":
      return {
        ...base,
        kind: "prompt",
        detail: payload.prompt ? truncate(payload.prompt) : undefined,
      };
    case "SessionStart":
      return { ...base, kind: "session-start" };
    case "SessionEnd":
      return { ...base, kind: "session-end" };
    case "SubagentStart":
      return {
        ...base,
        kind: "subagent-start",
        detail: asString(payload.agent_type),
      };
    case "SubagentStop":
      return { ...base, kind: "subagent-stop" };
    default:
      return null;
  }
}
