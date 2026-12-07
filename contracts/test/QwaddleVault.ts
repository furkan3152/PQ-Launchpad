import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseEther, toHex, type Hex } from "viem";
import { KeyPurpose, OpType } from "@qwaddle/pq-signer";

import { ACCOUNT_CAP, DAY, DL, PROTOCOL_PAYOUT, deploy, enc, key, keyPop, openPop, openPops, opError, pubHex, signOp } from "../testkit/qwaddle.js";

type Env = Awaited<ReturnType<typeof deploy>>;

/** Opens an account for wallet `w` with fresh keys named after `label`. */
async function openAccount(env: Env, wIndex: number, label: string) {
  const w = env.wallets[wIndex]!;
  const main = key(label);
  const rec = key(label, KeyPurpose.Recovery);
  const v = env.vault.address;
  await env.vault.write.openAccount([pubHex(main), pubHex(rec), ...openPops(main, rec, v, w.account.address)], {
    account: w.account,
  });
  const id = await env.vault.read.accountCount();
  return { id, w, main, rec, epoch: 0n, leaf: 1 };
}

type Acct = Awaited<ReturnType<typeof openAccount>>;

/**
 * Signs with the account's next leaf and sends execute() from its cosigner. Returns the
 * error the op body reverted with (the leaf is spent either way), or null on success.
 */
async function tryExec(env: Env, a: Acct, op: OpType, data: Hex, opts: { leaf?: number; from?: Acct["w"] } = {}) {
  const leaf = opts.leaf ?? a.leaf;
  const sig = signOp(a.main, env.vault.address, a.id, a.epoch, leaf, op, data);
  const hash = await env.vault.write.execute([a.id, op, data, DL, sig], { account: (opts.from ?? a.w).account });
  const receipt = await env.publicClient.waitForTransactionReceipt({ hash });
  a.leaf = leaf + 1;
  return opError(env.vault.abi, receipt);
}

/** Like tryExec, but fails the test when the op body reverted. */
async function exec(env: Env, a: Acct, op: OpType, data: Hex, opts: { leaf?: number; from?: Acct["w"] } = {}) {
  const err = await tryExec(env, a, op, data, opts);
  assert.equal(err, null, `op ${op} failed: ${err}`);
}

async function createCollection(env: Env, creator: Acct, overrides: Partial<Record<string, unknown>> = {}) {
  const cfg = {
    name: "Qwaddle Genesis",
    symbol: "QWG",
    description: "Test collection",
    baseURI: "ipfs://genesis/",
    maxSupply: 100n,
    price: parseEther("0.1"),
    maxPerWallet: 10n,
    startTime: 0n,
    endTime: 0n,
    royaltyBps: 500,
    creatorAccountId: creator.id,
    ...overrides,
  };
  await env.factory.write.createCollection([cfg as never], { account: creator.w.account });
  const [addr] = await env.factory.read.collections([(await env.factory.read.collectionCount()) - 1n, 1n]);
  return env.viem.getContractAt("QwaddleCollection", addr!);
}

async function checkAccounting(env: Env) {
  const total = await env.vault.read.totalBalances();
  const n = await env.vault.read.accountCount();
  let sum = 0n;
  for (let i = 1n; i <= n; i++) sum += (await env.vault.read.getAccount([i])).balance;
  assert.equal(sum, total, "sum of balances == totalBalances");
  assert.equal(await env.publicClient.getBalance({ address: env.vault.address }), total, "ETH held == totalBalances");
}

