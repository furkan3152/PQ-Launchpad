import { useEffect, useState } from "react";
import { formatEther } from "viem";
import { useApp } from "../state";
import {
  decryptSecret,
  downloadKeyFile,
  encryptSecret,
  formatRecoveryCode,
  loadKeyFile,
  newSecret,
  nextSafeLeaf,
  parseKeyFile,
  saveKeyFile,
  type KeyFile,
} from "../lib/keystore";
import { LEAF_WARNING, LEAVES, openAccount, readAccount, unlockMainKey, type OnchainAccount } from "../lib/session";

/** Create / import / unlock the PQ key, and show the account summary once unlocked. */
export function KeyPanel() {
  const { chain, session } = useApp();
  if (!chain) return null;
  return session ? <AccountSummary /> : <KeySetup />;
}

function KeySetup() {
  const { chain, setSession, run } = useApp();
  const c = chain!;
  const [file, setFile] = useState<KeyFile | null>(() => loadKeyFile(c.chainId, c.deployment.vault));
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [recovery, setRecovery] = useState<Uint8Array | null>(null);
  const [savedCode, setSavedCode] = useState(false);

  async function unlock() {
    if (!file) return;
    await run("Unlock", async (step) => {
      if (!file.accountId) throw new Error("This key file has no account yet. Create the account again.");
      step("Decrypting…");
      const master = await decryptSecret(file, password);
      step("Building LMS tree…");
      const key = await unlockMainKey(c, master, BigInt(file.accountId));
      setSession({ file, master, key, accountId: BigInt(file.accountId) });
    });
  }

  async function create() {
    if (password !== password2) {
      alert("Passwords do not match");
      return;
    }
    await run("Create PQ account", async (step) => {
      const master = newSecret();
      step("Encrypting key…");
      let f = await encryptSecret(master, password, { chainId: c.chainId, vault: c.deployment.vault });
      saveKeyFile(f); // saved before any transaction so a crash cannot lose it
      const { accountId, main } = await openAccount(c, master, recovery!, step);
      recovery!.fill(0);
      setRecovery(null);
      f = { ...f, accountId: accountId.toString() };
      saveKeyFile(f);
      setFile(f);
      downloadKeyFile(f);
      setSession({ file: f, master, key: main, accountId });
    });
  }

  async function importFile(ev: React.ChangeEvent<HTMLInputElement>) {
    const text = await ev.target.files?.[0]?.text();
    if (!text) return;
    try {
      const f = parseKeyFile(text);
      if (f.chainId !== c.chainId || f.vault !== c.deployment.vault.toLowerCase()) {
        throw new Error("This key file belongs to another network or vault");
      }
      saveKeyFile(f);
      setFile(f);
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    }
  }

  if (file?.accountId) {
    return (
      <section className="panel">
        <h2>Unlock PQ key</h2>
        <p className="muted small">Account #{file.accountId} · key file stored in this browser (encrypted)</p>
        <label>
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && unlock()} />
        </label>
        <button className="btn" onClick={unlock} disabled={!password}>Unlock</button>
        <label className="btn secondary" style={{ display: "inline-block" }}>
          Import other key file
          <input type="file" accept="application/json" onChange={importFile} hidden />
        </label>
      </section>
    );
  }

  return (
    <section className="panel">
      <h2>Create your PQ account</h2>
      <p>
        Qwaddle gives you a post-quantum key (LMS, NIST SP 800-208) that lives only in this browser, encrypted with your
        password. Every vault action needs a signature from this key <b>and</b> your connected wallet.
      </p>
      {!recovery ? (
        <>
          <div className="row">
            <label>
              Password (10+ characters)
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <label>
              Repeat password
              <input type="password" value={password2} onChange={(e) => setPassword2(e.target.value)} />
            </label>
          </div>
          <button
            className="btn"
            disabled={password.length < 10 || password !== password2}
            onClick={() => {
              setSavedCode(false);
              setRecovery(newSecret());
            }}
          >
            Next: recovery code
          </button>
          <label className="btn secondary" style={{ display: "inline-block" }}>
            Import key file
            <input type="file" accept="application/json" onChange={importFile} hidden />
          </label>
        </>
      ) : (
        <>
          <h3>Your recovery code</h3>
          <p className="small">
            Write this down on paper and keep it offline. It is shown <b>once</b> and is not stored anywhere. If you lose your
            wallet or this key, the code moves the account to a new wallet and key. The move takes effect after a waiting
            period, during which your current key can still cancel it.
          </p>
          <div className="code">{formatRecoveryCode(recovery)}</div>
          <p>
            <label>
              <input type="checkbox" style={{ width: "auto", marginRight: 8 }} checked={savedCode} onChange={(e) => setSavedCode(e.target.checked)} />
              I wrote the recovery code down
            </label>
          </p>
          <button className="btn purple" disabled={!savedCode} onClick={create}>
            Open account
          </button>
          <button
            className="btn secondary"
            onClick={() => {
              recovery.fill(0);
              setRecovery(null);
            }}
          >
            Back
          </button>
        </>
      )}
    </section>
  );
}

function AccountSummary() {
  const { chain, session, setSession, version } = useApp();
  const c = chain!;
  const s = session!;
  const [acct, setAcct] = useState<OnchainAccount | null>(null);
  useEffect(() => {
    void readAccount(c, s.accountId).then(setAcct);
  }, [c, s.accountId, version]);
  if (!acct) return <section className="panel">Loading account…</section>;
  const used = nextSafeLeaf(s.key.keyId, acct.nextLeaf);
  const pct = Math.min(100, (used / LEAVES) * 100);
  return (
    <section className="panel">
      <h2>PQ account #{s.accountId.toString()}</h2>
      <div>
        <span className="stat">Balance <b>{formatEther(acct.balance)} ETH</b></span>
        <span className="stat">Key epoch <b>{acct.keyEpoch}</b></span>
        <span className="stat">Key ID <b className="mono">{s.key.keyId.slice(0, 12)}…</b></span>
      </div>
      <div className="small muted">One-time keys used: {used} / {LEAVES}</div>
      <div className={`meter ${used >= LEAF_WARNING ? "hot" : ""}`}>
        <div style={{ width: `${pct}%` }} />
      </div>
      {used >= LEAF_WARNING && <p className="err">Almost out of one-time keys. Rotate your key in the Security tab.</p>}
      <button className="btn secondary" onClick={() => downloadKeyFile(s.file)}>Download key backup</button>
      <button className="btn secondary" onClick={() => setSession(null)}>Lock</button>
    </section>
  );
}
