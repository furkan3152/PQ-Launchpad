/**
 * Return bombs and gas burners as ETH recipients. The vault never copies the return data of
 * an ETH transfer to an address it does not control (withdraw to `to`, payouts in _pay), so a
 * recipient that answers with a huge blob cannot run the vault out of gas. A withdraw signed
 * with the app's fixed gas limit therefore either runs or fails cleanly with OpFailed: the
 * whole execute() never reverts with OutOfGas, and the leaf is spent either way.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, parseEther, parseEventLogs, type Hex } from "viem";
import { KeyPurpose, OpType } from "@qwaddle/pq-signer";

import { DL, deploy, enc, key, openPops, opError, pubHex, signOp } from "../testkit/qwaddle.js";
import { EXECUTE_GAS } from "../../app/src/lib/opGas.ts";

type Env = Awaited<ReturnType<typeof deploy>>;

async function open(env: Env, wi: number, label: string) {
  const w = env.wallets[wi]!;
  const main = key(label);
  const rec = key(label, KeyPurpose.Recovery);
  await env.vault.write.openAccount([pubHex(main), pubHex(rec), ...openPops(main, rec, env.vault.address, w.account.address)], {
    account: w.account,
  });
  return { id: await env.vault.read.accountCount(), w, main };
}
type Acct = Awaited<ReturnType<typeof open>>;

/** execute() at the account's next leaf with a fixed gas limit. Returns the receipt status, the op error and the leaves. */
async function exec(env: Env, a: Acct, op: OpType, data: Hex, gas: bigint) {
  const before = await env.vault.read.getAccount([a.id]);
  const leaf = Number(before.nextLeaf);
  const sig = signOp(a.main, env.vault.address, a.id, BigInt(before.keyEpoch), leaf, op, data, DL);
  const hash = await env.vault.write.execute([a.id, op, data, DL, sig], { account: a.w.account, gas });
  const receipt = await env.publicClient.waitForTransactionReceipt({ hash });
  const after = await env.vault.read.getAccount([a.id]);
  return { status: receipt.status, err: opError(env.vault.abi, receipt), leaf, nextLeaf: Number(after.nextLeaf), receipt };
}

const KB = 1024n;
const WITHDRAW_GAS = BigInt(EXECUTE_GAS[OpType.WithdrawEth]!);

