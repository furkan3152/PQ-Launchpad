/**
 * Regression tests for issues found in the security review. Each test reproduces the attack
 * and checks the fixed behaviour.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import {
  encodeFunctionData,
  parseEther,
  parseEventLogs,
  toFunctionSelector,
  toHex,
  type Abi,
  type Hex,
} from "viem";
import { KeyPurpose, LmsPrivateKey, OpType, QWADDLE_LMOTS, QWADDLE_LMS, buildTree } from "@qwaddle/pq-signer";

import {
  CHAIN_ID,
  DAY,
  DL,
  deploy,
  deployStack,
  enc,
  key,
  keyPop,
  opError,
  openPop,
  openPops,
  pubHex,
  signOp,
  treasuryKey,
} from "../testkit/qwaddle.js";

type Env = Awaited<ReturnType<typeof deploy>>;
type Acct = Awaited<ReturnType<typeof open>>;

async function open(env: Env, wi: number, label: string, main = key(label)) {
  const w = env.wallets[wi]!;
  const rec = key(label, KeyPurpose.Recovery);
  await env.vault.write.openAccount(
    [pubHex(main), pubHex(rec), ...openPops(main, rec, env.vault.address, w.account.address)],
    { account: w.account },
  );
  return { id: await env.vault.read.accountCount(), w, main, rec };
}

/** Sends an execute() signed at the account's current leaf; returns the OpFailed error name or null. */
async function exec(env: Env, a: Acct, op: OpType, data: Hex, o: { from?: Env["wallets"][number]; deadline?: bigint } = {}) {
  const acct = await env.vault.read.getAccount([a.id]);
  const sig = signOp(a.main, env.vault.address, a.id, BigInt(acct.keyEpoch), Number(acct.nextLeaf), op, data, o.deadline ?? DL);
  const hash = await env.vault.write.execute([a.id, op, data, o.deadline ?? DL, sig], { account: (o.from ?? a.w).account });
  return opError(env.vault.abi, await env.publicClient.waitForTransactionReceipt({ hash }));
}

async function rejectsWith(p: Promise<unknown>, name: string) {
  await assert.rejects(p, (e: Error) => {
    assert.match(String(e.message), new RegExp(`\\b${name}\\b`));
    return true;
  });
}

async function collection(env: Env, creator: Acct, o: { price?: bigint; maxPerWallet?: bigint; maxSupply?: bigint; baseURI?: string } = {}) {
  await env.factory.write.createCollection(
    [
      {
        name: "Test",
        symbol: "TST",
        description: "",
        baseURI: o.baseURI ?? "ipfs://t/",
        maxSupply: o.maxSupply ?? 10_000n,
        price: o.price ?? 0n,
        maxPerWallet: o.maxPerWallet ?? 10_000n,
        startTime: 0n,
        endTime: 0n,
        royaltyBps: 0,
        creatorAccountId: creator.id,
      },
    ],
    { account: creator.w.account },
  );
  const [addr] = await env.factory.read.collections([(await env.factory.read.collectionCount()) - 1n, 1n]);
  return env.viem.getContractAt("QwaddleCollection", addr!);
}

const layer = (c: number) => {
  const out: number[] = [];
  for (let i = 0; i < 1024; i += 255) out.push(Math.min(255, 1024 - i), c);
  return toHex(Uint8Array.from(out));
};

async function sealTraits(col: Awaited<ReturnType<typeof collection>>, as: { account: unknown }) {
  await col.write.setPalette(["0x0a0e241c2b5e"], as as never);
  await col.write.addCategory(["Background"], as as never);
  await col.write.addTraits([0n, ["Plain", "Gold"], [49, 1], [layer(1), layer(2)]], as as never);
  await col.write.seal(as as never);
}

const ZERO = `0x${"0".repeat(64)}` as Hex;

async function revealedEvents(env: Env, col: { abi: Abi }, hash: Hex) {
  const r = await env.publicClient.waitForTransactionReceipt({ hash });
  return parseEventLogs({ abi: col.abi, eventName: "Revealed", logs: r.logs }) as unknown as {
    args: { batch: bigint; firstId: bigint; sourceBlock: bigint };
  }[];
}

