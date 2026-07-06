# ◉ beholder

A live visual map of what Claude Code is doing in your codebase. Keep it on a
second monitor: every file Claude reads, edits, or writes appears in real time,
so you never lose track of *where* work is happening and how it jumped there.

Zero runtime dependencies. One small Node server + a canvas/SVG frontend.

## Views

- **lanes** — timeline swimlanes: one lane per file, grouped by directory
  (collapsible), reads as cool ticks, edits as warm blocks, shell commands in a
  pinned `$ shell` lane, user prompts as green hairlines, failures outlined red.
  Follow mode keeps the right edge pinned to now; idle gaps > 30s are compressed
  to a labeled `≈` band (toggleable).
- **trail** — the jump graph: files as nodes clustered by directory, with a
  numbered, recency-faded breadcrumb of Claude's last 40 hops. Edited files are
  filled warm; the current file pulses.
- **events** — the raw normalized event table.

## Quick start

```sh
npm install        # dev deps only (typescript, esbuild)
npm run build      # bundle the client
npm run serve      # http://127.0.0.1:4517
```

Then install the hook so Claude Code reports to beholder:

```sh
node bin/beholder.ts init            # global (~/.claude/settings.json)
node bin/beholder.ts init --project  # just this project (.claude/settings.json)
```

`init` deep-merges and writes a `.bak` first. Equivalent manual snippet:

```json
{
  "hooks": {
    "PostToolUse": [
      { "matcher": "*", "hooks": [{ "type": "http", "url": "http://127.0.0.1:4517/api/hooks", "async": true }] }
    ],
    "PostToolUseFailure": [
      { "matcher": "*", "hooks": [{ "type": "http", "url": "http://127.0.0.1:4517/api/hooks", "async": true }] }
    ],
    "SessionStart": [{ "hooks": [{ "type": "http", "url": "http://127.0.0.1:4517/api/hooks", "async": true }] }],
    "SessionEnd": [{ "hooks": [{ "type": "http", "url": "http://127.0.0.1:4517/api/hooks", "async": true }] }],
    "UserPromptSubmit": [{ "hooks": [{ "type": "http", "url": "http://127.0.0.1:4517/api/hooks", "async": true }] }],
    "SubagentStart": [{ "hooks": [{ "type": "http", "url": "http://127.0.0.1:4517/api/hooks", "async": true }] }],
    "SubagentStop": [{ "hooks": [{ "type": "http", "url": "http://127.0.0.1:4517/api/hooks", "async": true }] }]
  }
}
```

The hook is `async` and points at localhost, so it adds no latency to Claude
sessions and fails instantly (and harmlessly) when beholder isn't running.

## CLI

```sh
node bin/beholder.ts serve [--resume] [--dump-raw]
node bin/beholder.ts init  [--project]
node bin/beholder.ts fake  <fixture.jsonl> [--speed N]
```

- `--resume` reloads today's persisted sessions from `~/.beholder/sessions/`
  after a server restart.
- `--dump-raw` logs every raw hook payload (useful for capturing new fixtures).
- `fake` replays a JSONL fixture of **raw hook payloads** against the running
  server — the full ingest path without a live Claude session. Try:
  `node bin/beholder.ts fake fixtures/session-large.jsonl --speed 20`

## Development

```sh
npm run dev        # server + esbuild watch
npm test           # normalize + axis unit tests
npm run typecheck
```

Architecture (see `src/shared/events.ts` for the event contract):

```
Claude Code hooks ──HTTP POST──▶ /api/hooks ──normalize()──▶ Store ──SSE──▶ views
                                                │
                                                └─▶ ~/.beholder/sessions/*.jsonl
```

Everything downstream of `normalize()` speaks `BeholderEvent`, so a future
transcript-replay mode (parsing `~/.claude/projects/**/*.jsonl`) only needs a
new emitter, not new views.

## Roadmap

- v2: dependency/import edges in the trail view ("what depends on the file
  Claude just edited"), transcript replay of past sessions, per-subagent actor
  styling.