describe("Return bombs", () => {
  for (const [size, gas] of [
    [256n * KB, WITHDRAW_GAS], // the app's fixed limit
    [1344n * KB, 5_000_000n], // a generous limit: the recipient spends most of its gas on a bigger blob
  ] as const) {
    it(`withdraw to a contract that returns ${size / KB} KB: runs at gas ${gas}, leaf spent`, async () => {
      const env = await deploy();
      const a = await open(env, 1, `rb-ok-${size}`);
      await env.vault.write.depositETH([a.id], { account: a.w.account, value: parseEther("1") });
      const bomb = await env.viem.deployContract("ReturnBombReceiver", [size, false]);
      const r = await exec(env, a, OpType.WithdrawEth, enc.withdraw(bomb.address, parseEther("0.25")), gas);
      assert.equal(r.status, "success");
      assert.equal(r.err, null);
      assert.equal(r.nextLeaf, r.leaf + 1);
      assert.equal(await env.publicClient.getBalance({ address: bomb.address }), parseEther("0.25"));
      assert.equal((await env.vault.read.getAccount([a.id])).balance, parseEther("0.75"));
    });

    it(`withdraw to a contract that reverts with ${size / KB} KB: OpFailed(TransferFailed) at gas ${gas}, leaf spent`, async () => {
      const env = await deploy();
      const a = await open(env, 1, `rb-rev-${size}`);
      await env.vault.write.depositETH([a.id], { account: a.w.account, value: parseEther("1") });
      const bomb = await env.viem.deployContract("ReturnBombReceiver", [size, true]);
      const r = await exec(env, a, OpType.WithdrawEth, enc.withdraw(bomb.address, parseEther("0.25")), gas);
      assert.equal(r.status, "success");
      assert.equal(r.err, "TransferFailed");
      assert.equal(r.nextLeaf, r.leaf + 1);
      assert.equal(await env.publicClient.getBalance({ address: bomb.address }), 0n);
      assert.equal((await env.vault.read.getAccount([a.id])).balance, parseEther("1"));
    });
  }

  for (const gas of [WITHDRAW_GAS, 2_000_000n, 10_000_000n]) {
    it(`withdraw to a contract that burns all its gas: OpFailed(TransferFailed) at gas ${gas}, leaf spent`, async () => {
      const env = await deploy();
      const a = await open(env, 1, `rb-burn-${gas}`);
      await env.vault.write.depositETH([a.id], { account: a.w.account, value: parseEther("1") });
      const burner = await env.viem.deployContract("GasBurnerPayout");
      const r = await exec(env, a, OpType.WithdrawEth, enc.withdraw(burner.address, parseEther("0.25")), gas);
      assert.equal(r.status, "success");
      assert.equal(r.err, "TransferFailed");
      assert.equal(r.nextLeaf, r.leaf + 1);
      assert.equal((await env.vault.read.getAccount([a.id])).balance, parseEther("1"));
      // The next leaf still works.
      const ok = await exec(env, a, OpType.WithdrawEth, enc.withdraw(a.w.account.address, 1n), WITHDRAW_GAS);
      assert.equal(ok.err, null);
    });
  }

  it("a payout wallet that returns or reverts with a big blob cannot block a sale or a mint", async () => {
    const env = await deploy();
    const creator = await open(env, 1, "rb-pay-creator");
    const seller = await open(env, 2, "rb-pay-seller");
    const buyer = await open(env, 3, "rb-pay-buyer");
    const cfg = {
      name: "Bomb", symbol: "BMB", description: "", baseURI: "ipfs://x/", maxSupply: 1000n, price: parseEther("0.1"),
      maxPerWallet: 1000n, startTime: 0n, endTime: 0n, royaltyBps: 500, creatorAccountId: creator.id,
    };
    await env.factory.write.createCollection([cfg], { account: creator.w.account });
    const [addr] = await env.factory.read.collections([(await env.factory.read.collectionCount()) - 1n, 1n]);
    const col = await env.viem.getContractAt("QwaddleCollection", addr!);

    for (const fail of [false, true]) {
      // PAYOUT_GAS (100k) affords about 190 KB of memory; 160 KB is close to the most a payout wallet can return.
      const bomb = await env.viem.deployContract("ReturnBombReceiver", [160n * KB, fail]);
      await env.vault.write.setCollectionPayout([col.address, bomb.address], { account: creator.w.account });

      // Mint: the creator payout must succeed, so a refusing wallet reverts the mint (by design), a returning one not.
      const mint = col.write.mint([1n, seller.id], { account: seller.w.account, value: parseEther("0.1"), gas: 2_000_000n });
      if (fail) {
        await assert.rejects(mint, /TransferFailed/);
        await env.vault.write.setCollectionPayout([col.address, seller.w.account.address], { account: creator.w.account });
        await col.write.mint([1n, seller.id], { account: seller.w.account, value: parseEther("0.1") });
        await env.vault.write.setCollectionPayout([col.address, bomb.address], { account: creator.w.account });
      } else {
        const receipt = await env.publicClient.waitForTransactionReceipt({ hash: await mint });
        assert.equal(receipt.status, "success");
      }
      const tokenId = await col.read.totalMinted();
      await env.networkHelpers.mine(1);

      // Sale: the royalty goes to the bomb, or to the seller when the bomb refuses it.
      const l = await exec(env, seller, OpType.List, enc.list(col.address, tokenId, parseEther("1")), 2_000_000n);
      assert.equal(l.err, null);
      const listingId = await env.vault.read.listingCount();
      const hash = await env.vault.write.buy([listingId, buyer.id], { value: parseEther("1"), account: buyer.w.account, gas: 2_000_000n });
      const receipt = await env.publicClient.waitForTransactionReceipt({ hash });
      assert.equal(receipt.status, "success");
      assert.equal(await env.vault.read.ownerAccount([col.address, tokenId]), buyer.id);
      const logs = parseEventLogs({ abi: env.vault.abi, logs: receipt.logs }) as unknown as { eventName: string; args: { to?: Hex } }[];
      const toBomb = logs.filter((x) => x.args.to && getAddress(x.args.to) === getAddress(bomb.address)).map((x) => x.eventName);
      assert.deepEqual(toBomb, [fail ? "PayoutFailed" : "Payout"]);
    }
  });
});
