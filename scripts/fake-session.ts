// Replays a fixture of *raw hook payloads* (JSONL) against a running
// beholder server, exercising the full ingest path including normalization.
// Each line: { delayMs?: number, ...hookPayload }. delayMs is the pause
// before sending (divided by speed).

import fs from "node:fs";

const URL = "http://127.0.0.1:4517/api/hooks";

export async function replayFixture(file: string, speed = 1): Promise<void> {
  const lines = fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim().length > 0);

  console.log(`replaying ${lines.length} events from ${file} at ${speed}x`);
  let sent = 0;
  for (const line of lines) {
    const { delayMs = 300, ...payload } = JSON.parse(line) as { delayMs?: number } & Record<string, unknown>;
    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs / speed));
    const res = await fetch(URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) console.error(`event ${sent}: server said ${res.status}`);
    sent++;
    if (sent % 100 === 0) console.log(`  ${sent}/${lines.length}`);
  }
  console.log(`done: ${sent} events sent`);
}
