import { test } from "node:test";
import assert from "node:assert/strict";
import { normalize, relativize } from "../src/server/normalize.ts";

const CWD = "/Users/nick/Code/demo";

test("PostToolUse Read maps to read with relativized path", () => {
  const ev = normalize({
    session_id: "s1",
    hook_event_name: "PostToolUse",
    tool_name: "Read",
    tool_input: { file_path: `${CWD}/src/api/router.ts` },
    cwd: CWD,
  });
  assert.ok(ev);
  assert.equal(ev.kind, "read");
  assert.equal(ev.ok, true);
  assert.equal(ev.path, "src/api/router.ts");
  assert.equal(ev.actor, "main");
});

test("Edit and Write map to edit/write", () => {
  const edit = normalize({
    session_id: "s1",
    hook_event_name: "PostToolUse",
    tool_name: "Edit",
    tool_input: { file_path: `${CWD}/a.ts`, old_string: "x", new_string: "y" },
    cwd: CWD,
  });
  assert.equal(edit?.kind, "edit");
  const write = normalize({
    session_id: "s1",
    hook_event_name: "PostToolUse",
    tool_name: "Write",
    tool_input: { file_path: `${CWD}/b.ts`, content: "z" },
    cwd: CWD,
  });
  assert.equal(write?.kind, "write");
});

test("PostToolUseFailure sets ok=false", () => {
  const ev = normalize({
    session_id: "s1",
    hook_event_name: "PostToolUseFailure",
    tool_name: "Bash",
    tool_input: { command: "npm test" },
    cwd: CWD,
  });
  assert.equal(ev?.ok, false);
  assert.equal(ev?.kind, "command");
  assert.equal(ev?.detail, "npm test");
});

test("Bash command lands in detail, no path", () => {
  const ev = normalize({
    session_id: "s1",
    hook_event_name: "PostToolUse",
    tool_name: "Bash",
    tool_input: { command: "ls -la" },
    cwd: CWD,
  });
  assert.equal(ev?.kind, "command");
  assert.equal(ev?.path, undefined);
  assert.equal(ev?.detail, "ls -la");
});

test("Grep with path relativizes and keeps pattern as detail", () => {
  const ev = normalize({
    session_id: "s1",
    hook_event_name: "PostToolUse",
    tool_name: "Grep",
    tool_input: { pattern: "rateLimit", path: `${CWD}/src` },
    cwd: CWD,
  });
  assert.equal(ev?.kind, "search");
  assert.equal(ev?.path, "src");
  assert.equal(ev?.detail, "rateLimit");
});

test("paths outside cwd are marked with …/ prefix", () => {
  const ev = normalize({
    session_id: "s1",
    hook_event_name: "PostToolUse",
    tool_name: "Read",
    tool_input: { file_path: "/Users/nick/.claude/CLAUDE.md" },
    cwd: CWD,
  });
  assert.equal(ev?.path, "…/CLAUDE.md");
});

test("mcp tools map to other and preserve tool name", () => {
  const ev = normalize({
    session_id: "s1",
    hook_event_name: "PostToolUse",
    tool_name: "mcp__github__create_issue",
    tool_input: { title: "bug" },
    cwd: CWD,
  });
  assert.equal(ev?.kind, "other");
  assert.equal(ev?.tool, "mcp__github__create_issue");
});

test("UserPromptSubmit becomes prompt with truncated detail", () => {
  const ev = normalize({
    session_id: "s1",
    hook_event_name: "UserPromptSubmit",
    prompt: "x".repeat(500),
    cwd: CWD,
  });
  assert.equal(ev?.kind, "prompt");
  assert.ok(ev?.detail && ev.detail.length <= 200);
});

test("lifecycle events map to their kinds", () => {
  assert.equal(normalize({ session_id: "s1", hook_event_name: "SessionStart", cwd: CWD })?.kind, "session-start");
  assert.equal(normalize({ session_id: "s1", hook_event_name: "SessionEnd", cwd: CWD })?.kind, "session-end");
  assert.equal(normalize({ session_id: "s1", hook_event_name: "SubagentStart", cwd: CWD })?.kind, "subagent-start");
  assert.equal(normalize({ session_id: "s1", hook_event_name: "SubagentStop", cwd: CWD })?.kind, "subagent-stop");
});

test("agent_id attributes actor to subagent", () => {
  const ev = normalize({
    session_id: "s1",
    hook_event_name: "PostToolUse",
    tool_name: "Read",
    tool_input: { file_path: `${CWD}/a.ts` },
    agent_id: "ag-42",
    cwd: CWD,
  });
  assert.equal(ev?.actor, "subagent:ag-42");
});

test("unknown hook events and missing session_id return null", () => {
  assert.equal(normalize({ session_id: "s1", hook_event_name: "Stop", cwd: CWD }), null);
  assert.equal(normalize({ hook_event_name: "PostToolUse", tool_name: "Read" }), null);
});

test("relativize handles edge cases", () => {
  assert.equal(relativize(CWD, CWD), ".");
  assert.equal(relativize("relative/already.ts", CWD), "relative/already.ts");
  assert.equal(relativize(`${CWD}/deep/a/b/c.ts`, CWD), "deep/a/b/c.ts");
});