describe("QwaddleVault", () => {
  describe("accounts", () => {
    it("opens an account with proofs of possession and consumes leaf 0", async () => {
      const env = await deploy();
      const a = await openAccount(env, 1, "alice");
      const acct = await env.vault.read.getAccount([a.id]);
      assert.equal(a.id, 2n); // 1 = treasury
      assert.equal(acct.cosigner.toLowerCase(), a.w.account.address.toLowerCase());
      assert.equal(acct.nextLeaf, 1);
      assert.equal(acct.recoveryNextLeaf, 1);
      assert.deepEqual(await env.vault.read.accountsOf([a.w.account.address]), [a.id]);
    });

    it("refuses reused keys, foreign proofs and non-zero PoP leaves", async () => {
      const env = await deploy();
      const a = await openAccount(env, 1, "alice");
      const v = env.vault.address;
      const bob = env.wallets[2]!;
      const { revertWithCustomError } = env.viem.assertions;

      // Same keys cannot back a second account (they would share one-time leaves).
      const bobRec = key("bob", KeyPurpose.Recovery);
      await revertWithCustomError(
        env.vault.write.openAccount([pubHex(a.main), pubHex(bobRec), ...openPops(a.main, bobRec, v, bob.account.address)], {
          account: bob.account,
        }),
        env.vault,
        "KeyAlreadyUsed",
      );
      // A PoP made for alice's wallet cannot be replayed by bob.
      const m = key("bob");
      const r = key("bob", KeyPurpose.Recovery);
      await revertWithCustomError(
        env.vault.write.openAccount(
          [pubHex(m), pubHex(r), openPop(m, m, r, v, a.w.account.address), openPop(r, m, r, v, bob.account.address)],
          { account: bob.account },
        ),
        env.vault,
        "BadSignature",
      );
      // Main and recovery must be different keys.
      await revertWithCustomError(
        env.vault.write.openAccount([pubHex(m), pubHex(m), ...openPops(m, m, v, bob.account.address)], {
          account: bob.account,
        }),
        env.vault,
        "KeyAlreadyUsed",
      );
      // PoP must use leaf 0.
      const { openPopDigest } = await import("@qwaddle/pq-signer");
      const leaf1 = toHex(
        m.sign(1, openPopDigest({ chainId: 31337n, vault: v, mainPub: m.publicKey(), recoveryPub: r.publicKey(), cosigner: bob.account.address })),
      );
      await revertWithCustomError(
        env.vault.write.openAccount([pubHex(m), pubHex(r), leaf1, openPop(r, m, r, v, bob.account.address)], { account: bob.account }),
        env.vault,
        "BadLeaf",
      );
      // The original proofs still work: nothing was consumed by the failed attempts.
      await env.vault.write.openAccount([pubHex(m), pubHex(r), ...openPops(m, r, v, bob.account.address)], {
        account: bob.account,
      });
    });
  });

  describe("ETH balance", () => {
    it("deposits and withdraws only with LMS signature + cosigner", async () => {
      const env = await deploy();
      const a = await openAccount(env, 1, "alice");
      const mallory = env.wallets[3]!;
      const { revertWithCustomError } = env.viem.assertions;
      await env.vault.write.depositETH([a.id], { value: parseEther("2"), account: mallory.account });

      const data = enc.withdraw(mallory.account.address, parseEther("1"));
      const sig = signOp(a.main, env.vault.address, a.id, 0n, 1, OpType.WithdrawEth, data);
      // Valid LMS signature but wrong sender.
      await revertWithCustomError(
        env.vault.write.execute([a.id, OpType.WithdrawEth, data, DL, sig], { account: mallory.account }),
        env.vault,
        "NotCosigner",
      );
      // Right sender, signature for different opData.
      const other = enc.withdraw(a.w.account.address, parseEther("2"));
      await revertWithCustomError(
        env.vault.write.execute([a.id, OpType.WithdrawEth, other, DL, sig], { account: a.w.account }),
        env.vault,
        "BadSignature",
      );
      // Right sender, signature for a different op type.
      await revertWithCustomError(
        env.vault.write.execute([a.id, OpType.UnvaultNft, data, DL, sig], { account: a.w.account }),
        env.vault,
        "BadSignature",
      );

      const before = await env.publicClient.getBalance({ address: mallory.account.address });
      await env.vault.write.execute([a.id, OpType.WithdrawEth, data, DL, sig], { account: a.w.account });
      const after = await env.publicClient.getBalance({ address: mallory.account.address });
      assert.equal(after - before, parseEther("1"));
      assert.equal((await env.vault.read.getAccount([a.id])).balance, parseEther("1"));

      // Replay of the same signature is refused.
      await revertWithCustomError(
        env.vault.write.execute([a.id, OpType.WithdrawEth, data, DL, sig], { account: a.w.account }),
        env.vault,
        "BadLeaf",
      );
      // Overdraw is refused; the leaf is spent anyway.
      a.leaf = 2;
      const tooMuch = enc.withdraw(a.w.account.address, parseEther("1.5"));
      assert.equal(await tryExec(env, a, OpType.WithdrawEth, tooMuch), "InsufficientBalance");
      assert.equal((await env.vault.read.getAccount([a.id])).nextLeaf, 3);
      assert.equal((await env.vault.read.getAccount([a.id])).balance, parseEther("1"));
      await checkAccounting(env);
    });

    it("allows skipping leaves forward but never backward", async () => {
      const env = await deploy();
      const a = await openAccount(env, 1, "alice");
      const { revertWithCustomError } = env.viem.assertions;
      await env.vault.write.depositETH([a.id], { value: parseEther("1") });
      const d = enc.withdraw(a.w.account.address, 1n);
      await exec(env, a, OpType.WithdrawEth, d, { leaf: 40 });
      assert.equal((await env.vault.read.getAccount([a.id])).nextLeaf, 41);
      const old = signOp(a.main, env.vault.address, a.id, 0n, 39, OpType.WithdrawEth, d);
      await revertWithCustomError(
        env.vault.write.execute([a.id, OpType.WithdrawEth, d, DL, old], { account: a.w.account }),
        env.vault,
        "BadLeaf",
      );
      await exec(env, a, OpType.WithdrawEth, d, { leaf: 1023 });
      const after = signOp(a.main, env.vault.address, a.id, 0n, 1023, OpType.WithdrawEth, enc.withdraw(a.w.account.address, 2n));
      await revertWithCustomError(
        env.vault.write.execute([a.id, OpType.WithdrawEth, enc.withdraw(a.w.account.address, 2n), DL, after], {
          account: a.w.account,
        }),
        env.vault,
        "BadLeaf",
      );
    });

    it("enforces the per-account balance cap", async () => {
      const env = await deploy();
      const a = await openAccount(env, 1, "alice");
      await env.vault.write.depositETH([a.id], { value: ACCOUNT_CAP });
      await env.viem.assertions.revertWithCustomError(
        env.vault.write.depositETH([a.id], { value: 1n }),
        env.vault,
        "CapExceeded",
      );
    });

    it("blocks re-entrancy from a withdrawal recipient", async () => {
      const env = await deploy();
      const a = await openAccount(env, 1, "alice");
      const re = await env.viem.deployContract("Reenterer");
      await env.vault.write.depositETH([a.id], { value: parseEther("1") });
      const { encodeFunctionData } = await import("viem");
      await re.write.arm([env.vault.address, encodeFunctionData({ abi: env.vault.abi, functionName: "depositETH", args: [a.id] })]);
      await exec(env, a, OpType.WithdrawEth, enc.withdraw(re.address, parseEther("0.5")));
      assert.equal(await re.read.reentered(), true);
      assert.equal(await re.read.reentrySucceeded(), false);
      await checkAccounting(env);
    });
  });

  describe("launchpad and marketplace", () => {
    it("mints into the buyer's PQ account and pays the creator's wallet and the protocol directly", async () => {
      const env = await deploy();
      const creator = await openAccount(env, 1, "creator");
      const buyer = await openAccount(env, 2, "buyer");
      const col = await createCollection(env, creator);
      const bal = (a: `0x${string}`) => env.publicClient.getBalance({ address: a });
      const creatorBefore = await bal(creator.w.account.address);
      await col.write.mint([3n, buyer.id], { value: parseEther("0.3"), account: buyer.w.account });

      for (const id of [1n, 2n, 3n]) {
        assert.equal((await col.read.ownerOf([id])).toLowerCase(), env.vault.address.toLowerCase());
        assert.equal(await env.vault.read.ownerAccount([col.address, id]), buyer.id);
      }
      assert.equal((await env.vault.read.holdingsOf([buyer.id])).length, 3);
      const fee = (parseEther("0.3") * 250n) / 10_000n;
      // Nothing is credited inside the vault: revenue left in the mint transaction.
      assert.equal((await env.vault.read.getAccount([1n])).balance, 0n);
      assert.equal((await env.vault.read.getAccount([creator.id])).balance, 0n);
      assert.equal(await bal(PROTOCOL_PAYOUT), fee);
      assert.equal((await bal(creator.w.account.address)) - creatorBefore, parseEther("0.3") - fee);
      assert.equal(await bal(env.vault.address), 0n);
      await checkAccounting(env);
    });

    it("only lets the account's cosigner create collections in its name", async () => {
      const env = await deploy();
      const creator = await openAccount(env, 1, "creator");
      await env.viem.assertions.revertWithCustomError(
        env.factory.write.createCollection(
          [
            {
              name: "Fake",
              symbol: "F",
              description: "",
              baseURI: "",
              maxSupply: 1n,
              price: 0n,
              maxPerWallet: 1n,
              startTime: 0n,
              endTime: 0n,
              royaltyBps: 0,
              creatorAccountId: creator.id,
            },
          ],
          { account: env.wallets[3]!.account },
        ),
        env.factory,
        "NotCreator",
      );
    });

    it("enforces price, supply and wallet limits", async () => {
      const env = await deploy();
      const creator = await openAccount(env, 1, "creator");
      const buyer = await openAccount(env, 2, "buyer");
      const col = await createCollection(env, creator, { maxSupply: 4n, maxPerWallet: 3n });
      const { revertWithCustomError } = env.viem.assertions;
      await revertWithCustomError(col.write.mint([1n, buyer.id], { value: 1n }), col, "WrongPayment");
      await revertWithCustomError(
        col.write.mint([4n, buyer.id], { value: parseEther("0.4"), account: buyer.w.account }),
        col,
        "WalletLimit",
      );
      await col.write.mint([3n, buyer.id], { value: parseEther("0.3"), account: buyer.w.account });
      await revertWithCustomError(col.write.mint([2n, buyer.id], { value: parseEther("0.2") }), col, "SoldOut");
      await revertWithCustomError(
        col.write.mint([1n, 999n], { value: parseEther("0.1") }),
        env.vault,
        "NoAccount",
      );
    });

    it("lists, sells with fee + royalty, and moves the NFT between PQ accounts", async () => {
      const env = await deploy();
      const creator = await openAccount(env, 1, "creator");
      const seller = await openAccount(env, 2, "seller");
      const buyer = await openAccount(env, 3, "buyer");
      const col = await createCollection(env, creator, { price: 0n });
      await col.write.mint([1n, seller.id], { account: seller.w.account });
      const { revertWithCustomError } = env.viem.assertions;

      // Only the holder can list.
      const listData = enc.list(col.address, 1n, parseEther("1"));
      assert.equal(await tryExec(env, buyer, OpType.List, listData), "NotHolder");
      await exec(env, seller, OpType.List, listData);
      const listingId = await env.vault.read.listingCount();
      await revertWithCustomError(
        env.vault.write.buy([listingId, buyer.id], { value: parseEther("0.9"), account: buyer.w.account }),
        env.vault,
        "WrongPrice",
      );
      const creatorBefore = await env.publicClient.getBalance({ address: creator.w.account.address });
      await env.vault.write.buy([listingId, buyer.id], { value: parseEther("1"), account: buyer.w.account });

      assert.equal(await env.vault.read.ownerAccount([col.address, 1n]), buyer.id);
      const fee = parseEther("0.01");
      const royalty = parseEther("0.05");
      // Fee and royalty are paid out directly; only the seller's proceeds stay in the vault.
      assert.equal((await env.vault.read.getAccount([1n])).balance, 0n);
      assert.equal((await env.vault.read.getAccount([creator.id])).balance, 0n);
      assert.equal(await env.publicClient.getBalance({ address: PROTOCOL_PAYOUT }), fee);
      assert.equal((await env.publicClient.getBalance({ address: creator.w.account.address })) - creatorBefore, royalty);
      assert.equal((await env.vault.read.getAccount([seller.id])).balance, parseEther("1") - fee - royalty);
      await revertWithCustomError(
        env.vault.write.buy([listingId, buyer.id], { value: parseEther("1") }),
        env.vault,
        "ListingInactive",
      );
      await checkAccounting(env);
    });

    it("closes a listing when the NFT moves and lets the seller cancel", async () => {
      const env = await deploy();
      const creator = await openAccount(env, 1, "creator");
      const seller = await openAccount(env, 2, "seller");
      const col = await createCollection(env, creator, { price: 0n });
      await col.write.mint([2n, seller.id], { account: seller.w.account });
      await exec(env, seller, OpType.List, enc.list(col.address, 1n, 5n));
      const first = await env.vault.read.listingCount();
      await exec(env, seller, OpType.TransferNft, enc.transfer(col.address, 1n, creator.id));
      assert.equal(await env.vault.read.isListingValid([first]), false);

      await exec(env, seller, OpType.List, enc.list(col.address, 2n, 5n));
      const second = await env.vault.read.listingCount();
      await exec(env, seller, OpType.Cancel, enc.uint(second));
      assert.equal(await env.vault.read.isListingValid([second]), false);
    });

    it("unvaults to a normal ERC-721, marks it, and accepts it back", async () => {
      const env = await deploy();
      const creator = await openAccount(env, 1, "creator");
      const holder = await openAccount(env, 2, "holder");
      const col = await createCollection(env, creator, { price: 0n });
      await col.write.mint([1n, holder.id], { account: holder.w.account });
      assert.equal(await col.read.everLeft([1n]), false);

      const to = holder.w.account.address;
      await exec(env, holder, OpType.UnvaultNft, enc.nft(col.address, 1n, to));
      assert.equal((await col.read.ownerOf([1n])).toLowerCase(), to.toLowerCase());
      assert.equal(await col.read.everLeft([1n]), true);
      assert.equal(await env.vault.read.ownerAccount([col.address, 1n]), 0n);
      assert.equal((await env.vault.read.holdingsOf([holder.id])).length, 0);

      // A third party cannot pull the token in through the owner's approval.
      await col.write.setApprovalForAll([env.vault.address, true], { account: holder.w.account });
      await assert.rejects(
        env.vault.write.depositNFT([col.address, 1n, creator.id], { account: env.wallets[4]!.account }),
      );
      assert.equal((await col.read.ownerOf([1n])).toLowerCase(), to.toLowerCase());

      await env.vault.write.depositNFT([col.address, 1n, holder.id], { account: holder.w.account });
      assert.equal(await env.vault.read.ownerAccount([col.address, 1n]), holder.id);
      assert.equal(await col.read.everLeft([1n]), true);
    });
  });

  describe("key management", () => {
    it("rotates to a new key; the old key stops working", async () => {
      const env = await deploy();
      const a = await openAccount(env, 1, "alice");
      await env.vault.write.depositETH([a.id], { value: parseEther("1") });
      const next = key("alice", KeyPurpose.Main, 1n);
      await exec(env, a, OpType.RotateKey, enc.rotate(pubHex(next), keyPop(next, env.vault.address, a.id, OpType.RotateKey)));
      const acct = await env.vault.read.getAccount([a.id]);
      assert.equal(acct.keyEpoch, 1);
      assert.equal(acct.nextLeaf, 1);

      const d = enc.withdraw(a.w.account.address, 1n);
      await env.viem.assertions.revertWithCustomError(
        env.vault.write.execute([a.id, OpType.WithdrawEth, d, DL, signOp(a.main, env.vault.address, a.id, 1n, 5, OpType.WithdrawEth, d)], {
          account: a.w.account,
        }),
        env.vault,
        "BadSignature",
      );
      a.main = next;
      a.epoch = 1n;
      a.leaf = 1;
      await exec(env, a, OpType.WithdrawEth, d);
    });

    it("moves the account to a new cosigner wallet once that wallet accepts", async () => {
      const env = await deploy();
      const a = await openAccount(env, 1, "alice");
      const newWallet = env.wallets[5]!;
      const { revertWithCustomError } = env.viem.assertions;
      await exec(env, a, OpType.SetCosigner, enc.address(newWallet.account.address));
      // Proposed only: the old wallet is still the cosigner and nobody else can accept.
      assert.equal((await env.vault.read.cosignerOf([a.id])).toLowerCase(), a.w.account.address.toLowerCase());
      await revertWithCustomError(env.vault.write.acceptCosigner([a.id], { account: env.wallets[6]!.account }), env.vault, "NotCosigner");
      await env.vault.write.acceptCosigner([a.id], { account: newWallet.account });
      assert.equal((await env.vault.read.cosignerOf([a.id])).toLowerCase(), newWallet.account.address.toLowerCase());
      await env.vault.write.depositETH([a.id], { value: 10n });
      const d = enc.withdraw(newWallet.account.address, 10n);
      await revertWithCustomError(
        env.vault.write.execute([a.id, OpType.WithdrawEth, d, DL, signOp(a.main, env.vault.address, a.id, 0n, a.leaf, OpType.WithdrawEth, d)], {
          account: a.w.account,
        }),
        env.vault,
        "NotCosigner",
      );
      await exec(env, a, OpType.WithdrawEth, d, { from: newWallet });
    });

    it("kills open listings when the key or the cosigner wallet changes", async () => {
      const env = await deploy();
      const creator = await openAccount(env, 1, "creator");
      const a = await openAccount(env, 2, "alice");
      const col = await createCollection(env, creator, { price: 0n });
      await col.write.mint([2n, a.id], { account: a.w.account });

      await exec(env, a, OpType.List, enc.list(col.address, 1n, 1n));
      const first = await env.vault.read.listingCount();
      const next = key("alice", KeyPurpose.Main, 1n);
      await exec(env, a, OpType.RotateKey, enc.rotate(pubHex(next), keyPop(next, env.vault.address, a.id, OpType.RotateKey)));
      assert.equal(await env.vault.read.isListingValid([first]), false);
      await env.viem.assertions.revertWithCustomError(
        env.vault.write.buy([first, creator.id], { value: 1n, account: creator.w.account }),
        env.vault,
        "ListingInactive",
      );

      a.main = next;
      a.epoch = 1n;
      a.leaf = 1;
      await exec(env, a, OpType.List, enc.list(col.address, 2n, 1n));
      const second = await env.vault.read.listingCount();
      assert.equal(await env.vault.read.isListingValid([second]), true);
      await exec(env, a, OpType.SetCosigner, enc.address(env.wallets[5]!.account.address));
      assert.equal(await env.vault.read.isListingValid([second]), true, "a proposal alone changes nothing");
      await env.vault.write.acceptCosigner([a.id], { account: env.wallets[5]!.account });
      assert.equal(await env.vault.read.isListingValid([second]), false);
    });

    it("recovers after the delay when the wallet is lost, and kills old listings", async () => {
      const env = await deploy();
      const creator = await openAccount(env, 1, "creator");
      const a = await openAccount(env, 2, "alice");
      const col = await createCollection(env, creator, { price: 0n });
      await col.write.mint([1n, a.id], { account: a.w.account });
      await exec(env, a, OpType.List, enc.list(col.address, 1n, 1n));
      const listingId = await env.vault.read.listingCount();

      const newWallet = env.wallets[6]!;
      const newMain = key("alice-recovered");
      const newPub = pubHex(newMain);
      const data = enc.recovery(newWallet.account.address, newPub);
      const recSig = signOp(a.rec, env.vault.address, a.id, 0n, 1, OpType.StartRecovery, data);
      const popSig = keyPop(newMain, env.vault.address, a.id, OpType.StartRecovery);
      // Anyone may submit it (the original wallet is lost).
      await env.vault.write.startRecovery([a.id, newWallet.account.address, newPub, popSig, DL, recSig], {
        account: env.wallets[7]!.account,
      });
      const { revertWithCustomError } = env.viem.assertions;
      await revertWithCustomError(
        env.vault.write.finalizeRecovery([a.id], { account: newWallet.account }),
        env.vault,
        "RecoveryNotReady",
      );
      // The recovery signature cannot be replayed (its key proof is already registered, too).
      await assert.rejects(env.vault.write.startRecovery([a.id, newWallet.account.address, newPub, popSig, DL, recSig]));
      await env.networkHelpers.time.increase(Number(DAY));
      // Only the new cosigner can finalize: that is its consent.
      await revertWithCustomError(env.vault.write.finalizeRecovery([a.id], { account: env.wallets[7]!.account }), env.vault, "NotCosigner");
      await env.vault.write.finalizeRecovery([a.id], { account: newWallet.account });

      const acct = await env.vault.read.getAccount([a.id]);
      assert.equal(acct.cosigner.toLowerCase(), newWallet.account.address.toLowerCase());
      assert.equal(acct.keyEpoch, 1);
      assert.equal(await env.vault.read.isListingValid([listingId]), false);

      const recovered = { ...a, w: newWallet, main: newMain, epoch: 1n, leaf: 1 };
      await exec(env, recovered, OpType.UnvaultNft, enc.nft(col.address, 1n, newWallet.account.address));
      assert.equal((await col.read.ownerOf([1n])).toLowerCase(), newWallet.account.address.toLowerCase());
    });

    it("lets the main key cancel a recovery started by a stolen recovery key", async () => {
      const env = await deploy();
      const a = await openAccount(env, 1, "alice");
      const thief = env.wallets[8]!;
      const thiefKey = key("thief");
      const data = enc.recovery(thief.account.address, pubHex(thiefKey));
      await env.vault.write.startRecovery(
        [
          a.id,
          thief.account.address,
          pubHex(thiefKey),
          keyPop(thiefKey, env.vault.address, a.id, OpType.StartRecovery),
          DL,
          signOp(a.rec, env.vault.address, a.id, 0n, 1, OpType.StartRecovery, data),
        ],
        { account: thief.account },
      );
      await exec(env, a, OpType.CancelRecovery, "0x");
      await env.networkHelpers.time.increase(Number(DAY) * 2);
      await env.viem.assertions.revertWithCustomError(
        env.vault.write.finalizeRecovery([a.id], { account: thief.account }),
        env.vault,
        "NoRecovery",
      );
      assert.equal(
        (await env.vault.read.getAccount([a.id])).cosigner.toLowerCase(),
        a.w.account.address.toLowerCase(),
      );
    });
  });

  it("matches the TypeScript digest exactly", async () => {
    const env = await deploy();
    const { opDigest } = await import("@qwaddle/pq-signer");
    const data = enc.withdraw(env.wallets[1]!.account.address, 123n);
    const onchain = await env.vault.read.opDigest([7n, 3, 42, OpType.WithdrawEth, 1_900_000_000n, data]);
    const offchain = opDigest({
      chainId: 31337n,
      vault: env.vault.address,
      accountId: 7n,
      keyEpoch: 3n,
      leaf: 42,
      opType: OpType.WithdrawEth,
      deadline: 1_900_000_000n,
      opData: Buffer.from(data.slice(2), "hex"),
    });
    assert.equal(onchain, `0x${Buffer.from(offchain).toString("hex")}`);

    const { keyPopDigest, openPopDigest } = await import("@qwaddle/pq-signer");
    const m = key("digest-main");
    const r = key("digest-rec", KeyPurpose.Recovery);
    const cos = env.wallets[1]!.account.address;
    assert.equal(
      await env.vault.read.openPopDigest([pubHex(m), pubHex(r), cos]),
      toHex(openPopDigest({ chainId: 31337n, vault: env.vault.address, mainPub: m.publicKey(), recoveryPub: r.publicKey(), cosigner: cos })),
    );
    assert.equal(
      await env.vault.read.keyPopDigest([9n, OpType.RotateRecovery, pubHex(m)]),
      toHex(keyPopDigest({ chainId: 31337n, vault: env.vault.address, accountId: 9n, opType: OpType.RotateRecovery, pub: m.publicKey() })),
    );
  });
});
