/**
 * Records the JSON-RPC POSTs a real browser makes while loading the site, so the load test
 * replays what the app really sends.
 *   NODE_PATH=$(npm root -g) node loadtest/capture.mjs [url] [seconds] > loadtest/captured.json
 * Uses Playwright (not a gateway dependency; install it globally or anywhere on NODE_PATH).
 */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const url = process.argv[2] ?? "https://qwaddle.app";
const seconds = Number(process.argv[3] ?? 50);
const rpcHost = /rpc\.mainnet\.chain\.robinhood\.com/;

const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined;
const browser = await chromium.launch({ proxy });
const page = await browser.newPage();
const t0 = Date.now();
const posts = [];
page.on("request", (req) => {
  if (req.method() === "POST" && rpcHost.test(req.url())) posts.push({ atMs: Date.now() - t0, body: req.postDataJSON() });
});
await page.goto(url, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(seconds * 1000);
await browser.close();
process.stdout.write(JSON.stringify({ url, capturedAt: new Date().toISOString(), posts }, null, 1));
