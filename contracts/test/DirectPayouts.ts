/**
 * Direct payouts: the vault holds no revenue. Mint revenue and royalties go straight to the
 * collection's payout wallet, the primary and market fees straight to the factory's
 * protocolPayout, inside the mint or buy transaction. Only a seller's proceeds are credited
 * to the seller's PQ account. Real LMS keys and the real verifier throughout.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodeFunctionData, getAddress, parseEther, parseEventLogs, toFunctionSelector, type Hex } from "viem";
import { KeyPurpose, OpType } from "@qwaddle/pq-signer";

import { DAY, DL, PROTOCOL_PAYOUT, deploy, enc, key, openPops, opError, pubHex, signOp } from "../testkit/qwaddle.js";

type Env = Awaited<ReturnType<typeof deploy>>;

const PAY_MINT = 1;
const PAY_PRIMARY_FEE = 2;
const PAY_MARKET_FEE = 3;
const PAY_ROYALTY = 4;
const CREDIT_SALE = 1;
const CREDIT_PAYOUT_FALLBACK = 5;
const REENTRANT = toFunctionSelector("ReentrancyGuardReentrantCall()");

async function openAccount(env: Env, wIndex: number, label: string) {
  const w = env.wallets[wIndex]!;
  const main = key(label);
  const rec = key(label, KeyPurpose.Recovery);
  await env.vault.write.openAccount([pubHex(main), pubHex(rec), ...openPops(main, rec, env.vault.address, w.account.address)], {
    account: w.account,
  });
  return { id: await env.vault.read.accountCount(), w, main, epoch: 0n, leaf: 1 };
}
type Acct = Awaited<ReturnType<typeof openAccount>>;

async function exec(env: Env, a: Acct, op: OpType, data: Hex) {
  const sig = signOp(a.main, env.vault.address, a.id, a.epoch, a.leaf, op, data);
  const hash = await env.vault.write.execute([a.id, op, data, DL, sig], { account: a.w.account });
  a.leaf += 1;
  const err = opError(env.vault.abi, await env.publicClient.waitForTransactionReceipt({ hash }));
  assert.equal(err, null, `op ${op} failed: ${err}`);
}

async function createCollection(env: Env, creator: Acct, over: Record<string, unknown> = {}) {
  const cfg = {
    name: "Payout Test", symbol: "PAY", description: "", baseURI: "ipfs://x/", maxSupply: 1000n,
    price: parseEther("0.1"), maxPerWallet: 1000n, startTime: 0n, endTime: 0n, royaltyBps: 500,
    creatorAccountId: creator.id, ...over,
  };
  await env.factory.write.createCollection([cfg as never], { account: creator.w.account });
  const [addr] = await env.factory.read.collections([(await env.factory.read.collectionCount()) - 1n, 1n]);
  return env.viem.getContractAt("QwaddleCollection", addr!);
}

const bal = (env: Env, a: Hex) => env.publicClient.getBalance({ address: a });

/** The vault never holds more ETH than the sum of account balances (no revenue parked in it). */
async function checkAccounting(env: Env) {
  const total = await env.vault.read.totalBalances();
  let sum = 0n;
  for (let i = 1n; i <= (await env.vault.read.accountCount()); i++) sum += (await env.vault.read.getAccount([i])).balance;
  assert.equal(sum, total, "sum of balances == totalBalances");
  assert.equal(await bal(env, env.vault.address), total, "vault ETH == totalBalances");
  assert.equal((await env.vault.read.getAccount([1n])).balance, 0n, "account 1 receives no revenue");
}

