// `beholder init` — install the HTTP hook config into Claude Code settings.
// Global (~/.claude/settings.json) by default; --project targets
// <cwd>/.claude/settings.json instead. Existing settings are deep-merged,
// never clobbered; a .bak copy is written first.

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { PORT } from "./main.ts";

const HOOK_URL = `http://127.0.0.1:${PORT}/api/hooks`;
const TOOL_EVENTS = ["PostToolUse", "PostToolUseFailure"];
const LIFECYCLE_EVENTS = ["SessionStart", "SessionEnd", "UserPromptSubmit", "SubagentStart", "SubagentStop"];

interface HookCommand {
  type: string;
  url?: string;
  async?: boolean;
  [key: string]: unknown;
}
interface HookMatcher {
  matcher?: string;
  hooks: HookCommand[];
}

function beholderHook(): HookCommand {
  return { type: "http", url: HOOK_URL, async: true };
}

function hasBeholderHook(matchers: HookMatcher[]): boolean {
  return matchers.some((m) => m.hooks?.some((h) => h.type === "http" && h.url === HOOK_URL));
}

export function initSettings(project: boolean): void {
  const dir = project ? path.join(process.cwd(), ".claude") : path.join(os.homedir(), ".claude");
  const file = path.join(dir, "settings.json");
  fs.mkdirSync(dir, { recursive: true });

  let settings: Record<string, unknown> = {};
  if (fs.existsSync(file)) {
    const raw = fs.readFileSync(file, "utf8");
    try {
      settings = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      console.error(`refusing to touch ${file}: not valid JSON`);
      process.exit(1);
    }
    fs.writeFileSync(file + ".bak", raw);
    console.log(`backup written to ${file}.bak`);
  }

  const hooks = (settings.hooks ?? {}) as Record<string, HookMatcher[]>;
  settings.hooks = hooks;

  let added = 0;
  for (const event of TOOL_EVENTS) {
    const matchers = (hooks[event] ??= []);
    if (!hasBeholderHook(matchers)) {
      matchers.push({ matcher: "*", hooks: [beholderHook()] });
      added++;
    }
  }
  for (const event of LIFECYCLE_EVENTS) {
    const matchers = (hooks[event] ??= []);
    if (!hasBeholderHook(matchers)) {
      matchers.push({ hooks: [beholderHook()] });
      added++;
    }
  }

  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + "\n");
  console.log(
    added > 0
      ? `installed beholder hooks (${added} events) in ${file}`
      : `beholder hooks already present in ${file} — nothing to do`,
  );
  console.log("new Claude Code sessions will now report to beholder when it is running");
}
