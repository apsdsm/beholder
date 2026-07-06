#!/usr/bin/env node
// beholder CLI: serve (default) | fake <fixture> [--speed N] | init (M4)

const [, , cmd = "serve", ...rest] = process.argv;

switch (cmd) {
  case "serve": {
    const { startServer } = await import("../src/server/main.ts");
    startServer({ dumpRaw: rest.includes("--dump-raw"), resume: rest.includes("--resume") });
    break;
  }
  case "init": {
    const { initSettings } = await import("../src/server/init.ts");
    initSettings(rest.includes("--project"));
    break;
  }
  case "fake": {
    const fixture = rest.find((a) => !a.startsWith("--"));
    if (!fixture) {
      console.error("usage: beholder fake <fixture.jsonl> [--speed N]");
      process.exit(1);
    }
    const speedArg = rest.indexOf("--speed");
    const speed = speedArg >= 0 ? Number(rest[speedArg + 1]) : 1;
    const { replayFixture } = await import("../scripts/fake-session.ts");
    await replayFixture(fixture, speed);
    break;
  }
  default:
    console.error(`unknown command: ${cmd}\nusage: beholder [serve|init|fake] ...`);
    process.exit(1);
}
