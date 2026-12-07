/**
 * Regression: a token cannot be listed or unvaulted while its traits are still hidden.
 *
 * From the block after a batch's target block, anyone can compute its traits from
 * arbBlockHash(target), while a seller listing in the mint block or the target block cannot.
 * Before the fix such a listing went live "unrevealed" and a buyer could compute the traits
 * off-chain and buy only the rare ones (formerly contracts/test/poc/RandomnessListingSnipe.ts).
 * The vault now stores what it can and then refuses OP_LIST and OP_UNVAULT_NFT for a token
 * whose collection reports isRevealed() == false.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Hex } from "viem";

import { DL, deploy, enc, key, opError, openPops, OpType, pubHex, signOp } from "../testkit/qwaddle.js";
import { KeyPurpose } from "@qwaddle/pq-signer";

type Env = Awaited<ReturnType<typeof deploy>>;
type Acct = Awaited<ReturnType<typeof open>>;

async function open(env: Env, wi: number, label: string) {
  const w = env.wallets[wi]!;
  const main = key(label);
  const rec = key(label, KeyPurpose.Recovery);
  await env.vault.write.openAccount([pubHex(main), pubHex(rec), ...openPops(main, rec, env.vault.address, w.account.address)], {
    account: w.account,
  });
  return { id: await env.vault.read.accountCount(), w, main, rec };
}

async function exec(env: Env, a: Acct, op: OpType, data: Hex) {
  const acct = await env.vault.read.getAccount([a.id]);
  const sig = signOp(a.main, env.vault.address, a.id, BigInt(acct.keyEpoch), Number(acct.nextLeaf), op, data, DL);
  const hash = await env.vault.write.execute([a.id, op, data, DL, sig], { account: a.w.account });
  return opError(env.vault.abi, await env.publicClient.waitForTransactionReceipt({ hash }));
}

const layer = (c: number) => {
  const out: number[] = [];
  for (let i = 0; i < 1024; i += 255) out.push(Math.min(255, 1024 - i), c);
  return ("0x" + Buffer.from(out).toString("hex")) as Hex;
};

async function setup() {
  const env = await deploy();
  const seller = await open(env, 1, "gate-seller");
  const buyer = await open(env, 2, "gate-buyer");
  await env.factory.write.createCollection(
    [
      {
        name: "Gate", symbol: "GTE", description: "", baseURI: "", maxSupply: 100n, price: 0n,
        maxPerWallet: 100n, startTime: 0n, endTime: 0n, royaltyBps: 0, creatorAccountId: seller.id,
      },
    ],
    { account: seller.w.account },
  );
  const [addr] = await env.factory.read.collections([(await env.factory.read.collectionCount()) - 1n, 1n]);
  const col = await env.viem.getContractAt("QwaddleCollection", addr!);
  const as = { account: seller.w.account };
  await col.write.setPalette(["0x0a0e241c2b5eff9a3c"], as);
  await col.write.addCategory(["Background"], as);
  await col.write.addTraits([0n, ["Plain", "Grail"], [70, 30], [layer(1), layer(2)]], as);
  await col.write.seal(as);
  return { env, seller, buyer, col, as };
}

describe("Reveal gate: no listing or unvault while traits are hidden", () => {
  it("a listing sent in the target block fails; one block later it works and the traits are public", async () => {
    const { env, seller, buyer, col, as } = await setup();
    for (let round = 0; round < 4; round++) {
      await col.write.mint([1n, seller.id], as);
      const id = await col.read.totalMinted();
      const batch = (await col.read.commitCount()) - 1n;
      const [, target] = await col.read.commitOf([batch]);
      assert.equal(await col.read.isRevealed([id]), false);

      // The listing lands in the target block itself: the seed cannot be stored yet.
      const listings = await env.vault.read.listingCount();
      assert.equal(await exec(env, seller, OpType.List, enc.list(col.address, id, 10n)), "NotRevealed");
      assert.equal(await env.arbSys!.read.arbBlockNumber(), target, "the listing tx was in the target block");
      assert.equal(await env.vault.read.listingCount(), listings, "no listing was created");
      await assert.rejects(col.read.seedOf([id]), /NotRevealed/);

      // Next block: the list op stores the seed first, so the seller sees the same traits as
      // everyone else and the listing goes through.
      assert.equal(await exec(env, seller, OpType.List, enc.list(col.address, id, 10n)), null);
      assert.equal(await col.read.isRevealed([id]), true);
      const traits = await col.read.traitsOf([id]);
      assert.equal(traits.length, 1);
      const listingId = await env.vault.read.listingCount();
      assert.equal(await env.vault.read.isListingValid([listingId]), true);

      // A buy of a listed token never meets an unrevealed one.
      await env.vault.write.buy([listingId, buyer.id], { value: 10n, account: buyer.w.account });
      assert.equal(await env.vault.read.ownerAccount([col.address, id]), buyer.id);
      assert.deepEqual(await col.read.traitsOf([id]), traits, "traits did not change on sale");
    }
  });

  it("unvault in the target block fails; one block later it works", async () => {
    const { env, seller, col, as } = await setup();
    await col.write.mint([1n, seller.id], as);
    const id = await col.read.totalMinted();
    const to = seller.w.account.address;
    assert.equal(await exec(env, seller, OpType.UnvaultNft, enc.nft(col.address, id, to)), "NotRevealed");
    assert.equal((await col.read.ownerOf([id])).toLowerCase(), env.vault.address.toLowerCase());
    assert.equal(await exec(env, seller, OpType.UnvaultNft, enc.nft(col.address, id, to)), null);
    assert.equal((await col.read.ownerOf([id])).toLowerCase(), to.toLowerCase());
    assert.equal(await col.read.isRevealed([id]), true);
  });

  it("a token whose batch missed its window counts as revealed (fallback) and can be listed", async () => {
    const { env, seller, col, as } = await setup();
    await col.write.mint([1n, seller.id], as);
    const id = await col.read.totalMinted();
    await env.networkHelpers.mine(300);
    assert.equal(await col.read.isRevealed([id]), true);
    assert.equal(await col.read.seedOf([id]), `0x${"0".repeat(64)}`);
    assert.equal(await exec(env, seller, OpType.List, enc.list(col.address, id, 10n)), null);
    assert.deepEqual(await col.read.traitsOf([id]), [0n], "fallback: most common trait");
  });

  it("isRevealed is false for unminted ids and true in URI mode", async () => {
    const { env, seller, col } = await setup();
    assert.equal(await col.read.isRevealed([0n]), false);
    assert.equal(await col.read.isRevealed([1n]), false);
    await env.factory.write.createCollection(
      [
        {
          name: "Uri", symbol: "URI", description: "", baseURI: "ipfs://x/", maxSupply: 10n, price: 0n,
          maxPerWallet: 10n, startTime: 0n, endTime: 0n, royaltyBps: 0, creatorAccountId: seller.id,
        },
      ],
      { account: seller.w.account },
    );
    const [addr] = await env.factory.read.collections([(await env.factory.read.collectionCount()) - 1n, 1n]);
    const uri = await env.viem.getContractAt("QwaddleCollection", addr!);
    await uri.write.mint([1n, seller.id], { account: seller.w.account });
    assert.equal(await uri.read.isRevealed([1n]), true);
    // URI-mode tokens list right away.
    assert.equal(await exec(env, seller, OpType.List, enc.list(uri.address, 1n, 10n)), null);
  });
});
