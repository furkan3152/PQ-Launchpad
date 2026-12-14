import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { keccak256, toBytes, toEventSelector } from "viem";
import { VAULT_ABI, FACTORY_ABI, COLLECTION_ABI } from "../src/pebbles/abi.js";

/**
 * Events the indexer still reads from older deployments but that current contracts no longer
 * declare (ReserveClaimed: the free reserve claim, replaced by the paid claimMint). Checked
 * against their fixed topic instead of the sources / artifacts.
 */
const LEGACY = { ReserveClaimed: "ReserveClaimed(address,uint256,uint256)" };

test("legacy events keep the topic of the contracts that emitted them", () => {
  for (const [name, sig] of Object.entries(LEGACY)) {
    const ev = COLLECTION_ABI.find((e) => e.name === name);
    assert.ok(ev, `${name} still listed`);
    assert.equal(toEventSelector(ev), keccak256(toBytes(sig)), `${name} topic`);
  }
  // Indexed flags of ReserveClaimed as deployed (they decide which values are topics).
  assert.deepEqual(
    COLLECTION_ABI.find((e) => e.name === "ReserveClaimed").inputs.map((i) => [i.name, Boolean(i.indexed)]),
    [["wallet", true], ["tokenId", true], ["accountId", false]],
  );
});

const ART = new URL("../../contracts/artifacts/src/", import.meta.url);
const files = { "QwaddleVault.sol/QwaddleVault.json": VAULT_ABI, "QwaddleFactory.sol/QwaddleFactory.json": FACTORY_ABI, "QwaddleCollection.sol/QwaddleCollection.json": COLLECTION_ABI };

test("event ABIs match the compiled contracts (skipped without contracts/artifacts)", (t) => {
  const first = new URL(Object.keys(files)[0], ART);
  if (!existsSync(first)) return t.skip("run `npx hardhat compile` in contracts/ first");
  for (const [file, abi] of Object.entries(files)) {
    const compiled = JSON.parse(readFileSync(new URL(file, ART), "utf8")).abi.filter((e) => e.type === "event");
    for (const ev of abi) {
      if (LEGACY[ev.name]) continue;
      const c = compiled.find((e) => e.name === ev.name);
      if (!c) {
        // Artifacts older than the source (e.g. ReserveClaimed before a recompile): the
        // source check below still covers the event.
        t.diagnostic(`${ev.name} is not in ${file}; recompile the contracts`);
        continue;
      }
      assert.equal(toEventSelector(ev), toEventSelector(c), `${ev.name} topic`);
      assert.deepEqual(
        ev.inputs.map((i) => [i.name, i.type, Boolean(i.indexed)]),
        c.inputs.map((i) => [i.name, i.type, Boolean(i.indexed)]),
        `${ev.name} inputs`,
      );
    }
  }
});

test("Solidity sources still declare the events the indexer reads", () => {
  const src = (f) => readFileSync(new URL(`../../contracts/src/${f}`, import.meta.url), "utf8").replace(/\s+/g, " ");
  const sources = { "QwaddleVault.sol": VAULT_ABI, "QwaddleFactory.sol": FACTORY_ABI, "QwaddleCollection.sol": COLLECTION_ABI };
  for (const [f, abi] of Object.entries(sources)) {
    const text = src(f);
    for (const ev of abi) {
      if (LEGACY[ev.name]) continue;
      const sig = `event ${ev.name}( ?${ev.inputs.map((i) => `${i.type}${i.indexed ? " indexed" : ""} ${i.name}`).join(", ?")} ?\\);`;
      assert.match(text, new RegExp(sig.replace(/\(/g, "\\(").replace(/\\\\\(/g, "\\(")), `${f}: ${ev.name}`);
    }
  }
});