describe("Security regressions", () => {
  describe("leaf use", () => {
    it("a leaf whose op reverted is spent, so a second message on it is refused", async () => {
      const env = await deploy();
      const a = await open(env, 1, "reg-leaf");
      await env.vault.write.depositETH([a.id], { account: a.w.account, value: parseEther("1") });
      const v = env.vault.address;

      const tooMuch = enc.withdraw(a.w.account.address, parseEther("2"));
      assert.equal(await exec(env, a, OpType.WithdrawEth, tooMuch), "InsufficientBalance");
      assert.equal((await env.vault.read.getAccount([a.id])).nextLeaf, 2);

      const other = enc.withdraw(a.w.account.address, parseEther("0.5"));
      const sig = signOp(a.main, v, a.id, 0n, 1, OpType.WithdrawEth, other);
      await rejectsWith(env.vault.write.execute([a.id, OpType.WithdrawEth, other, DL, sig], { account: a.w.account }), "BadLeaf");
    });

    it("with too little gas the whole call reverts and the leaf stays unused", async () => {
      const env = await deploy();
      const a = await open(env, 1, "reg-gas");
      await env.vault.write.depositETH([a.id], { account: a.w.account, value: parseEther("1") });
      const v = env.vault.address;
      const data = enc.withdraw(a.w.account.address, 1n);
      const args = (leaf: number) =>
        [a.id, OpType.WithdrawEth, data, DL, signOp(a.main, v, a.id, 0n, leaf, OpType.WithdrawEth, data)] as const;
      const full = await env.publicClient.estimateContractGas({
        address: v,
        abi: env.vault.abi,
        functionName: "execute",
        args: args(1),
        account: a.w.account,
      });

      // Walk the gas limit down. Each attempt either runs the op or reverts as a whole;
      // an op starved of gas must never be recorded as failed with the leaf spent.
      let ran = 0;
      let reverted = 0;
      for (let pct = 100n; pct >= 40n; pct -= 3n) {
        const before = (await env.vault.read.getAccount([a.id])).nextLeaf;
        let hash: Hex | null = null;
        try {
          hash = await a.w.sendTransaction({
            to: v,
            data: encodeFunctionData({ abi: env.vault.abi, functionName: "execute", args: args(before) }),
            gas: (full * pct) / 100n,
          });
        } catch {
          hash = null;
        }
        const r = hash ? await env.publicClient.waitForTransactionReceipt({ hash }) : null;
        const after = (await env.vault.read.getAccount([a.id])).nextLeaf;
        if (r?.status === "success") {
          assert.equal(opError(env.vault.abi, r), null, `op failed inside execute at ${pct}% gas`);
          assert.equal(after, before + 1);
          ran++;
        } else {
          assert.equal(after, before, `leaf spent by a reverted call at ${pct}% gas`);
          reverted++;
        }
      }
      assert.ok(ran > 0 && reverted > 0);
    });

    it("runOp, the body of execute, cannot be called by anyone but the vault, not even during a withdraw", async () => {
      const env = await deploy();
      const a = await open(env, 1, "reg-runop");
      await env.vault.write.depositETH([a.id], { account: a.w.account, value: parseEther("1") });
      const v = env.vault.address;
      const steal = (to: Hex) => enc.withdraw(to, parseEther("1"));
      // Directly, from the cosigner itself and from a stranger.
      for (const w of [a.w, env.wallets[5]!]) {
        await rejectsWith(
          env.vault.write.runOp([a.id, OpType.WithdrawEth, steal(w.account.address)], { account: w.account }),
          "OnlyVault",
        );
      }
      // From a receiver that re-enters runOp while the vault is paying it out.
      const hostile = await env.viem.deployContract("HostileReceiver");
      const reenter = encodeFunctionData({
        abi: env.vault.abi,
        functionName: "runOp",
        args: [a.id, OpType.WithdrawEth, steal(hostile.address)],
      });
      await hostile.write.arm([v, reenter]);
      assert.equal(await exec(env, a, OpType.WithdrawEth, enc.withdraw(hostile.address, parseEther("0.1"))), null);
      assert.equal(await hostile.read.reentered(), true);
      assert.equal(await hostile.read.reentrySucceeded(), false);
      assert.equal(await hostile.read.reentryResult(), toFunctionSelector("OnlyVault()"));
      assert.equal((await env.vault.read.getAccount([a.id])).balance, parseEther("0.9"));
      assert.equal(await env.publicClient.getBalance({ address: hostile.address }), parseEther("0.1"));
    });

    it("signed ops carry a deadline: a withheld op cannot be sent later", async () => {
      const env = await deploy();
      const victim = await open(env, 1, "reg-noexp-victim");
      const col = await collection(env, victim);
      await col.write.mint([1n, victim.id], { account: victim.w.account });
      const v = env.vault.address;
      const now = BigInt(await env.networkHelpers.time.latest());
      const deadline = now + 3600n;
      const data = enc.list(col.address, 1n, parseEther("0.01"));
      const sig = signOp(victim.main, v, victim.id, 0n, 1, OpType.List, data, deadline);

      await env.networkHelpers.time.increase(Number(60n * DAY));
      await rejectsWith(env.vault.write.execute([victim.id, OpType.List, data, deadline, sig], { account: victim.w.account }), "Expired");
      // A different deadline changes the digest, so the signature cannot be re-dated.
      await rejectsWith(env.vault.write.execute([victim.id, OpType.List, data, DL, sig], { account: victim.w.account }), "BadSignature");
    });

    it("a signature from a failed execute cannot be replayed once it would succeed", async () => {
      const env = await deploy();
      const victim = await open(env, 1, "reg-stale-victim");
      const col = await collection(env, victim);
      const data = enc.list(col.address, 1n, parseEther("0.01"));
      const sig = signOp(victim.main, env.vault.address, victim.id, 0n, 1, OpType.List, data);
      const hash = await env.vault.write.execute([victim.id, OpType.List, data, DL, sig], { account: victim.w.account });
      assert.equal(opError(env.vault.abi, await env.publicClient.waitForTransactionReceipt({ hash })), "NotHolder");

      await col.write.mint([1n, victim.id], { account: victim.w.account });
      await env.networkHelpers.time.increase(Number(30n * DAY));
      await rejectsWith(env.vault.write.execute([victim.id, OpType.List, data, DL, sig], { account: victim.w.account }), "BadLeaf");
      assert.equal(await env.vault.read.listingCount(), 0n);
    });

    it("treasury keys differ per vault, so a leaf spent in one vault does not sign in another", async () => {
      const conn = await network.create();
      const a = await deployStack(conn);
      const b = await deployStack(conn);
      const ka = treasuryKey(a.vault.address);
      const kb = treasuryKey(b.vault.address);
      assert.notEqual(pubHex(ka), pubHex(kb));
      for (const s of [a, b]) await s.vault.write.depositETH([1n], { value: parseEther("1") });
      const [deployer] = await conn.viem.getWalletClients();
      const to = deployer!.account.address;

      const dataA = enc.withdraw(to, parseEther("0.1"));
      await a.vault.write.execute([1n, OpType.WithdrawEth, dataA, DL, signOp(ka, a.vault.address, 1n, 0n, 0, OpType.WithdrawEth, dataA)]);
      const dataB = enc.withdraw(to, parseEther("0.7"));
      await rejectsWith(
        b.vault.write.execute([1n, OpType.WithdrawEth, dataB, DL, signOp(ka, b.vault.address, 1n, 0n, 0, OpType.WithdrawEth, dataB)]),
        "BadSignature",
      );
      await b.vault.write.execute([1n, OpType.WithdrawEth, dataB, DL, signOp(kb, b.vault.address, 1n, 0n, 0, OpType.WithdrawEth, dataB)]);
    });
  });

  describe("key registration", () => {
    it("a key that reuses a victim's I does not block the victim's rotation", async () => {
      const env = await deploy();
      const v = env.vault.address;
      const master = new Uint8Array(32).fill(7);
      const main0 = buildTree(master, KeyPurpose.Main, CHAIN_ID, v, 0n);
      const victim = await open(env, 1, "reg-squat", main0);
      const next = buildTree(master, KeyPurpose.Main, CHAIN_ID, v, 1n);
      const data = enc.rotate(pubHex(next), keyPop(next, v, victim.id, OpType.RotateKey));

      // The attacker copies I from the public rotation calldata into a tree of its own.
      const twin = new LmsPrivateKey(QWADDLE_LMS, QWADDLE_LMOTS, new Uint8Array(next.I), new Uint8Array(32).fill(0xaa));
      const atkRec = key("reg-squat-attacker", KeyPurpose.Recovery);
      const attacker = env.wallets[2]!;
      await env.vault.write.openAccount(
        [pubHex(twin), pubHex(atkRec), ...openPops(twin, atkRec, v, attacker.account.address)],
        { account: attacker.account },
      );

      assert.equal(await exec(env, victim, OpType.RotateKey, data), null);
      const acct = await env.vault.read.getAccount([victim.id]);
      assert.equal(acct.keyEpoch, 1);
      // The new key signs from leaf 1 of epoch 1.
      assert.equal(await exec(env, { ...victim, main: next }, OpType.CancelRecovery, "0x"), "NoRecovery");
    });

    it("a main-key proof cannot be paired with a foreign recovery key", async () => {
      const env = await deploy();
      const v = env.vault.address;
      const victim = env.wallets[2]!;
      const vMain = key("reg-pair-victim");
      const vRec = key("reg-pair-victim", KeyPurpose.Recovery);
      const aRec = key("reg-pair-attacker", KeyPurpose.Recovery);
      // Proof taken from the victim's own openAccount calldata.
      const vMainPop = openPop(vMain, vMain, vRec, v, victim.account.address);
      await rejectsWith(
        env.vault.write.openAccount(
          [pubHex(vMain), pubHex(aRec), vMainPop, openPop(aRec, vMain, aRec, v, victim.account.address)],
          { account: victim.account },
        ),
        "BadSignature",
      );
      // The proof is also bound to the cosigner that sends it.
      await rejectsWith(
        env.vault.write.openAccount(
          [pubHex(vMain), pubHex(vRec), ...openPops(vMain, vRec, v, victim.account.address)],
          { account: env.wallets[3]!.account },
        ),
        "BadSignature",
      );
      await env.vault.write.openAccount(
        [pubHex(vMain), pubHex(vRec), ...openPops(vMain, vRec, v, victim.account.address)],
        { account: victim.account },
      );
    });
  });

  describe("recovery key", () => {
    it("the owner can replace a leaked recovery key; the old one then cannot start recovery", async () => {
      const env = await deploy();
      const v = env.vault.address;
      const owner = await open(env, 1, "reg-rec-owner");
      const attacker = env.wallets[8]!;
      await env.vault.write.depositETH([owner.id], { account: owner.w.account, value: parseEther("1") });

      let n = 0;
      const start = async (rec: LmsPrivateKey) => {
        const k = key(`reg-rec-attacker-${n++}`);
        const data = enc.recovery(attacker.account.address, pubHex(k));
        const acct = await env.vault.read.getAccount([owner.id]);
        return env.vault.write.startRecovery(
          [
            owner.id,
            attacker.account.address,
            pubHex(k),
            keyPop(k, v, owner.id, OpType.StartRecovery),
            DL,
            signOp(rec, v, owner.id, BigInt(acct.keyEpoch), Number(acct.recoveryNextLeaf), OpType.StartRecovery, data),
          ],
          { account: attacker.account },
        );
      };

      // The leaked key starts a recovery; the owner cancels and replaces the recovery key.
      await start(owner.rec);
      assert.equal(await exec(env, owner, OpType.CancelRecovery, "0x"), null);
      await start(owner.rec);
      const newRec = key("reg-rec-owner-new", KeyPurpose.Recovery);
      const data = enc.rotate(pubHex(newRec), keyPop(newRec, v, owner.id, OpType.RotateRecovery));
      assert.equal(await exec(env, owner, OpType.RotateRecovery, data), null);
      assert.equal((await env.vault.read.getRecovery([owner.id])).readyAt, 0n, "rotation cancels the pending recovery");
      const acct = await env.vault.read.getAccount([owner.id]);
      assert.equal(await env.vault.read.isKeyUsed([pubHex(newRec)]), true);
      assert.equal(acct.recoveryNextLeaf, 1);

      await rejectsWith(start(owner.rec), "BadSignature");
      // The new recovery key works.
      await start(newRec);
      assert.notEqual((await env.vault.read.getRecovery([owner.id])).readyAt, 0n);
    });

    it("leaked recovery key plus a broken cosigner key: the owner cancels, moves and retires the recovery key", async () => {
      const env = await deploy();
      const v = env.vault.address;
      const owner = await open(env, 1, "reg-lrbc-owner"); // wallet 1's key is also known to the attacker
      const attacker = env.wallets[8]!;
      const fresh = env.wallets[5]!;
      await env.vault.write.depositETH([owner.id], { account: owner.w.account, value: parseEther("1") });

      const newMain = key("reg-lrbc-attacker");
      const rd = enc.recovery(attacker.account.address, pubHex(newMain));
      await env.vault.write.startRecovery(
        [owner.id, attacker.account.address, pubHex(newMain), keyPop(newMain, v, owner.id, OpType.StartRecovery), DL,
          signOp(owner.rec, v, owner.id, 0n, 1, OpType.StartRecovery, rd)],
        { account: attacker.account },
      );
      // With the cosigner key but not the main LMS key the attacker gets nothing from execute().
      const w = enc.withdraw(attacker.account.address, 1n);
      await rejectsWith(
        env.vault.write.execute([owner.id, OpType.WithdrawEth, w, DL, signOp(key("reg-lrbc-forger"), v, owner.id, 0n, 1, OpType.WithdrawEth, w)], {
          account: owner.w.account,
        }),
        "BadSignature",
      );

      assert.equal(await exec(env, owner, OpType.CancelRecovery, "0x"), null);
      assert.equal(await exec(env, owner, OpType.SetCosigner, enc.address(fresh.account.address)), null);
      // The attacker, holding the old cosigner key, cannot accept on the fresh wallet's behalf.
      await rejectsWith(env.vault.write.acceptCosigner([owner.id], { account: owner.w.account }), "NotCosigner");
      await env.vault.write.acceptCosigner([owner.id], { account: fresh.account });
      const newRec = key("reg-lrbc-owner-rec2", KeyPurpose.Recovery);
      assert.equal(
        await exec(env, owner, OpType.RotateRecovery, enc.rotate(pubHex(newRec), keyPop(newRec, v, owner.id, OpType.RotateRecovery)), { from: fresh }),
        null,
      );
      // The old cosigner key no longer moves anything.
      const sig = signOp(owner.main, v, owner.id, 0n, 5, OpType.WithdrawEth, w);
      await rejectsWith(env.vault.write.execute([owner.id, OpType.WithdrawEth, w, DL, sig], { account: owner.w.account }), "NotCosigner");

      const newMain2 = key("reg-lrbc-attacker-2");
      const rd2 = enc.recovery(attacker.account.address, pubHex(newMain2));
      await rejectsWith(
        env.vault.write.startRecovery(
          [owner.id, attacker.account.address, pubHex(newMain2), keyPop(newMain2, v, owner.id, OpType.StartRecovery), DL,
            signOp(owner.rec, v, owner.id, 0n, 1, OpType.StartRecovery, rd2)],
          { account: attacker.account },
        ),
        "BadSignature",
      );
    });

    it("finalizeRecovery is sent by the new cosigner, which proves it agreed", async () => {
      const env = await deploy();
      const v = env.vault.address;
      const owner = await open(env, 1, "reg-fin-owner");
      const victimWallet = env.wallets[6]!;
      const newMain = key("reg-fin-new");
      const rd = enc.recovery(victimWallet.account.address, pubHex(newMain));
      await env.vault.write.startRecovery(
        [owner.id, victimWallet.account.address, pubHex(newMain), keyPop(newMain, v, owner.id, OpType.StartRecovery), DL,
          signOp(owner.rec, v, owner.id, 0n, 1, OpType.StartRecovery, rd)],
        { account: owner.w.account },
      );
      await env.networkHelpers.time.increase(Number(DAY) + 1);
      await rejectsWith(env.vault.write.finalizeRecovery([owner.id], { account: env.wallets[9]!.account }), "NotCosigner");
      await env.vault.write.finalizeRecovery([owner.id], { account: victimWallet.account });
      assert.equal(
        (await env.vault.read.cosignerOf([owner.id])).toLowerCase(),
        victimWallet.account.address.toLowerCase(),
      );
    });
  });

  describe("cosigner consent", () => {
    it("SetCosigner only proposes; the new address must accept", async () => {
      const env = await deploy();
      const attacker = await open(env, 1, "reg-cos-attacker");
      const victim = env.wallets[2]!;
      assert.equal(await exec(env, attacker, OpType.SetCosigner, enc.address(victim.account.address)), null);

      assert.equal((await env.vault.read.cosignerOf([attacker.id])).toLowerCase(), attacker.w.account.address.toLowerCase());
      assert.equal((await env.vault.read.pendingCosigner([attacker.id])).toLowerCase(), victim.account.address.toLowerCase());
      assert.equal((await env.vault.read.accountsOf([victim.account.address])).includes(attacker.id), false);
      await rejectsWith(
        env.factory.write.createCollection(
          [{ name: "C", symbol: "C", description: "", baseURI: "ipfs://x/", maxSupply: 10n, price: 0n, maxPerWallet: 1n,
            startTime: 0n, endTime: 0n, royaltyBps: 0, creatorAccountId: attacker.id }],
          { account: victim.account },
        ),
        "NotCreator",
      );
      await rejectsWith(env.vault.write.acceptCosigner([attacker.id], { account: env.wallets[3]!.account }), "NotCosigner");

      // Proposing the current cosigner withdraws the proposal.
      assert.equal(await exec(env, attacker, OpType.SetCosigner, enc.address(attacker.w.account.address)), null);
      assert.equal(await env.vault.read.pendingCosigner([attacker.id]), "0x0000000000000000000000000000000000000000");
      await rejectsWith(env.vault.write.acceptCosigner([attacker.id], { account: victim.account }), "NotCosigner");
    });

    it("rotating the main key cancels a cosigner change proposed with the old key", async () => {
      const env = await deploy();
      const owner = await open(env, 1, "reg-rot-pending");
      const thief = env.wallets[6]!;
      // Someone holding the old main key (and the wallet) proposes their own address.
      assert.equal(await exec(env, owner, OpType.SetCosigner, enc.address(thief.account.address)), null);
      assert.equal((await env.vault.read.pendingCosigner([owner.id])).toLowerCase(), thief.account.address.toLowerCase());
      // The owner rotates the main key; the proposal must not survive it.
      const next = key("reg-rot-pending-next");
      const data = enc.rotate(pubHex(next), keyPop(next, env.vault.address, owner.id, OpType.RotateKey));
      assert.equal(await exec(env, owner, OpType.RotateKey, data), null);
      assert.equal(await env.vault.read.pendingCosigner([owner.id]), "0x0000000000000000000000000000000000000000");
      await rejectsWith(env.vault.write.acceptCosigner([owner.id], { account: thief.account }), "NotCosigner");
      assert.equal((await env.vault.read.cosignerOf([owner.id])).toLowerCase(), owner.w.account.address.toLowerCase());
    });

    it("collection setup follows the creator account's cosigner", async () => {
      const env = await deploy({ launchesOpen: false });
      const team = env.wallets[0]!;
      const newWallet = env.wallets[4]!;
      await env.factory.write.createCollection(
        [{ name: "Qwaddle Genesis", symbol: "QWG", description: "", baseURI: "", maxSupply: 100n, price: 0n,
          maxPerWallet: 10n, startTime: 0n, endTime: 0n, royaltyBps: 0, creatorAccountId: 1n }],
        { account: team.account },
      );
      const [addr] = await env.factory.read.collections([0n, 1n]);
      const col = await env.viem.getContractAt("QwaddleCollection", addr!);
      assert.equal(await env.factory.read.isOfficial([addr!]), true);

      const d = enc.address(newWallet.account.address);
      await env.vault.write.execute([1n, OpType.SetCosigner, d, DL, signOp(env.treasury, env.vault.address, 1n, 0n, 0, OpType.SetCosigner, d)], {
        account: team.account,
      });
      await env.vault.write.acceptCosigner([1n], { account: newWallet.account });

      // The old wallet key alone can no longer change or seal the art.
      await rejectsWith(col.write.setPalette(["0xff00ff"], { account: team.account }), "NotCreator");
      await rejectsWith(col.write.seal({ account: team.account }), "NotCreator");
      await sealTraits(col, { account: newWallet.account });
      assert.equal(await col.read.sealed_(), true);
    });
  });

  describe("caps", () => {
    it("filling the TVL cap does not block buys or paid mints", async () => {
      const env = await deploy({ accountCap: parseEther("1"), tvlCap: parseEther("2") });
      const creator = await open(env, 1, "reg-tvl-creator");
      const seller = await open(env, 2, "reg-tvl-seller");
      const buyer = await open(env, 3, "reg-tvl-buyer");
      const att1 = await open(env, 4, "reg-tvl-att1");
      const att2 = await open(env, 5, "reg-tvl-att2");
      const col = await collection(env, creator, { price: parseEther("0.1") });
      await col.write.mint([1n, seller.id], { value: parseEther("0.1"), account: seller.w.account });
      assert.equal(await exec(env, seller, OpType.List, enc.list(col.address, 1n, parseEther("0.5"))), null);
      const listingId = await env.vault.read.listingCount();

      const room = parseEther("2") - (await env.vault.read.totalBalances());
      await env.vault.write.depositETH([att1.id], { value: parseEther("1"), account: att1.w.account });
      await env.vault.write.depositETH([att2.id], { value: room - parseEther("1"), account: att2.w.account });
      await rejectsWith(env.vault.write.depositETH([buyer.id], { value: 1n, account: buyer.w.account }), "CapExceeded");

      await env.vault.write.buy([listingId, buyer.id], { value: parseEther("0.5"), account: buyer.w.account });
      await col.write.mint([1n, buyer.id], { value: parseEther("0.1"), account: buyer.w.account });
      assert.equal(await env.vault.read.ownerAccount([col.address, 1n]), buyer.id);
    });

    it("the per-account cap limits deposits only; sale proceeds are credited in full", async () => {
      const env = await deploy({ accountCap: parseEther("1"), tvlCap: parseEther("100") });
      const u = await open(env, 1, "reg-cap-user");
      const col = await collection(env, u);
      await col.write.mint([1n, u.id], { account: u.w.account });
      assert.equal(await exec(env, u, OpType.List, enc.list(col.address, 1n, parseEther("5"))), null);
      await env.vault.write.buy([await env.vault.read.listingCount(), u.id], { value: parseEther("5"), account: u.w.account });
      const bal = (await env.vault.read.getAccount([u.id])).balance;
      assert.ok(bal > parseEther("1"));
      await rejectsWith(env.vault.write.depositETH([u.id], { value: 1n, account: u.w.account }), "CapExceeded");
    });
  });

  describe("collections", () => {
    it("a plain transferFrom into the vault reverts; depositNFT credits the account", async () => {
      const env = await deploy();
      const holder = await open(env, 2, "reg-pts-holder");
      const col = await collection(env, holder);
      await col.write.mint([1n, holder.id], { account: holder.w.account });
      const user = holder.w.account.address;
      assert.equal(await exec(env, holder, OpType.UnvaultNft, enc.nft(col.address, 1n, user)), null);

      await rejectsWith(col.write.transferFrom([user, env.vault.address, 1n], { account: holder.w.account }), "NoDirectDeposit");
      await rejectsWith(
        col.write.safeTransferFrom([user, env.vault.address, 1n], { account: holder.w.account }),
        "NoDirectDeposit",
      );
      await col.write.approve([env.vault.address, 1n], { account: holder.w.account });
      await env.vault.write.depositNFT([col.address, 1n, holder.id], { account: holder.w.account });
      assert.equal(await env.vault.read.ownerAccount([col.address, 1n]), holder.id);
    });

    it("maxPerWallet limits each sender; minting into someone's account does not use up their allowance", async () => {
      const env = await deploy();
      const victim = await open(env, 1, "reg-mpw-victim");
      const col = await collection(env, victim, { maxPerWallet: 1n, baseURI: "" });
      await sealTraits(col, { account: victim.w.account });
      // Strangers fill the victim's account; each one is limited by its own count only.
      for (const i of [3, 4, 5]) await col.write.mint([1n, victim.id], { account: env.wallets[i]!.account });
      await rejectsWith(col.write.mint([1n, victim.id], { account: env.wallets[3]!.account }), "WalletLimit");
      // The victim can still mint its own allowance.
      await col.write.mint([1n, victim.id], { account: victim.w.account });
      assert.equal(await col.read.mintedBy([victim.w.account.address]), 1n);
      await rejectsWith(col.write.mint([1n, victim.id], { account: victim.w.account }), "WalletLimit");
    });

    it("a contract cannot read the traits of a token in the transaction that mints it", async () => {
      const env = await deploy();
      const a = await open(env, 1, "reg-snipe");
      const col = await collection(env, a, { baseURI: "" });
      await sealTraits(col, { account: a.w.account });
      const peek = await env.viem.deployContract("TraitPeek");
      await rejectsWith(peek.write.mintAndPeek([col.address, a.id], { account: env.wallets[2]!.account }), "NotRevealed");
      // A plain mint is fine; the traits become readable after the target block.
      await col.write.mint([1n, a.id], { account: env.wallets[2]!.account });
      await rejectsWith(col.read.traitsOf([1n]), "NotRevealed");
      await env.networkHelpers.mine(2);
      // Readable only once stored, so the contract never shows a value that could change.
      await rejectsWith(col.read.traitsOf([1n]), "NotRevealed");
      await col.write.reveal([1n]);
      assert.equal((await col.read.traitsOf([1n])).length, 1);
    });

    it("a seed is readable only once stored and never changes; a missed window gives the fallback, never a new draw", async () => {
      const env = await deploy();
      const a = await open(env, 1, "reg-keeper");
      const col = await collection(env, a, { baseURI: "" });
      await sealTraits(col, { account: a.w.account });
      await col.write.mint([1n, a.id], { account: a.w.account });
      await env.networkHelpers.mine(2);
      await col.write.mint([1n, a.id], { account: a.w.account });
      await env.networkHelpers.mine(2);
      // Batch 0 was stored by the second mint; batch 1 is not stored, so nothing is shown.
      assert.equal(await col.read.revealedBatches(), 1n);
      const seen1 = await col.read.seedOf([1n]);
      await rejectsWith(col.read.seedOf([2n]), "NotRevealed");
      await env.networkHelpers.mine(300);
      assert.equal(await col.read.seedOf([1n]), seen1, "a stored seed never changes");
      // Batch 1 was never stored (or shown) in its window: from now on it has the
      // fallback (seed 0, most common trait), the same whoever settles it and whenever.
      const [, , , missed] = await col.read.commitOf([1n]);
      assert.equal(missed, true);
      assert.equal(await col.read.seedOf([2n]), ZERO);
      assert.deepEqual(await col.read.traitsOf([2n]), [0n]);
      const ev = await revealedEvents(env, col, await col.write.reveal([1n]));
      assert.equal(ev[0]!.args.sourceBlock, 0n);
      await env.networkHelpers.mine(600);
      await col.write.reveal([5n]);
      assert.equal(await col.read.seedOf([2n]), ZERO, "and it stays the fallback");
      assert.deepEqual(await col.read.traitsOf([2n]), [0n]);
    });

    it("a third party filling an account's holdings does not stop it being read page by page", async () => {
      const env = await deploy();
      const attacker = await open(env, 1, "reg-spam-attacker");
      const victim = await open(env, 2, "reg-spam-victim");
      const pageGas = () =>
        env.publicClient.estimateGas({
          to: env.vault.address,
          data: encodeFunctionData({ abi: env.vault.abi, functionName: "holdingsPage", args: [victim.id, 0n, 50n] }),
        });
      const points: bigint[] = [];
      for (const target of [100n, 600n]) {
        while ((await env.vault.read.holdingsCount([victim.id])) < target) {
          const col = await collection(env, attacker, { maxPerWallet: 100n });
          for (let i = 0; i < 5; i++) await col.write.mint([20n, victim.id], { account: attacker.w.account });
        }
        points.push(await pageGas());
      }
      // The cost of one page does not grow with the number of holdings.
      assert.ok(points[1]! - points[0]! < 20_000n, `page gas grew from ${points[0]} to ${points[1]}`);
      const last = await env.vault.read.holdingsPage([victim.id, 590n, 50n]);
      assert.equal(last.length, 10);
    });
  });

  describe("official mark", () => {
    const cfg = (creatorAccountId: bigint) => ({
      name: "Fake House", symbol: "FAKE", description: "", baseURI: "ipfs://x/", maxSupply: 10n, price: 10n ** 17n,
      maxPerWallet: 10n, startTime: 0n, endTime: 0n, royaltyBps: 0, creatorAccountId,
    });

    it("the admin key gets the official mark only for collections paying the house account", async () => {
      const env = await deploy({ launchesOpen: false });
      const team = env.wallets[0]!;
      const attacker = env.wallets[3]!;
      // A holder of the admin ECDSA key opens its own account and launches from it.
      const m = key("reg-off-attacker");
      const r = key("reg-off-attacker", KeyPurpose.Recovery);
      await env.vault.write.openAccount([pubHex(m), pubHex(r), ...openPops(m, r, env.vault.address, team.account.address)], {
        account: team.account,
      });
      const own = await env.vault.read.accountCount();
      await env.factory.write.createCollection([cfg(own)], { account: team.account });
      const [col] = await env.factory.read.collections([(await env.factory.read.collectionCount()) - 1n, 1n]);
      assert.equal(await env.factory.read.isOfficial([col!]), false);

      // Same after the admin role moves and launches open.
      await env.factory.write.transferAdmin([attacker.account.address], { account: team.account });
      await env.factory.write.acceptAdmin({ account: attacker.account });
      await env.factory.write.openLaunches({ account: attacker.account });
      const ar = key("reg-off-attacker2", KeyPurpose.Recovery);
      const am = key("reg-off-attacker2");
      await env.vault.write.openAccount([pubHex(am), pubHex(ar), ...openPops(am, ar, env.vault.address, attacker.account.address)], {
        account: attacker.account,
      });
      const own2 = await env.vault.read.accountCount();
      await env.factory.write.createCollection([cfg(own2)], { account: attacker.account });
      const [col2] = await env.factory.read.collections([(await env.factory.read.collectionCount()) - 1n, 1n]);
      assert.equal(await env.factory.read.isOfficial([col2!]), false);
      // The house account's cosigner is not the new admin, so it cannot launch for account 1.
      await rejectsWith(env.factory.write.createCollection([cfg(1n)], { account: attacker.account }), "NotCreator");
    });
  });
});
