import { loadConfig } from "../src/config.js";
import { startServer } from "../src/server.js";

/**
 * A fake upstream as a fetch replacement. `handler(req)` gets one request object and returns
 * { result } or { error }. Records every call.
 */
export function fakeUpstream(handler, { delayMs = 0, status = 200, failTimes = 0 } = {}) {
  const calls = [];
  let failuresLeft = failTimes;
  const fetchImpl = async (url, init) => {
    const payload = JSON.parse(init.body);
    calls.push({ url, payload });
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    if (failuresLeft > 0) {
      failuresLeft--;
      throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } });
    }
    const one = async (r) => ({ jsonrpc: "2.0", id: r.id, ...(await handler(r, url)) });
    const body = Array.isArray(payload) ? await Promise.all(payload.map(one)) : await one(payload);
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  return { fetchImpl, calls };
}

export async function startTest(env = {}, opts = {}) {
  const cfg = loadConfig({ PORT: "0", HOST: "127.0.0.1", LOG_INTERVAL_MS: "0", ...env });
  const s = await startServer(cfg, { log: () => {}, ...opts });
  const url = `http://127.0.0.1:${s.port}`;
  const post = (body, headers = {}) =>
    fetch(url, { method: "POST", headers: { "content-type": "application/json", origin: "https://qwaddle.app", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
  return { ...s, url, post };
}

export const rpc = (id, method, params) => ({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) });