type PayoutLog = { eventName: string; args: { collection: Hex; kind: number; to: Hex; amount: bigint } };
async function payoutLogs(env: Env, hash: Hex) {
  const receipt = await env.publicClient.waitForTransactionReceipt({ hash });
  const logs = parseEventLogs({ abi: env.vault.abi, logs: receipt.logs }) as unknown as PayoutLog[];
  const pick = (name: string) =>
    logs.filter((l) => l.eventName === name).map((l) => ({ kind: Number(l.args.kind), to: getAddress(l.args.to), amount: l.args.amount }));
  const credited = (logs as unknown as { eventName: string; args: { accountId: bigint; amount: bigint; reason: number } }[])
    .filter((l) => l.eventName === "Credited")
    .map((l) => ({ accountId: l.args.accountId, amount: l.args.amount, reason: Number(l.args.reason) }));
  return { ok: pick("Payout"), failed: pick("PayoutFailed"), credited, receipt };
}

/** Lists token `tokenId` of `col` held by `seller` at `price` and returns the listing id. */
async function list(env: Env, seller: Acct, col: Hex, tokenId: bigint, price: bigint) {
  await exec(env, seller, OpType.List, enc.list(col, tokenId, price));
  return env.vault.read.listingCount();
}

/** Moves protocolPayout through the 48 h timelock. */
async function setProtocolPayout(env: Env, to: Hex) {
  await env.factory.write.proposeProtocolPayout([to]);
  await env.networkHelpers.time.increase(2n * DAY);
  await env.factory.write.executeProtocolPayout();
}

