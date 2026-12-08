import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadPebblesConfig } from "../src/pebbles/config.js";
import { loadConfig } from "../src/config.js";
import { originAllowed } from "../src/gateway.js";

test("the production PEBBLES_CHAINS value in README.md parses, and both chains follow their deployment file", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const value = readme.match(/```\n(\[\{"chainId":46630.*\])\n```/)?.[1];
  assert.ok(value, "README holds the PEBBLES_CHAINS value");
  const cfg = loadPebblesConfig({ PEBBLES_CHAINS: value });
  assert.deepEqual(cfg.errors, []);
  assert.deepEqual(
    cfg.chains.map((c) => [c.chainId, c.name, c.deployment, c.vault, c.factory, c.deployBlock]),
    [
      [46630, "testnet", "https://qwaddle-testnet.onrender.com/deployments/46630.json", undefined, undefined, undefined],
      [4663, "mainnet", "https://qwaddle.app/deployments/4663.json", undefined, undefined, undefined],
    ],
  );
  assert.equal(cfg.seasons.testnet1.chainId, 46630);
  assert.equal(cfg.seasons.testnet1.endTs, 1796932800);
  assert.equal(cfg.deploymentRecheckMs, 600_000);
  assert.equal(loadPebblesConfig({ PEBBLES_CHAINS: value, PEBBLES_DEPLOYMENT_RECHECK_MS: "60000" }).deploymentRecheckMs, 60_000);
});

test("old KRILL_* variables are not read", () => {
  const cfg = loadPebblesConfig({ KRILL_CHAINS: '[{"chainId":1,"rpc":"https://x","deployment":"https://y"}]', KRILL_TESTNET_CUTOFF: "5" });
  assert.deepEqual(cfg.chains, []);
  assert.equal(cfg.seasons.testnet1.endTs, 1796932800);
});

test("ALLOWED_ORIGINS default includes the testnet site", () => {
  const { allowedOrigins } = loadConfig({});
  assert.ok(originAllowed("https://qwaddle-testnet.onrender.com", allowedOrigins));
  assert.ok(originAllowed("https://qwaddle.app", allowedOrigins));
  assert.ok(!originAllowed("https://qwaddle-testnet.onrender.com.evil.com", allowedOrigins));
});
