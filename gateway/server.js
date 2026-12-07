#!/usr/bin/env node
/** Entry point: node server.js (Render start command). */
import { loadConfig } from "./src/config.js";
import { startServer } from "./src/server.js";

const cfg = loadConfig();
const { server, close, port } = await startServer(cfg);
console.log(
  JSON.stringify({
    t: "start",
    port,
    upstreams: cfg.upstreams.map((u) => new URL(u).host), // hosts only: URLs may hold API keys
    origins: cfg.allowedOrigins,
    rate: `${cfg.rateRps}/s burst ${cfg.rateBurst}`,
    clientIp: cfg.clientIpSource,
  }),
);

let stopping = false;
function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(JSON.stringify({ t: "stop", signal }));
  // Finish requests in flight, then exit; force exit after 10 s.
  setTimeout(() => process.exit(0), 10_000).unref();
  close().then(() => process.exit(0));
  // Connections that are kept alive but idle are closed by close(); busy ones end after their answer.
  setTimeout(() => server.closeAllConnections(), 8_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
