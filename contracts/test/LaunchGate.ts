import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { zeroAddress } from "viem";
import { KeyPurpose } from "@qwaddle/pq-signer";

import { deploy, key, pop, pubHex } from "../testkit/qwaddle.js";

type Env = Awaited<ReturnType<typeof deploy>>;

async function account(env: Env, i: number, label: string) {
  const w = env.wallets[i]!;
  const m = key(label);
  const r = key(label, KeyPurpose.Recovery);
  await env.vault.write.openAccount(
    [pubHex(m), pubHex(r), pop(m, env.vault.address, w.account.address), pop(r, env.vault.address, w.account.address)],
    { account: w.account },
  );
  return { w, id: await env.vault.read.accountCount() };
}

const cfg = (creatorAccountId: bigint) => ({
  name: "Gate Test",
  symbol: "GATE",
  description: "",
  baseURI: "ipfs://x/",
  maxSupply: 10n,
  price: 0n,
  maxPerWallet: 10n,
  startTime: 0n,
  endTime: 0n,
  royaltyBps: 0,
  creatorAccountId,
});

describe("Launch gate", () => {
  it("only the admin and allowlisted creators launch until launches open", async () => {
    const env = await deploy({ launchesOpen: false });
    const { revertWithCustomError } = env.viem.assertions;
    const admin = env.wallets[0]!;
    const alice = await account(env, 1, "gate-alice");
    const bob = await account(env, 2, "gate-bob");

    assert.equal(await env.factory.read.launchesOpen(), false);
    assert.equal((await env.factory.read.admin()).toLowerCase(), admin.account.address.toLowerCase());
    await revertWithCustomError(
      env.factory.write.createCollection([cfg(alice.id)], { account: alice.w.account }),
      env.factory,
      "LaunchesClosed",
    );

    // Treasury (account 1) is the admin's account: its collection is official.
    await env.factory.write.createCollection([cfg(1n)], { account: admin.account });
    const [official] = await env.factory.read.collections([0n, 1n]);
    assert.equal(await env.factory.read.isOfficial([official!]), true);

    // Allowlisted creator can launch early; the collection is not official.
    await revertWithCustomError(
      env.factory.write.setCreatorAllowed([alice.w.account.address, true], { account: alice.w.account }),
      env.factory,
      "NotAdmin",
    );
    await env.factory.write.setCreatorAllowed([alice.w.account.address, true]);
    await env.factory.write.createCollection([cfg(alice.id)], { account: alice.w.account });
    const [partner] = await env.factory.read.collections([1n, 1n]);
    assert.equal(await env.factory.read.isOfficial([partner!]), false);

    // Allowlisting is not a way to launch under someone else's account.
    await revertWithCustomError(
      env.factory.write.createCollection([cfg(bob.id)], { account: alice.w.account }),
      env.factory,
      "NotCreator",
    );

    // Opening is admin-only, one-way, and freezes the allowlist.
    await revertWithCustomError(env.factory.write.openLaunches({ account: bob.w.account }), env.factory, "NotAdmin");
    await env.factory.write.openLaunches();
    assert.equal(await env.factory.read.launchesOpen(), true);
    await revertWithCustomError(env.factory.write.openLaunches(), env.factory, "AlreadyOpen");
    await revertWithCustomError(
      env.factory.write.setCreatorAllowed([bob.w.account.address, true]),
      env.factory,
      "AlreadyOpen",
    );
    await env.factory.write.createCollection([cfg(bob.id)], { account: bob.w.account });
    assert.equal(await env.factory.read.collectionCount(), 3n);
  });

  it("hands admin over in two steps", async () => {
    const env = await deploy({ launchesOpen: false });
    const { revertWithCustomError } = env.viem.assertions;
    const [a, b, c] = env.wallets;
    await env.factory.write.transferAdmin([b!.account.address]);
    await revertWithCustomError(env.factory.write.acceptAdmin({ account: c!.account }), env.factory, "NotAdmin");
    await env.factory.write.acceptAdmin({ account: b!.account });
    assert.equal((await env.factory.read.admin()).toLowerCase(), b!.account.address.toLowerCase());
    assert.equal(await env.factory.read.pendingAdmin(), zeroAddress);
    await revertWithCustomError(env.factory.write.openLaunches({ account: a!.account }), env.factory, "NotAdmin");
    // Nobody can accept a cleared handover.
    await env.factory.write.transferAdmin([zeroAddress], { account: b!.account });
    await revertWithCustomError(env.factory.write.acceptAdmin({ account: a!.account }), env.factory, "NotAdmin");
  });
});
