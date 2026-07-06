import type { ServerResponse, IncomingMessage } from "node:http";
import type { Store } from "./store.ts";

const HEARTBEAT_MS = 15_000;

function send(res: ServerResponse, event: string, data: unknown, id?: number): void {
  let msg = "";
  if (id !== undefined) msg += `id: ${id}\n`;
  msg += `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  res.write(msg);
}

/**
 * GET /api/stream — one stream carries all sessions.
 * On connect: session index snapshot, then backlog (from Last-Event-ID if
 * reconnecting), then live events. Heartbeat comments keep the socket honest.
 */
export function handleStream(req: IncomingMessage, res: ServerResponse, store: Store): void {
  res.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
    "access-control-allow-origin": "*",
  });

  const lastId = Number(req.headers["last-event-id"] ?? 0) || 0;

  send(res, "sessions", { sessions: store.sessionIndex() });
  for (const ev of store.eventsSince(lastId)) send(res, "ev", ev, ev.seq);

  const unsubscribe = store.onEvent((ev) => send(res, "ev", ev, ev.seq));
  const heartbeat = setInterval(() => res.write(": hb\n\n"), HEARTBEAT_MS);

  req.on("close", () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
}
