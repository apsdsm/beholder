// Generates fixtures/session-large.jsonl: ~2000 raw hook payloads across
// 200 files in 15 directories. Seeded PRNG so the fixture is reproducible.

import fs from "node:fs";
import path from "node:path";

let seed = 0xbe401de5 ^ 42;
function rand(): number {
  // xorshift32
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return (seed >>> 0) / 0xffffffff;
}
function pick<T>(arr: T[]): T {
  return arr[Math.floor(rand() * arr.length)]!;
}

const CWD = "/Users/nick/Code/bigproject";
const DIRS = [
  "src/api", "src/api/middleware", "src/api/routes", "src/core", "src/core/models",
  "src/ui/components", "src/ui/hooks", "src/ui/pages", "src/utils", "src/workers",
  "test/unit", "test/integration", "scripts", "config", "docs",
];
const FILES: string[] = [];
for (let i = 0; i < 200; i++) {
  const dir = DIRS[i % DIRS.length]!;
  const ext = dir.startsWith("docs") ? "md" : dir.startsWith("config") ? "json" : "ts";
  FILES.push(`${dir}/file${String(i).padStart(3, "0")}.${ext}`);
}

const SESSION = "fix-large-001";
const lines: string[] = [];
function emit(payload: Record<string, unknown>, delayMs: number): void {
  lines.push(JSON.stringify({ delayMs, session_id: SESSION, cwd: CWD, ...payload }));
}

emit({ hook_event_name: "SessionStart" }, 0);

let emitted = 1;
const TARGET = 2000;
// Work in "bursts": a prompt, then a cluster of reads/edits around a few dirs.
while (emitted < TARGET - 1) {
  emit({ hook_event_name: "UserPromptSubmit", prompt: `task burst ${emitted}` }, 400);
  emitted++;
  const focusDirs = [pick(DIRS), pick(DIRS), pick(DIRS)];
  const burstLen = 20 + Math.floor(rand() * 60);
  for (let i = 0; i < burstLen && emitted < TARGET - 1; i++, emitted++) {
    const dir = pick(focusDirs);
    const candidates = FILES.filter((f) => f.startsWith(dir + "/"));
    const file = path.posix.join(CWD, pick(candidates.length ? candidates : FILES));
    const r = rand();
    if (r < 0.45) {
      emit({ hook_event_name: "PostToolUse", tool_name: "Read", tool_input: { file_path: file } }, 100 + rand() * 400);
    } else if (r < 0.75) {
      emit(
        { hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: file, old_string: "a", new_string: "b" } },
        200 + rand() * 600,
      );
    } else if (r < 0.85) {
      emit({ hook_event_name: "PostToolUse", tool_name: "Grep", tool_input: { pattern: "TODO", path: path.posix.join(CWD, dir) } }, 100 + rand() * 200);
    } else if (r < 0.95) {
      emit({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: `npm test -- ${dir}` } }, 300 + rand() * 900);
    } else {
      emit({ hook_event_name: "PostToolUseFailure", tool_name: "Bash", tool_input: { command: `npm test -- ${dir}` } }, 300 + rand() * 900);
    }
  }
}
emit({ hook_event_name: "SessionEnd" }, 300);

const out = path.join(import.meta.dirname, "..", "fixtures", "session-large.jsonl");
fs.writeFileSync(out, lines.join("\n") + "\n");
console.log(`wrote ${lines.length} events to ${out}`);
