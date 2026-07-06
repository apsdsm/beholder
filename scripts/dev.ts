// Dev entry: esbuild watch (client bundle + index.html copy) + server.
import { context } from "esbuild";
import fs from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const publicDir = path.join(root, "public");
fs.mkdirSync(publicDir, { recursive: true });
fs.copyFileSync(path.join(root, "src/client/index.html"), path.join(publicDir, "index.html"));

const ctx = await context({
  entryPoints: [path.join(root, "src/client/main.ts")],
  bundle: true,
  format: "esm",
  sourcemap: true,
  outfile: path.join(publicDir, "app.js"),
  logLevel: "info",
});
await ctx.watch();

fs.watchFile(path.join(root, "src/client/index.html"), { interval: 500 }, () => {
  fs.copyFileSync(path.join(root, "src/client/index.html"), path.join(publicDir, "index.html"));
  console.log("index.html copied");
});

const { startServer } = await import("../src/server/main.ts");
startServer({ dumpRaw: process.argv.includes("--dump-raw") });
