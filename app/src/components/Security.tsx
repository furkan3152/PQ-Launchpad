import { useEffect, useState } from "react";
import { encodeAbiParameters, isAddress, type Address } from "viem";
import { useApp } from "../state";
import { OpType } from "../lib/digest";
import { encryptSecret, fromHex, newSecret, saveKeyFile, downloadKeyFile } from "../lib/keystore";
import { execute, finalizeRecovery, pendingRecovery, rotateKey, startRecovery } from "../lib/session";

export function Security() {
  const { chain, session } = useApp();
  if (!chain) return null;
  return (
    <>
      {session && <KeyActions />}
      <Recovery />
    </>
  );
}

function KeyActions() {
  const { chain, session, setSession, run, version } = useApp();
  const c = chain!;
  const s = session!;
  const [cosigner, setCosigner] = useState("");
  const [pending, setPending] = useState<Awaited<ReturnType<typeof pendingRecovery>> | null>(null);

  useEffect(() => {
    void pendingRecovery(c, s.accountId).then(setPending);
  }, [c, s.accountId, version]);

  return (
    <section className="panel">
      <h2>Security</h2>
      {pending && pending.readyAt > 0n && (
        <div className="panel warn">
          <h3>Recovery pending on this account</h3>
          <p className="small">
            New wallet {pending.newCosigner} can take over after{" "}
            {new Date(Number(pending.readyAt) * 1000).toLocaleString()}. If this was not you, cancel it now.
          </p>
          <button
            className="btn danger"
            onClick={() => run("Cancel recovery", (step) => execute(c, s.key, s.accountId, OpType.CancelRecovery, "0x", step))}
          >
            Cancel recovery
          </button>
        </div>
      )}
      <h3>Rotate key</h3>
      <p className="small muted">
        Moves the account to a fresh tree of 1,024 one-time keys derived from the same secret. Do this before the meter in
        your account reaches the end.
      </p>
      <button
        className="btn purple"
        onClick={() =>
          run("Rotate key", async (step) => {
            const key = await rotateKey(c, s.key, s.master, s.accountId, step);
            setSession({ ...s, key });
          })
        }
      >
        Rotate key
      </button>

      <h3 style={{ marginTop: 24 }}>Change cosigner wallet</h3>
      <p className="small muted">After this, only the new wallet can send transactions for this account.</p>
      <div className="row">
        <label>
          New cosigner address
          <input value={cosigner} onChange={(e) => setCosigner(e.target.value)} />
        </label>
        <div>
          <button
            className="btn secondary"
            disabled={!isAddress(cosigner)}
            onClick={() =>
              run("Change cosigner", (step) =>
                execute(c, s.key, s.accountId, OpType.SetCosigner, encodeAbiParameters([{ type: "address" }], [cosigner as Address]), step),
              )
            }
          >
            Change cosigner
          </button>
        </div>
      </div>
    </section>
  );
}

/** For users who lost their wallet or key: uses the offline recovery code. */
function Recovery() {
  const { chain, run } = useApp();
  const c = chain!;
  const [accountId, setAccountId] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");

  return (
    <section className="panel dark">
      <h2>Recover an account</h2>
      <p className="small">
        Lost your wallet or your PQ key? Connect a <b>new</b> wallet, enter the recovery code you wrote down and choose a
        password for the new key. After the waiting period anyone can finalize, and the account moves to the new wallet
        and key. Until then the old key can cancel.
      </p>
      <div className="row">
        <label>
          Account #
          <input value={accountId} onChange={(e) => setAccountId(e.target.value.replace(/\D/g, ""))} />
        </label>
        <label>
          New password (10+)
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
      </div>
      <label>
        Recovery code
        <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="xxxx-xxxx-…" />
      </label>
      <button
        className="btn purple"
        disabled={!accountId || password.length < 10 || code.replace(/[^0-9a-fA-F]/g, "").length !== 64}
        onClick={() =>
          run("Start recovery", async (step) => {
            const recoverySecret = fromHex(code.replace(/[^0-9a-fA-F]/g, ""));
            const master = newSecret();
            let f = await encryptSecret(master, password, { chainId: c.chainId, vault: c.deployment.vault });
            f = { ...f, accountId };
            saveKeyFile(f);
            await startRecovery(c, BigInt(accountId), recoverySecret, master, step);
            recoverySecret.fill(0);
            master.fill(0);
            downloadKeyFile(f);
          })
        }
      >
        Start recovery
      </button>
      <button className="btn secondary" disabled={!accountId} onClick={() => run("Finalize recovery", () => finalizeRecovery(c, BigInt(accountId)))}>
        Finalize recovery
      </button>
    </section>
  );
}
