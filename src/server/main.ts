import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Store } from "./store.ts";
import { normalize, type HookPayload } from "./normalize.ts";
import { handleStream } from "./sse.ts";

export const PORT = 4517;

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
};

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

function serveStatic(res: http.ServerResponse, urlPath: string): void {
  const rel = urlPath === "/" ? "index.html" : urlPath.slice(1);
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file)) {
    res.writeHead(404).end("not found");
    return;
  }
  res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
}

export function startServer(opts: { dumpRaw?: boolean; persist?: boolean; resume?: boolean } = {}): http.Server {
  const store = new Store({ persist: opts.persist });
  if (opts.resume) {
    const n = store.loadFromDisk();
    if (n > 0) console.log(`resumed ${n} events from today's persisted sessions`);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);

    if (req.method === "POST" && url.pathname === "/api/hooks") {
      try {
        const body = await readBody(req);
        const payload = JSON.parse(body) as HookPayload;
        if (opts.dumpRaw) console.log("[raw]", body);
        const partial = normalize(payload);
        if (partial) store.add(partial);
        res.writeHead(200, { "content-type": "application/json" }).end("{}");
      } catch {
        res.writeHead(400).end("bad payload");
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/stream") {
      handleStream(req, res, store);
      return;
    }

    if (req.method === "GET") {
      serveStatic(res, url.pathname);
      return;
    }

    res.writeHead(405).end();
  });

  server.listen(PORT, "127.0.0.1", () => {
    console.log(`beholder watching on http://127.0.0.1:${PORT}`);
  });
  return server;
}
