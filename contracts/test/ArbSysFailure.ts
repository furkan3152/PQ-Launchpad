import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Hex, toFunctionSelector } from "viem";

import { ARB_SYS, DL, deploy, enc, key, opError, openPops, OpType, pubHex, signOp } from "../testkit/qwaddle.js";
import { KeyPurpose } from "@qwaddle/pq-signer";

type Env = Awaited<ReturnType<typeof deploy>>;

/** Runtime code: arbBlockNumber() = block.number + 1_000_000 (like MockArbSys); everything else reverts. */
function brokenArbSys(): Hex {
  const sel = toFunctionSelector("arbBlockNumber()").slice(2);
  return `0x600035${"60e01c"}63${sel}14601357600080fd5b43620f42400160005260206000f3` as Hex;
}

async function open(env: Env, wi: number, label: string) {
  const w = env.wallets[wi]!;
  const main = key(label);
  const rec = key(label, KeyPurpose.Recovery);
  await env.vault.write.openAccount([pubHex(main), pubHex(rec), ...openPops(main, rec, env.vault.address, w.account.address)], {
    account: w.account,
  });
  return { id: await env.vault.read.accountCount(), w, main, rec };
}

const layer = (c: number) => {
  const out: number[] = [];
  for (let i = 0; i < 1024; i += 255) out.push(Math.min(255, 1024 - i), c);
  return ("0x" + Buffer.from(out).toString("hex")) as Hex;
};

describe("ArbSys hash failure never freezes tokens", () => {
  it("unvault, plain transfers and depositNFT keep working; the pending batch is neither stored nor missed early", async () => {
    const env = await deploy();
    const victim = await open(env, 1, "arbsys-fail-victim");
    const other = env.wallets[3]!;
    await env.factory.write.createCollection(
      [{ name: "Rand", symbol: "RND", description: "", baseURI: "", maxSupply: 10_000n, price: 0n, maxPerWallet: 10_000n,
         startTime: 0n, endTime: 0n, royaltyBps: 0, creatorAccountId: victim.id }],
      { account: victim.w.account },
    );
    const [addr] = await env.factory.read.collections([(await env.factory.read.collectionCount()) - 1n, 1n]);
    const col = await env.viem.getContractAt("QwaddleCollection", addr!);
    const as = { account: victim.w.account };
    await col.write.setPalette(["0x0a0e241c2b5eff9a3c"], as);
    await col.write.addCategory(["Background"], as);
    await col.write.addTraits([0n, ["Plain", "Blue"], [10, 10], [layer(1), layer(2)]], as);
    await col.write.seal(as);

    // Tokens 1 and 2 are minted and stored normally.
    await col.write.mint([2n, victim.id], as);
    await env.networkHelpers.mine(2);
    await col.write.reveal([10n]);
    assert.equal(await col.read.revealedBatches(), 1n);

    // Someone mints token 3, then ArbSys starts failing on arbBlockHash.
    await col.write.mint([1n, victim.id], { account: other.account });
    await env.networkHelpers.mine(2);
    await env.networkHelpers.setCode(ARB_SYS, brokenArbSys());

    const exec = async (op: OpType, data: Hex) => {
      const a = await env.vault.read.getAccount([victim.id]);
      const sig = signOp(victim.main, env.vault.address, victim.id, BigInt(a.keyEpoch), Number(a.nextLeaf), op, data, DL);
      const hash = await env.vault.write.execute([victim.id, op, data, DL, sig], { account: victim.w.account, gas: 3_000_000n });
      return opError(env.vault.abi, await env.publicClient.waitForTransactionReceipt({ hash }));
    };

    // Unvault of a stored token works; the pending batch stays pending (not stored, not missed).
    assert.equal(await exec(OpType.UnvaultNft, enc.nft(col.address, 1n, victim.w.account.address)), null);
    assert.equal((await col.read.ownerOf([1n])).toLowerCase(), victim.w.account.address.toLowerCase());
    assert.equal(await col.read.revealedBatches(), 1n);
    assert.equal(await col.read.isRevealed([3n]), false);

    // Plain ERC-721 transfers and deposits back into the vault work.
    await col.write.transferFrom([victim.w.account.address, other.account.address, 1n], as);
    await col.write.transferFrom([other.account.address, victim.w.account.address, 1n], { account: other.account });
    await col.write.setApprovalForAll([env.vault.address, true], as);
    await env.vault.write.depositNFT([col.address, 1n, victim.id], as);
    assert.equal((await col.read.ownerOf([1n])).toLowerCase(), env.vault.address.toLowerCase());

    // A mint cannot skip the batch it could store: it reverts instead of growing the queue.
    await assert.rejects(col.write.mint([1n, victim.id], { account: other.account }));

    // Once the window has passed the batch is missed (fallback), and minting works again.
    await env.networkHelpers.mine(260);
    await col.write.mint([1n, victim.id], { account: other.account });
    assert.equal(await col.read.isRevealed([3n]), true);
    assert.equal(BigInt(await col.read.seedOf([3n])), 0n);
  });
});