describe("Direct payouts", () => {
  describe("mint", () => {
    it("sends the primary fee to protocolPayout and the rest to the creator wallet, exactly", async () => {
      const env = await deploy();
      const creator = await openAccount(env, 1, "dp-creator");
      const buyer = await openAccount(env, 2, "dp-buyer");
      const col = await createCollection(env, creator);
      const cw = getAddress(creator.w.account.address);
      assert.equal(getAddress(await env.vault.read.collectionPayout([col.address])), cw, "default payout = creating wallet");

      const before = await bal(env, cw);
      const hash = await col.write.mint([3n, buyer.id], { value: parseEther("0.3"), account: buyer.w.account });
      const { ok, failed, credited } = await payoutLogs(env, hash);
      const fee = (parseEther("0.3") * 250n) / 10_000n; // 0.0075
      assert.deepEqual(ok, [
        { kind: PAY_PRIMARY_FEE, to: getAddress(PROTOCOL_PAYOUT), amount: fee },
        { kind: PAY_MINT, to: cw, amount: parseEther("0.3") - fee },
      ]);
      assert.deepEqual(failed, []);
      assert.deepEqual(credited, []);
      assert.equal(await bal(env, PROTOCOL_PAYOUT), fee);
      assert.equal((await bal(env, cw)) - before, parseEther("0.3") - fee);
      assert.equal((await env.vault.read.getAccount([creator.id])).balance, 0n);
      await checkAccounting(env);
    });

    it("rounds the fee down and gives the dust to the creator payout", async () => {
      const env = await deploy();
      const creator = await openAccount(env, 1, "dp-dust-creator");
      const buyer = await openAccount(env, 2, "dp-dust-buyer");
      const col = await createCollection(env, creator, { price: 41n }); // 41 * 2.5% = 1.025 wei
      const payout = getAddress("0x00000000000000000000000000000000000c0FFe");
      await env.vault.write.setCollectionPayout([col.address, payout], { account: creator.w.account });
      let { ok } = await payoutLogs(env, await col.write.mint([1n, buyer.id], { value: 41n, account: buyer.w.account }));
      assert.deepEqual(ok.map((p) => p.amount), [1n, 40n]);
      // 39 wei: the fee rounds to 0, so there is no fee payout at all.
      const col2 = await createCollection(env, creator, { price: 39n });
      await env.vault.write.setCollectionPayout([col2.address, payout], { account: creator.w.account });
      ({ ok } = await payoutLogs(env, await col2.write.mint([1n, buyer.id], { value: 39n, account: buyer.w.account })));
      assert.deepEqual(ok, [{ kind: PAY_MINT, to: payout, amount: 39n }]);
      assert.equal(await bal(env, payout), 79n);
      assert.equal(await bal(env, PROTOCOL_PAYOUT), 1n);
      // Free mints send nothing.
      const col3 = await createCollection(env, creator, { price: 0n });
      ({ ok } = await payoutLogs(env, await col3.write.mint([1n, buyer.id], { account: buyer.w.account })));
      assert.deepEqual(ok, []);
      await checkAccounting(env);
    });

    it("a creator payout that refuses ETH reverts the mint (only its own collection)", async () => {
      const env = await deploy();
      const creator = await openAccount(env, 1, "dp-rev-creator");
      const buyer = await openAccount(env, 2, "dp-rev-buyer");
      const col = await createCollection(env, creator);
      const other = await createCollection(env, creator);
      const bad = await env.viem.deployContract("RevertingPayout");
      await env.vault.write.setCollectionPayout([col.address, bad.address], { account: creator.w.account });
      await env.viem.assertions.revertWithCustomError(
        col.write.mint([1n, buyer.id], { value: parseEther("0.1"), account: buyer.w.account }),
        env.vault,
        "TransferFailed",
      );
      const burner = await env.viem.deployContract("GasBurnerPayout");
      await env.vault.write.setCollectionPayout([col.address, burner.address], { account: creator.w.account });
      await assert.rejects(col.write.mint([1n, buyer.id], { value: parseEther("0.1"), account: buyer.w.account, gas: 3_000_000n }));
      assert.equal(await col.read.totalMinted(), 0n);
      // Another collection of the same creator is unaffected.
      await other.write.mint([1n, buyer.id], { value: parseEther("0.1"), account: buyer.w.account });
      await checkAccounting(env);
    });

    it("a protocolPayout that refuses ETH cannot block mints: the fee goes to the creator payout", async () => {
      const env = await deploy();
      const creator = await openAccount(env, 1, "dp-pf-creator");
      const buyer = await openAccount(env, 2, "dp-pf-buyer");
      const col = await createCollection(env, creator);
      const bad = await env.viem.deployContract("RevertingPayout");
      await setProtocolPayout(env, bad.address);
      const cw = getAddress(creator.w.account.address);
      const before = await bal(env, cw);
      const { ok, failed } = await payoutLogs(env, await col.write.mint([1n, buyer.id], { value: parseEther("0.1"), account: buyer.w.account }));
      const fee = (parseEther("0.1") * 250n) / 10_000n;
      assert.deepEqual(failed, [{ kind: PAY_PRIMARY_FEE, to: getAddress(bad.address), amount: fee }]);
      assert.deepEqual(ok, [{ kind: PAY_MINT, to: cw, amount: parseEther("0.1") }]);
      assert.equal((await bal(env, cw)) - before, parseEther("0.1"));
      await checkAccounting(env);
    });
  });

  describe("secondary sale", () => {
    it("pays the market fee and royalty out directly and credits only the seller, exact to the wei", async () => {
      const env = await deploy();
      const creator = await openAccount(env, 1, "dp-s-creator");
      const seller = await openAccount(env, 2, "dp-s-seller");
      const buyer = await openAccount(env, 3, "dp-s-buyer");
      const col = await createCollection(env, creator, { price: 0n });
      await col.write.mint([1n, seller.id], { account: seller.w.account });
      const price = 12_345n; // fee 1% = 123.45 -> 123, royalty 5% = 617.25 -> 617, seller 11_605
      const listingId = await list(env, seller, col.address, 1n, price);
      const cw = getAddress(creator.w.account.address);
      const before = await bal(env, cw);
      const { ok, failed, credited } = await payoutLogs(env, await env.vault.write.buy([listingId, buyer.id], { value: price, account: buyer.w.account }));
      assert.deepEqual(ok, [
        { kind: PAY_MARKET_FEE, to: getAddress(PROTOCOL_PAYOUT), amount: 123n },
        { kind: PAY_ROYALTY, to: cw, amount: 617n },
      ]);
      assert.deepEqual(failed, []);
      assert.deepEqual(credited, [{ accountId: seller.id, amount: 11_605n, reason: CREDIT_SALE }]);
      assert.equal((await env.vault.read.getAccount([seller.id])).balance, 11_605n);
      assert.equal((await bal(env, cw)) - before, 617n);
      assert.equal(await bal(env, PROTOCOL_PAYOUT), 123n);
      assert.equal(await env.vault.read.ownerAccount([col.address, 1n]), buyer.id);
      await checkAccounting(env);
    });

    it("royalties follow setCollectionPayout; a zero-royalty collection sends no royalty", async () => {
      const env = await deploy();
      const creator = await openAccount(env, 1, "dp-r-creator");
      const seller = await openAccount(env, 2, "dp-r-seller");
      const buyer = await openAccount(env, 3, "dp-r-buyer");
      const col = await createCollection(env, creator, { price: 0n });
      const payout = getAddress("0x0000000000000000000000000000000000Ba1A11");
      await env.vault.write.setCollectionPayout([col.address, payout], { account: creator.w.account });
      await col.write.mint([1n, seller.id], { account: seller.w.account });
      let { ok } = await payoutLogs(env, await env.vault.write.buy([await list(env, seller, col.address, 1n, parseEther("1")), buyer.id], { value: parseEther("1"), account: buyer.w.account }));
      assert.deepEqual(ok[1], { kind: PAY_ROYALTY, to: payout, amount: parseEther("0.05") });

      const zero = await createCollection(env, creator, { price: 0n, royaltyBps: 0 });
      await zero.write.mint([1n, seller.id], { account: seller.w.account });
      ({ ok } = await payoutLogs(env, await env.vault.write.buy([await list(env, seller, zero.address, 1n, parseEther("1")), buyer.id], { value: parseEther("1"), account: buyer.w.account })));
      assert.deepEqual(ok, [{ kind: PAY_MARKET_FEE, to: getAddress(PROTOCOL_PAYOUT), amount: parseEther("0.01") }]);
      await checkAccounting(env);
    });

    it("a reverting or gas-burning creator payout cannot block a sale: the royalty is credited to the seller", async () => {
      const env = await deploy();
      const creator = await openAccount(env, 1, "dp-b-creator");
      const seller = await openAccount(env, 2, "dp-b-seller");
      const buyer = await openAccount(env, 3, "dp-b-buyer");
      const col = await createCollection(env, creator, { price: 0n });
      await col.write.mint([2n, seller.id], { account: seller.w.account });
      for (const [i, name] of ([[1n, "RevertingPayout"], [2n, "GasBurnerPayout"]] as const)) {
        const bad = await env.viem.deployContract(name);
        await env.vault.write.setCollectionPayout([col.address, bad.address], { account: creator.w.account });
        const listingId = await list(env, seller, col.address, i, parseEther("1"));
        const sellerBefore = (await env.vault.read.getAccount([seller.id])).balance;
        const { ok, failed, credited, receipt } = await payoutLogs(
          env,
          await env.vault.write.buy([listingId, buyer.id], { value: parseEther("1"), account: buyer.w.account }),
        );
        assert.deepEqual(ok, [{ kind: PAY_MARKET_FEE, to: getAddress(PROTOCOL_PAYOUT), amount: parseEther("0.01") }]);
        assert.deepEqual(failed, [{ kind: PAY_ROYALTY, to: getAddress(bad.address), amount: parseEther("0.05") }]);
        assert.deepEqual(credited, [
          { accountId: seller.id, amount: parseEther("0.94"), reason: CREDIT_SALE },
          { accountId: seller.id, amount: parseEther("0.05"), reason: CREDIT_PAYOUT_FALLBACK },
        ]);
        assert.equal((await env.vault.read.getAccount([seller.id])).balance - sellerBefore, parseEther("0.99"));
        assert.equal(await env.vault.read.ownerAccount([col.address, i]), buyer.id);
        // The burner gets PAYOUT_GAS and no more.
        assert.ok(receipt.gasUsed < 600_000n, `gas used ${receipt.gasUsed}`);
      }
      await checkAccounting(env);
    });

    it("a reverting protocolPayout cannot block a sale: the fee is credited to the seller", async () => {
      const env = await deploy();
      const creator = await openAccount(env, 1, "dp-pb-creator");
      const seller = await openAccount(env, 2, "dp-pb-seller");
      const buyer = await openAccount(env, 3, "dp-pb-buyer");
      const col = await createCollection(env, creator, { price: 0n });
      await col.write.mint([1n, seller.id], { account: seller.w.account });
      const bad = await env.viem.deployContract("RevertingPayout");
      await setProtocolPayout(env, bad.address);
      const { failed, credited } = await payoutLogs(
        env,
        await env.vault.write.buy([await list(env, seller, col.address, 1n, parseEther("1")), buyer.id], { value: parseEther("1"), account: buyer.w.account }),
      );
      assert.deepEqual(failed, [{ kind: PAY_MARKET_FEE, to: getAddress(bad.address), amount: parseEther("0.01") }]);
      assert.deepEqual(credited[1], { accountId: seller.id, amount: parseEther("0.01"), reason: CREDIT_PAYOUT_FALLBACK });
      await checkAccounting(env);
    });

    it("a low gas limit cannot make a payout fail: the buy reverts or the payout succeeds", async () => {
      const env = await deploy();
      const creator = await openAccount(env, 1, "dp-g-creator");
      const seller = await openAccount(env, 2, "dp-g-seller");
      const buyer = await openAccount(env, 3, "dp-g-buyer");
      const col = await createCollection(env, creator, { price: 0n });
      // A heavy but honest smart wallet (~60k gas to accept ETH, under PAYOUT_GAS).
      const hungry = await env.viem.deployContract("GasHungryPayout", [150n]);
      await env.vault.write.setCollectionPayout([col.address, hungry.address], { account: creator.w.account });
      await col.write.mint([1n, seller.id], { account: seller.w.account });
      const listingId = await list(env, seller, col.address, 1n, parseEther("1"));
      let reverted = 0;
      for (let gas = 120_000n; gas <= 600_000n; gas += 4_000n) {
        let hash: Hex;
        try {
          hash = await env.vault.write.buy([listingId, buyer.id], { value: parseEther("1"), account: buyer.w.account, gas });
        } catch {
          reverted++;
          continue;
        }
        const r = await payoutLogs(env, hash);
        if (r.receipt.status !== "success") {
          reverted++;
          continue;
        }
        assert.deepEqual(r.failed, [], `payout failed with gas limit ${gas}`);
        assert.equal(r.ok[1]!.to, getAddress(hungry.address));
        assert.ok(reverted > 0, "low limits were tried");
        await checkAccounting(env);
        return;
      }
      assert.fail("no gas limit up to 600k bought the listing");
    });
  });

  describe("payout reentrancy", () => {
    it("a payout wallet re-entering the vault is refused and the payment completes once", async () => {
      const env = await deploy();
      const creator = await openAccount(env, 1, "dp-re-creator");
      const seller = await openAccount(env, 2, "dp-re-seller");
      const buyer = await openAccount(env, 3, "dp-re-buyer");
      const col = await createCollection(env, creator, { price: parseEther("0.1") });
      const hostile = await env.viem.deployContract("HostileReceiver");
      await env.vault.write.setCollectionPayout([col.address, hostile.address], { account: creator.w.account });
      await col.write.mint([2n, seller.id], { value: parseEther("0.2"), account: seller.w.account });
      const l1 = await list(env, seller, col.address, 1n, parseEther("1"));
      const l2 = await list(env, seller, col.address, 2n, parseEther("1"));

      // During the royalty payout of l1, try to buy l2 again with the royalty.
      await hostile.write.arm([env.vault.address, encodeFunctionData({ abi: env.vault.abi, functionName: "buy", args: [l2, buyer.id] })]);
      const before = await bal(env, hostile.address);
      const { ok, failed } = await payoutLogs(env, await env.vault.write.buy([l1, buyer.id], { value: parseEther("1"), account: buyer.w.account }));
      assert.equal(await hostile.read.reentered(), true);
      assert.equal(await hostile.read.reentrySucceeded(), false);
      assert.equal(((await hostile.read.reentryResult()) as Hex).slice(0, 10), REENTRANT);
      assert.deepEqual(failed, []);
      assert.equal(ok.length, 2);
      assert.equal((await bal(env, hostile.address)) - before, parseEther("0.05"));
      assert.equal(await env.vault.read.isListingValid([l2]), true);

      // During a mint payout, re-entering the vault (here depositETH) is refused; the mint completes.
      await hostile.write.arm([env.vault.address, encodeFunctionData({ abi: env.vault.abi, functionName: "depositETH", args: [buyer.id] })]);
      const { ok: mintOk } = await payoutLogs(env, await col.write.mint([1n, buyer.id], { value: parseEther("0.1"), account: buyer.w.account }));
      assert.equal(mintOk.length, 2, "outer mint paid out");
      assert.equal(await hostile.read.reentered(), true);
      assert.equal(await hostile.read.reentrySucceeded(), false);
      assert.equal(((await hostile.read.reentryResult()) as Hex).slice(0, 10), REENTRANT);
      assert.equal(await col.read.totalMinted(), 3n);

      // A payout re-entering setCollectionPayout is refused as well.
      await hostile.write.arm([env.vault.address, encodeFunctionData({ abi: env.vault.abi, functionName: "setCollectionPayout", args: [col.address, hostile.address] })]);
      await col.write.mint([1n, buyer.id], { value: parseEther("0.1"), account: buyer.w.account });
      assert.equal(((await hostile.read.reentryResult()) as Hex).slice(0, 10), REENTRANT);
      await checkAccounting(env);
    });
  });

  describe("collection payout wallet", () => {
    it("only the creator account's current cosigner can change it", async () => {
      const env = await deploy();
      const creator = await openAccount(env, 1, "dp-c-creator");
      const stranger = env.wallets[5]!;
      const col = await createCollection(env, creator);
      const { revertWithCustomError } = env.viem.assertions;
      const to = getAddress("0x0000000000000000000000000000000000000B0b");
      await revertWithCustomError(env.vault.write.setCollectionPayout([col.address, to], { account: stranger.account }), env.vault, "NotCosigner");
      await revertWithCustomError(env.vault.write.setCollectionPayout([col.address, "0x0000000000000000000000000000000000000000"], { account: creator.w.account }), env.vault, "ZeroAddress");
      await revertWithCustomError(env.vault.write.setCollectionPayout([col.address, env.vault.address], { account: creator.w.account }), env.vault, "ZeroAddress");
      await revertWithCustomError(env.vault.write.setCollectionPayout([stranger.account.address, to], { account: creator.w.account }), env.vault, "NotCollection");
      await env.viem.assertions.emitWithArgs(
        env.vault.write.setCollectionPayout([col.address, to], { account: creator.w.account }),
        env.vault,
        "CollectionPayoutChanged",
        [getAddress(col.address), to],
      );
      assert.equal(getAddress(await env.vault.read.collectionPayout([col.address])), to);

      // An LMS-signed cosigner change moves the right with it.
      const next = env.wallets[6]!;
      await exec(env, creator, OpType.SetCosigner, enc.address(next.account.address));
      await env.vault.write.acceptCosigner([creator.id], { account: next.account });
      await revertWithCustomError(env.vault.write.setCollectionPayout([col.address, creator.w.account.address], { account: creator.w.account }), env.vault, "NotCosigner");
      await env.vault.write.setCollectionPayout([col.address, next.account.address], { account: next.account });
      assert.equal(getAddress(await env.vault.read.collectionPayout([col.address])), getAddress(next.account.address));
    });
  });

  describe("protocol payout timelock", () => {
    it("needs the admin, waits 48 hours, is public while pending and can be cancelled", async () => {
      const env = await deploy();
      const { factory } = env;
      const stranger = env.wallets[7]!;
      const { revertWithCustomError } = env.viem.assertions;
      const to = getAddress("0x00000000000000000000000000000000000Ca5E1");
      assert.equal(getAddress(await factory.read.protocolPayout()), getAddress(PROTOCOL_PAYOUT));
      assert.equal(await factory.read.PAYOUT_DELAY(), 2n * DAY);

      await revertWithCustomError(factory.write.proposeProtocolPayout([to], { account: stranger.account }), factory, "NotAdmin");
      await revertWithCustomError(factory.write.proposeProtocolPayout(["0x0000000000000000000000000000000000000000"]), factory, "BadConfig");
      await revertWithCustomError(factory.write.proposeProtocolPayout([env.vault.address]), factory, "BadConfig");
      await revertWithCustomError(factory.write.executeProtocolPayout(), factory, "NotReady");
      await revertWithCustomError(factory.write.cancelProtocolPayout(), factory, "NotReady");

      await factory.write.proposeProtocolPayout([to]);
      const readyAt = await factory.read.protocolPayoutReadyAt();
      const now = (await env.publicClient.getBlock()).timestamp;
      assert.equal(readyAt, now + 2n * DAY);
      assert.equal(getAddress(await factory.read.pendingProtocolPayout()), to);
      // Fees still go to the current payout while the change is pending.
      assert.equal(getAddress(await factory.read.protocolPayout()), getAddress(PROTOCOL_PAYOUT));

      await env.networkHelpers.time.increaseTo(readyAt - 2n);
      await revertWithCustomError(factory.write.executeProtocolPayout(), factory, "NotReady");
      await revertWithCustomError(factory.write.executeProtocolPayout({ account: stranger.account }), factory, "NotAdmin");
      await revertWithCustomError(factory.write.cancelProtocolPayout({ account: stranger.account }), factory, "NotAdmin");

      // Cancel, then nothing can be executed.
      await env.viem.assertions.emitWithArgs(factory.write.cancelProtocolPayout(), factory, "ProtocolPayoutCancelled", [to]);
      await env.networkHelpers.time.increase(3n * DAY);
      await revertWithCustomError(factory.write.executeProtocolPayout(), factory, "NotReady");
      assert.equal(await factory.read.pendingProtocolPayout(), "0x0000000000000000000000000000000000000000");

      // A new proposal restarts the delay; a replacing proposal restarts it again.
      await factory.write.proposeProtocolPayout([to]);
      await env.networkHelpers.time.increase(DAY);
      const to2 = getAddress("0x00000000000000000000000000000000000Ca5E2");
      await factory.write.proposeProtocolPayout([to2]);
      await env.networkHelpers.time.increase(DAY + 60n);
      await revertWithCustomError(factory.write.executeProtocolPayout(), factory, "NotReady");
      await env.networkHelpers.time.increase(DAY);
      await env.viem.assertions.emitWithArgs(factory.write.executeProtocolPayout(), factory, "ProtocolPayoutChanged", [getAddress(PROTOCOL_PAYOUT), to2]);
      assert.equal(getAddress(await factory.read.protocolPayout()), to2);
      assert.equal(await factory.read.protocolPayoutReadyAt(), 0n);
      await revertWithCustomError(factory.write.executeProtocolPayout(), factory, "NotReady");

      // New fees go to the new wallet.
      const creator = await openAccount(env, 1, "dp-t-creator");
      const buyer = await openAccount(env, 2, "dp-t-buyer");
      const col = await createCollection(env, creator);
      await col.write.mint([1n, buyer.id], { value: parseEther("0.1"), account: buyer.w.account });
      assert.equal(await bal(env, to2), (parseEther("0.1") * 250n) / 10_000n);
    });

    it("a stolen admin key that moves the admin role cannot lock in a redirect: the payout wallet vetoes", async () => {
      // Regression for the former PoC test/poc/PayoutTimelockAdminLockout.ts.
      const payoutWallet = (await deploy()).wallets[6]!;
      const env = await deploy({ protocolPayout: payoutWallet.account.address });
      const { factory } = env;
      const { revertWithCustomError } = env.viem.assertions;
      const owner = env.deployer; // admin key, also held by the thief
      const thiefFresh = env.wallets[8]!;
      const thiefPayout = getAddress("0x000000000000000000000000000000000000bAd1");
      const ZERO = "0x0000000000000000000000000000000000000000";

      // Thief proposes with the stolen key, then moves the admin role away.
      await factory.write.proposeProtocolPayout([thiefPayout], { account: owner.account });
      await factory.write.transferAdmin([thiefFresh.account.address], { account: owner.account });
      // Accepting the admin role clears the pending change.
      await env.viem.assertions.emitWithArgs(factory.write.acceptAdmin({ account: thiefFresh.account }), factory, "ProtocolPayoutCancelled", [thiefPayout]);
      assert.equal(await factory.read.pendingProtocolPayout(), ZERO);
      assert.equal(await factory.read.protocolPayoutReadyAt(), 0n);

      // The new admin proposes again; the old key is locked out, but the payout wallet vetoes.
      await factory.write.proposeProtocolPayout([thiefPayout], { account: thiefFresh.account });
      await revertWithCustomError(factory.write.cancelProtocolPayout({ account: owner.account }), factory, "NotAdmin");
      await env.viem.assertions.emitWithArgs(
        factory.write.cancelProtocolPayout({ account: payoutWallet.account }),
        factory,
        "ProtocolPayoutCancelled",
        [thiefPayout],
      );
      await env.networkHelpers.time.increase(2n * DAY);
      await revertWithCustomError(factory.write.executeProtocolPayout({ account: thiefFresh.account }), factory, "NotReady");
      assert.equal(getAddress(await factory.read.protocolPayout()), getAddress(payoutWallet.account.address));
      // The payout wallet can only cancel, not propose or execute.
      await revertWithCustomError(factory.write.proposeProtocolPayout([thiefPayout], { account: payoutWallet.account }), factory, "NotAdmin");
    });

    it("the factory refuses a zero protocol payout at deploy", async () => {
      const env = await deploy();
      await assert.rejects(
        env.viem.deployContract("QwaddleFactory", [env.vault.address, env.renderer.address, "0x0000000000000000000000000000000000000000"]),
      );
    });
  });

  it("house account 1 still holds NFTs and can buy from the floor, but earns nothing", async () => {
    const env = await deploy();
    const seller = await openAccount(env, 2, "dp-h-seller");
    const col = await createCollection(env, seller, { price: 0n });
    await col.write.mint([1n, seller.id], { account: seller.w.account });
    const listingId = await list(env, seller, col.address, 1n, parseEther("0.5"));
    // The deployer (cosigner of account 1 here) buys into account 1.
    await env.vault.write.buy([listingId, 1n], { value: parseEther("0.5") });
    assert.equal(await env.vault.read.ownerAccount([col.address, 1n]), 1n);
    // Account 1 can list it with its LMS key like any account.
    const data = enc.list(col.address, 1n, parseEther("1"));
    const sig = signOp(env.treasury, env.vault.address, 1n, 0n, 0, OpType.List, data);
    const r = await env.publicClient.waitForTransactionReceipt({ hash: await env.vault.write.execute([1n, OpType.List, data, DL, sig]) });
    assert.equal(opError(env.vault.abi, r), null);
    await checkAccounting(env);
  });
});
