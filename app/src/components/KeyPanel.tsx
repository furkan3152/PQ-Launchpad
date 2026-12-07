/**
 * Vault key UI: onboarding (create a PQ account or unlock an existing key file) and the
 * PQ account card shown in the vault header once the key is unlocked.
 *
 * The flow itself is unchanged from the original panel: the key file is encrypted and
 * saved before any transaction, the recovery code is shown once and zeroed after use.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useApp, type Session } from "../state";
import { explain, onTx } from "../lib/chain";
import {
  applyKeyFileRecords,
  decryptSecret,
  downloadKeyFile,
  encryptSecret,
  formatRecoveryCode,
  downloadRawEntry,
  keyFileHistory,
  keyFileHistoryEntries,
  leavesLeft,
  LEAF_WARN_USED,
  loadKeyFile,
  newSecret,
  parseKeyFile,
  restoreKeyFile,
  saveKeyFile,
  settleUnfinished,
  unsettledUnfinished,
  unusableCurrentKeyFile,
  type KeyFile,
} from "../lib/keystore";
import { KeyPurpose, loadKey } from "../lib/pq";
import { vaultAbi } from "../abi.generated";
import { toHex as hexOf } from "viem";
import {
  LEAVES,
  StaleKeyError,
  acceptCosignerIfPending,
  accountMissing,
  accountOpenedWithKey,
  accountsOfWallet,
  openAccount,
  pendingCosignerOf,
  pendingTxCount,
  readAccount,
  unlockMainKey,
  type OnchainAccount,
} from "../lib/session";
import type { Chain } from "../lib/chain";
import {
  Badge,
  Button,
  Callout,
  Checkbox,
  CopyAddress,
  Field,
  Icon,
  Input,
  Kicker,
  Qelvin,
  Skeleton,
  fmtInt,
  useLoad,
} from "./ui";

/** Share of the tree used from which the meter turns orange and a rotation is suggested (900 of 1,024). */
export const LOW_SHARE = 1 - LEAF_WARN_USED / LEAVES;

/**
 * On-chain account for the unlocked session; reloads after every transaction. `stale` is
 * true while the latest reload failed and `acct` still holds an older read.
 */
export function useOnchainAccountState(): { acct: OnchainAccount | null; stale: boolean; error: string | null; retry: () => void; failures: number } {
  const { chain, session, version } = useApp();
  const { data, stale, error, retry, failures } = useLoad(
    () => (chain && session ? readAccount(chain, session.accountId) : null),
    [chain, session?.accountId, version],
  );
  return { acct: data ?? null, stale, error, retry, failures };
}

/** On-chain account for the unlocked session; reloads after every transaction. */
export function useOnchainAccount(): OnchainAccount | null {
  return useOnchainAccountState().acct;
}

/** One-time signatures used / left for the session key, taking the local watermark into account. */
export function keyUsage(s: Session, acct: OnchainAccount) {
  const left = leavesLeft(s.key.keyId, acct.nextLeaf);
  const used = LEAVES - left;
  return { used, left, low: used >= LEAF_WARN_USED };
}

/** Blocks in the signature meter; each one stands for LEAVES / METER_BLOCKS signatures. */
const METER_BLOCKS = 32;

/**
 * Pixel battery of one-time signatures: a framed row of blocks that empties as the key is used.
 * Aurora while healthy, orange below LOW_SHARE. The text line under it carries the exact numbers.
 */
export function SigMeter({ used, total = LEAVES, low, meta, size = "md" }: { used: number; total?: number; low?: boolean; meta?: [ReactNode, ReactNode?]; size?: "md" | "lg" }) {
  const left = Math.max(0, total - used);
  const per = total / METER_BLOCKS;
  const full = left === 0 ? 0 : Math.max(1, Math.ceil(left / per));
  return (
    <div className={`sigm ${low ? "low" : ""} ${size}`}>
      <div
        className="sigm-bar px-frame"
        role="progressbar"
        aria-label="One-time signatures left"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={left}
        aria-valuetext={`${fmtInt(left)} of ${fmtInt(total)} signatures left`}
      >
        {Array.from({ length: METER_BLOCKS }, (_, i) => (
          <i key={i} className={i < full ? "on" : undefined} style={{ ["--d" as string]: `${Math.min(i, full) * 18}ms` } as CSSProperties} />
        ))}
      </div>
      {meta && (
        <div className="sigm-meta">
          <span>{meta[0]}</span>
          {meta[1] !== undefined && <span>{meta[1]}</span>}
        </div>
      )}
    </div>
  );
}

/** Legacy entry point: onboarding when locked, the account card when unlocked. */
export function KeyPanel() {
  const { chain, session } = useApp();
  if (!chain) return null;
  return session ? <AccountCard /> : <VaultOnboarding />;
}

// ------------------------------------------------------------------ onboarding

/** Locked vault: unlock the stored key file, or create a new PQ account. */
export function VaultOnboarding({ recover }: { recover?: ReactNode }) {
  const { chain } = useApp();
  const c = chain!;
  const [file, setFile] = useState<KeyFile | null>(() => loadKeyFile(c.chainId, c.deployment.vault));
  const [importError, setImportError] = useState<string | null>(null);
  const [showRecover, setShowRecover] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  async function importFile(ev: React.ChangeEvent<HTMLInputElement>) {
    const text = await ev.target.files?.[0]?.text();
    ev.target.value = "";
    if (!text) return;
    try {
      // Checks only: nothing in this browser changes until the file is accepted below.
      const f = parseKeyFile(text);
      if (f.chainId !== c.chainId || f.vault.toLowerCase() !== c.deployment.vault.toLowerCase()) {
        throw new Error("This key file belongs to another network or vault.");
      }
      if (f.accountId) {
        // A file for an account that does not exist would replace the current file for nothing.
        const a = await readAccount(c, BigInt(f.accountId)).catch(() => null);
        if (a && accountMissing(a)) throw new Error(`PQ #${f.accountId} does not exist on this vault, so this key file cannot unlock anything.`);
      }
      saveKeyFile(f);
      setFile(f);
      setImportError(null);
    } catch (e) {
      setImportError(e instanceof Error ? e.message : String(e));
    }
  }

  const importButton = (label: string) => (
    <>
      <Button variant="secondary" icon="upload" onClick={() => fileInput.current?.click()}>
        {label}
      </Button>
      <input ref={fileInput} type="file" accept="application/json" onChange={importFile} hidden aria-hidden tabIndex={-1} />
    </>
  );

  const importNote = importError && (
    <p className="hint err" role="alert">
      {importError}
    </p>
  );

  return (
    <div className="vo">
      {file?.accountId ? (
        <UnlockCard
          key={file.ct}
          file={file}
          importButton={importButton("Import other key file")}
          importNote={importNote}
          onStale={() => setShowHistory(true)}
        />
      ) : (
        <CreateAccount importButton={importButton("Import key file")} importNote={importNote} onAdopt={setFile} />
      )}
      <KeyFileHistory
        onRestore={(f) => {
          setShowHistory(false);
          setFile(f);
        }}
        forceOpen={showHistory}
      />
      {recover && (
        <div className="vo-recover">
          <button
            type="button"
            className="vo-recover-link"
            aria-expanded={showRecover}
            aria-controls="vo-recover-panel"
            onClick={() => setShowRecover((v) => !v)}
          >
            <Icon name="key" size="sm" />
            Lost your wallet or key? Recover an account
            <Icon name={showRecover ? "up" : "down"} size="sm" />
          </button>
          {showRecover && <div id="vo-recover-panel">{recover}</div>}
        </div>
      )}
    </div>
  );
}

function UnlockCard({
  file,
  importButton,
  importNote,
  onStale,
}: {
  file: KeyFile;
  importButton: ReactNode;
  importNote: ReactNode;
  /** The key file no longer controls its account: point the user to earlier files. */
  onStale?: () => void;
}) {
  const { chain, setSession, run, busy, version } = useApp();
  const c = chain!;
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<string | null>(null);
  // loadKeyFile and parseKeyFile only pass decimal account numbers, so this cannot throw.
  const id = /^\d+$/.test(file.accountId ?? "") ? BigInt(file.accountId!) : 0n;
  const { data: acct } = useLoad(() => readAccount(c, id).catch(() => null), [c, file.accountId]);
  const { data: proposed } = useLoad(() => pendingCosignerOf(c, id).catch(() => null), [c, file.accountId, version]);
  const missing = !!acct && accountMissing(acct);
  // This wallet was proposed as the new cosigner (SetCosigner): it takes over only once it accepts.
  const incoming = !!proposed && proposed.toLowerCase() === c.account.toLowerCase();
  const wrongWallet = acct && !missing && !incoming && acct.cosigner.toLowerCase() !== c.account.toLowerCase() ? acct.cosigner : null;
  const hasHistory = keyFileHistory(c.chainId, c.deployment.vault).length > 0;

  async function unlock() {
    if (!password || busy || missing) return;
    setError(null);
    await run("Unlock", async (s) => {
      const report = (t: string) => {
        setStep(t);
        s(t);
      };
      try {
        if (!file.accountId) throw new Error("This key file has no account yet. Create the account again.");
        report("Decrypting…");
        const master = await decryptSecret(file, password);
        report("Building LMS tree…");
        const key = await unlockMainKey(c, master, BigInt(file.accountId));
        // Leaf records the file carries count only now, and only for this key.
        applyKeyFileRecords(file, key.keyId);
        setSession({ file, master, key, accountId: BigInt(file.accountId) });
      } catch (e) {
        if (e instanceof StaleKeyError) {
          setError(hasHistory ? `${e.message} Earlier key files from this browser are listed below.` : e.message);
          if (hasHistory) onStale?.();
        } else {
          setError(/decrypt|operation/i.test(String(e)) ? "Wrong password for this key file." : explain(e));
        }
        throw e;
      } finally {
        setStep(null);
      }
      // The error shows inline under the password field; a toast Retry would reuse the same password.
    }, { quietError: true });
  }

  const accept = () =>
    void run("Accept cosigner role", async (s) => {
      if (!(await acceptCosignerIfPending(c, id, s))) throw new Error("This wallet is no longer the proposed cosigner.");
    });

  const working = step !== null;
  return (
    <section className="panel vo-unlock rise" aria-labelledby="vo-unlock-h">
      <div className="vo-unlock-art" aria-hidden>
        <Qelvin pose="shield" size={120} bob />
        <span className="vo-floe" />
      </div>
      <Kicker tone="feet">Vault locked</Kicker>
      <h1 className="h-lg" id="vo-unlock-h">
        Unlock your vault
      </h1>
      <p className="muted">
        PQ #{file.accountId} · key file stored in this browser (encrypted). Your password decrypts it here; it never leaves
        this device.
      </p>
      {missing && (
        <Callout tone="danger" icon="alert">
          PQ #{file.accountId} does not exist on this vault. Check that this key file is for this network, or import another one.
        </Callout>
      )}
      {incoming && (
        <Callout tone="gold" icon="key">
          <p>
            This wallet was proposed as the new cosigner of PQ #{file.accountId}. Accept the role (one wallet transaction) to take over
            signing. Until then the current cosigner stays in charge. Unlocking does not send anything.
          </p>
          <Button size="sm" variant="secondary" icon="check" loading={!!busy?.startsWith("Accept cosigner role")} disabled={!!busy} onClick={accept}>
            Accept cosigner role
          </Button>
        </Callout>
      )}
      {wrongWallet && (
        <Callout tone="feet" icon="wallet">
          This account's cosigner is <span className="mono">{wrongWallet.slice(0, 6)}…{wrongWallet.slice(-4)}</span>. You can unlock
          to look around, but signing needs that wallet connected.
        </Callout>
      )}
      <form
        className="vo-unlock-form"
        onSubmit={(e) => {
          e.preventDefault();
          void unlock();
        }}
      >
        <Field label="Password" error={error}>
          {(fid, d) => (
            <Input
              id={fid}
              aria-describedby={d}
              type="password"
              icon="lock"
              size="lg"
              autoComplete="current-password"
              value={password}
              invalid={!!error}
              autoFocus
              onChange={(e) => {
                setPassword(e.target.value);
                setError(null);
              }}
            />
          )}
        </Field>
        <Button
          type="submit"
          variant="primary"
          size="lg"
          block
          icon="unlock"
          loading={working}
          disabled={!password || missing || (!!busy && !working)}
          disabledReason={missing ? "This account does not exist on this vault" : undefined}
        >
          Unlock
        </Button>
        <p className="vo-step" aria-live="polite">
          {step ? step.replace(/…$/, "") : " "}
        </p>
      </form>
      <div className="vo-unlock-f">
        {importButton}
        {importNote}
      </div>
    </section>
  );
}

const CREATE_STEPS = ["Encrypt your key", "Build your one-time keys", "Sign proofs of possession", "Confirm in your wallet", "Wait for confirmation"];

/** Maps the lib's progress text to the step index above. */
function createStepIndex(s: string): number {
  if (/^Encrypt/i.test(s)) return 0;
  if (/^Building/i.test(s)) return 1;
  if (/^Signing/i.test(s)) return 2;
  if (/wallet/i.test(s)) return 3;
  return -1;
}

/** Whether a main key backs an account, and which one (opened by any wallet). */
async function accountOfKey(c: Chain, master: Uint8Array) {
  const probe = await loadKey("probe", master, KeyPurpose.Main, c.chainId, c.deployment.vault, 0);
  const used = await c.publicClient.readContract({ address: c.deployment.vault, abi: vaultAbi, functionName: "isKeyUsed", args: [hexOf(probe.pub)] });
  return { used, id: used ? await accountOpenedWithKey(c, probe.pub, true) : null };
}

/** How long a check waits for the wallet's pending transactions to be mined. */
const PENDING_WAIT_MS = 3 * 60_000;

/**
 * Waits until the connected wallet has no transaction sent but not mined (an open that is
 * still on its way would otherwise be missed). Throws if one is still pending after the wait.
 */
async function waitForPendingTxs(c: Chain, report: (s: string) => void) {
  const until = Date.now() + PENDING_WAIT_MS;
  for (;;) {
    const n = await pendingTxCount(c);
    if (n === 0) return;
    if (Date.now() > until) {
      throw new Error(
        `${n} transaction${n === 1 ? " is" : "s are"} from this wallet still pending. Wait until ${n === 1 ? "it confirms" : "they confirm"} (or cancel ${n === 1 ? "it" : "them"} in the wallet), then check again. No new recovery code was made.`,
      );
    }
    report(`Waiting for ${n} pending transaction${n === 1 ? "" : "s"} from this wallet to confirm…`);
    await new Promise((r) => setTimeout(r, 4000));
  }
}

type UnfinishedCheck =
  | { kind: "found"; file: KeyFile; master: Uint8Array; accountId: bigint }
  | { kind: "checked"; locked: number };

/**
 * Checks unfinished setups (key files without an account number) that `password`
 * decrypts: whether their key opened an account (from any wallet), after waiting for this
 * wallet's pending transactions. A file with no account and nothing pending is settled.
 * Files the password does not decrypt stay unsettled (`locked`).
 */
async function checkUnfinished(c: Chain, files: KeyFile[], password: string, report: (s: string) => void): Promise<UnfinishedCheck> {
  let locked = 0;
  let waited = false;
  for (const f of files) {
    let master: Uint8Array;
    try {
      master = await decryptSecret(f, password);
    } catch {
      locked++;
      continue; // another password: it stays unsettled and in storage
    }
    report("Checking whether the earlier setup opened an account…");
    let r = await accountOfKey(c, master);
    if (!r.used && !waited) {
      // The open may still be on its way: wait for this wallet's pending transactions once.
      await waitForPendingTxs(c, report);
      waited = true;
      r = await accountOfKey(c, master);
    }
    if (r.id !== null) return { kind: "found", file: { ...f, accountId: r.id.toString() }, master, accountId: r.id };
    master.fill(0);
    if (r.used) throw new Error("The earlier setup's key backs an account, but it could not be found. Nothing was changed; try again later.");
    settleUnfinished(c.chainId, c.deployment.vault, f.ct);
  }
  return { kind: "checked", locked };
}

/** Fallback inside create(): an unfinished file this password decrypts that did open an account. */
async function findUnfinishedAccount(c: Chain, password: string, report: (s: string) => void) {
  const all = [loadKeyFile(c.chainId, c.deployment.vault), ...keyFileHistory(c.chainId, c.deployment.vault)];
  const candidates = all.filter((f): f is KeyFile => !!f && !f.accountId).slice(0, 5);
  for (const f of candidates) {
    let master: Uint8Array;
    try {
      master = await decryptSecret(f, password);
    } catch {
      continue;
    }
    report("Checking whether an earlier setup opened an account…");
    const { id } = await accountOfKey(c, master);
    if (id !== null) return { kind: "found" as const, file: { ...f, accountId: id.toString() }, master, accountId: id };
    master.fill(0);
  }
  return null;
}

function CreateAccount({ importButton, importNote, onAdopt }: { importButton: ReactNode; importNote: ReactNode; onAdopt: (f: KeyFile) => void }) {
  const { chain, setSession, run, busy, notify } = useApp();
  const c = chain!;
  // Unfinished setups block a new recovery code until each is checked or discarded.
  const [undecided, setUndecided] = useState(() => unsettledUnfinished(c.chainId, c.deployment.vault));
  const refreshUndecided = () => setUndecided(unsettledUnfinished(c.chainId, c.deployment.vault));
  const [earlierPw, setEarlierPw] = useState("");
  const [earlierErr, setEarlierErr] = useState<string | null>(null);
  const [discardOk, setDiscardOk] = useState(false);
  // One master per recovery code: a retry after a failed or unconfirmed open reuses it, so
  // an account that did open is found again instead of being orphaned by a new key.
  const attempt = useRef<{ recovery: Uint8Array; master: Uint8Array; password: string; file: KeyFile } | null>(null);
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [touched2, setTouched2] = useState(false);
  const [recovery, setRecovery] = useState<Uint8Array | null>(null);
  const [savedCode, setSavedCode] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A failed read is not "no accounts": keep the error so the page can say it could not check.
  const { data: existing, error: existingErr, retry: retryExisting } = useLoad(() => accountsOfWallet(c), [c]);
  const [newAnyway, setNewAnyway] = useState(false);
  const existingUnknown = existing === undefined;
  const [checkingEarlier, setCheckingEarlier] = useState(false);

  /**
   * Takes over an account an earlier, unfinished setup in this browser opened: saves and
   * downloads its key file and says plainly which recovery code is the valid one.
   */
  async function adopt(found: { file: KeyFile; master: Uint8Array; accountId: bigint }, report: (s: string) => void) {
    restoreKeyFile(found.file);
    downloadKeyFile(found.file);
    const key = await unlockMainKey(c, found.master, found.accountId, report);
    recRef.current?.fill(0);
    setRecovery(null);
    onAdopt(found.file);
    setSession({ file: found.file, master: found.master, key, accountId: found.accountId });
    notify(
      "ok",
      `Your earlier setup opened PQ #${found.accountId}`,
      "No new recovery code was made. The valid recovery code is the one shown before the page reloaded; a code shown after that does not work for this account. Your key backup file was downloaded: keep it safe.",
      { sticky: true },
    );
  }

  /**
   * Checks the unfinished setups with `pw`: adopts an account one of them opened, settles
   * those that opened nothing. Nothing new is made here.
   */
  async function checkEarlier(pw: string) {
    if (busy || !pw) return;
    setEarlierErr(null);
    setCheckingEarlier(true);
    await run("Check earlier setup", async (step) => {
      try {
        const r = await checkUnfinished(c, undecided, pw, step);
        if (r.kind === "found") {
          await adopt(r, step);
          return;
        }
        refreshUndecided();
        if (r.locked > 0) {
          setEarlierErr(
            `This password does not unlock ${r.locked === 1 ? "the earlier setup" : `${r.locked} earlier setups`}. Enter the password you used for it, or discard it below.`,
          );
        } else {
          notify("ok", "Earlier setup checked", "It did not open an account and nothing is pending. Its key file stays under Earlier key files.");
        }
      } catch (e) {
        setEarlierErr(explain(e));
        throw e;
      }
    });
    setCheckingEarlier(false);
  }

  /** The user chose to leave the earlier setups behind. Their key files stay stored. */
  function discardEarlier() {
    for (const f of undecided) settleUnfinished(c.chainId, c.deployment.vault, f.ct);
    setDiscardOk(false);
    setEarlierErr(null);
    refreshUndecided();
  }

  /** Stage 0: a new recovery code only once no unfinished setup is left undecided. */
  function next() {
    if (!ready || busy) return;
    refreshUndecided();
    if (unsettledUnfinished(c.chainId, c.deployment.vault).length > 0) return;
    setSavedCode(false);
    setRecovery(newSecret());
  }

  // Zero the recovery code if the user leaves the page before opening the account.
  // Not while the account is being opened: the flow still needs it and keeps running.
  const recRef = useRef<Uint8Array | null>(null);
  const creating = useRef(false);
  recRef.current = recovery;
  useEffect(
    () => () => {
      if (!creating.current) {
        recRef.current?.fill(0);
        attempt.current?.master.fill(0);
      }
    },
    [],
  );

  const short = password.length > 0 && password.length < 10;
  const mismatch = touched2 && password2 !== "" && password !== password2;
  const ready = password.length >= 10 && password === password2;

  async function create() {
    if (password !== password2) {
      setError("Passwords do not match");
      return;
    }
    setError(null);
    setProgress(0);
    creating.current = true;
    const off = onTx((e) => e.phase === "submitted" && setProgress(4));
    const ok = await run("Create vault", async (step) => {
      const report = (s: string) => {
        const i = createStepIndex(s);
        if (i >= 0) setProgress((p) => Math.max(p ?? 0, i));
        step(s);
      };
      try {
        let a = attempt.current;
        if (!a || a.recovery !== recovery) {
          // Before making a new key, look for an account an earlier unfinished setup opened.
          // (Normally done before the code was shown; this covers a key file saved since.)
          const found = await findUnfinishedAccount(c, password, report);
          if (found) {
            await adopt(found, report);
            return;
          }
          const master = newSecret();
          report("Encrypting key…");
          const file = await encryptSecret(master, password, { chainId: c.chainId, vault: c.deployment.vault });
          a = { recovery: recovery!, master, password, file };
          attempt.current = a;
        } else if (a.password !== password) {
          report("Encrypting key…");
          a.file = await encryptSecret(a.master, password, { chainId: c.chainId, vault: c.deployment.vault });
          a.password = password;
        }
        saveKeyFile(a.file); // saved before any transaction so a crash cannot lose it
        const { accountId, main } = await openAccount(c, a.master, recovery!, report);
        const f = { ...a.file, accountId: accountId.toString() };
        attempt.current = null;
        recovery!.fill(0);
        setRecovery(null);
        saveKeyFile(f);
        downloadKeyFile(f);
        setSession({ file: f, master: a.master, key: main, accountId });
      } catch (e) {
        setError(explain(e));
        throw e;
      }
    });
    off();
    creating.current = false;
    if (!ok) setProgress(null);
  }

  const stage = progress !== null ? 2 : recovery ? 1 : 0;

  // Move focus to the new step so keyboard and screen reader users follow along.
  const body = useRef<HTMLDivElement & HTMLFormElement>(null);
  const firstStage = useRef(true);
  useEffect(() => {
    if (firstStage.current) {
      firstStage.current = false;
      return;
    }
    const el = body.current;
    if (!el) return;
    (el.querySelector<HTMLElement>(stage === 0 ? "input" : "h2") ?? el).focus({ preventScroll: false });
  }, [stage]);

  return (
    <div className="vo-create">
      <section className="panel vo-main rise" aria-labelledby="vo-create-h">
        <div className="vo-head">
          <Kicker tone="aurora">Set up your vault</Kicker>
          <h1 className="h-lg" id="vo-create-h">
            Create your vault
          </h1>
          <p className="muted">
            Qwaddle gives you a post-quantum key (LMS, NIST SP 800-208) that lives only in this browser, encrypted with your password.
            Every vault action needs a signature from this key <b>and</b> your connected wallet.
          </p>
        </div>

        <ol className="vo-steps" aria-label="Setup steps">
          {["Set a password", "Save recovery code", "Open the vault"].map((label, i) => {
            const state = i < stage ? "done" : i === stage ? "now" : "";
            return (
              <li key={label} className={`px-frame ${state}`} aria-current={state === "now" ? "step" : undefined}>
                <span className="n" aria-hidden>
                  {state === "done" ? <Icon name="check" size="sm" /> : i + 1}
                </span>
                <span className="t">{label}</span>
              </li>
            );
          })}
        </ol>

        {undecided.length > 0 && stage === 0 && (
          <Callout tone="gold" icon="alert">
            <p>
              <b>An earlier setup in this browser did not finish.</b> Its account may have opened (or its transaction may still be on
              its way), and its recovery code would then be the valid one. Check it with the password you used for it before a new
              recovery code is made. If you used another wallet for it, connect that wallet first.
            </p>
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                void checkEarlier(earlierPw || password);
              }}
            >
              <Field label="Password of the earlier setup" error={earlierErr ?? undefined}>
                {(id, d) => (
                  <Input
                    id={id}
                    aria-describedby={d}
                    type="password"
                    icon="lock"
                    autoComplete="current-password"
                    value={earlierPw}
                    invalid={!!earlierErr}
                    onChange={(e) => {
                      setEarlierPw(e.target.value);
                      setEarlierErr(null);
                    }}
                  />
                )}
              </Field>
              <Button type="submit" size="sm" variant="secondary" icon="search" loading={checkingEarlier} disabled={!!busy || !(earlierPw || password)}>
                Check earlier setup
              </Button>
            </form>
            <Checkbox checked={discardOk} onChange={setDiscardOk}>
              Discard the earlier setup. I understand that if it opened an account, this new setup will not control it, and only the
              earlier recovery code or key file can. (The earlier key file stays under Earlier key files.)
            </Checkbox>
            <Button size="sm" variant="danger-ghost" icon="x" disabled={!discardOk || !!busy} onClick={discardEarlier}>
              Discard the earlier setup
            </Button>
          </Callout>
        )}
        {existing && existing.length > 0 && stage === 0 && (
          <Callout tone="feet" icon="vault">
            This wallet already controls PQ {existing.map((id) => `#${id}`).join(", ")}. If that is yours, import its key file
            to unlock it, or recover it with the recovery code. Opening a new vault starts an empty one.
          </Callout>
        )}
        {existingUnknown && existingErr && stage === 0 && (
          <Callout tone="feet" icon="alert">
            <p>
              Could not check whether this wallet already controls a vault ({existingErr}). If you opened one before, import its key
              file or recover it instead of creating a new one.
            </p>
            <Button size="sm" variant="secondary" icon="refresh" onClick={retryExisting}>
              Check again
            </Button>
            <Checkbox checked={newAnyway} onChange={setNewAnyway}>
              I understand this opens a new, empty vault
            </Checkbox>
          </Callout>
        )}

        {stage === 0 && (
          <form
            ref={body}
            className="vo-body"
            onSubmit={(e) => {
              e.preventDefault();
              if (!ready || (existingUnknown && !newAnyway) || undecided.length > 0) return;
              next();
            }}
          >
            <div className="vo-fields">
              <Field
                label="Password (10+ characters)"
                error={short ? `${10 - password.length} more character${10 - password.length === 1 ? "" : "s"} needed.` : undefined}
                hint={!short ? "It encrypts the key in this browser. Nobody can reset it for you." : undefined}
              >
                {(id, d) => (
                  <Input
                    id={id}
                    aria-describedby={d}
                    type="password"
                    icon="lock"
                    autoComplete="new-password"
                    value={password}
                    invalid={short}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                )}
              </Field>
              <Field label="Repeat password" error={mismatch ? "Passwords do not match." : undefined} hint={ready ? "Passwords match." : undefined}>
                {(id, d) => (
                  <Input
                    id={id}
                    aria-describedby={d}
                    type="password"
                    icon="lock"
                    autoComplete="new-password"
                    value={password2}
                    invalid={mismatch}
                    onBlur={() => setTouched2(true)}
                    onChange={(e) => setPassword2(e.target.value)}
                  />
                )}
              </Field>
            </div>
            <div className="vo-actions">
              <Button
                type="submit"
                variant="primary"
                size="lg"
                iconRight="right"
                disabled={!ready || !!busy || (existingUnknown && !newAnyway) || undecided.length > 0}
                disabledReason={
                  ready && undecided.length > 0
                    ? "Check or discard the earlier setup above first"
                    : ready && existingUnknown && !newAnyway
                    ? existingErr
                      ? "Could not check this wallet's vaults. Check again, or tick the box above."
                      : "Checking whether this wallet already has a vault…"
                    : undefined
                }
              >
                Next: recovery code
              </Button>
              {importButton}
            </div>
            {importNote}
          </form>
        )}

        {stage === 1 && recovery && (
          <div className="vo-body" ref={body}>
            <h2 className="h-sm" tabIndex={-1}>
              Your recovery code
            </h2>
            <p className="small muted">
              Write this down on paper and keep it offline. It is shown <b>once</b> and is not stored anywhere. If you lose your wallet or
              this key, the code moves the account to a new wallet and key. The move takes effect after a waiting period, during which
              your current key can still cancel it.
            </p>
            <RecoveryCode code={formatRecoveryCode(recovery)} />
            <Checkbox checked={savedCode} onChange={setSavedCode}>
              I wrote the recovery code down
            </Checkbox>
            <div className="vo-actions">
              <Button
                variant="ghost"
                icon="left"
                onClick={() => {
                  recovery.fill(0);
                  setRecovery(null);
                }}
              >
                Back
              </Button>
              <Button variant="primary" size="lg" icon="shield" disabled={!savedCode || !!busy} disabledReason={!savedCode ? "Confirm you wrote the code down" : undefined} onClick={() => void create()}>
                Open account
              </Button>
            </div>
            {error && (
              <p className="hint err" role="alert">
                {error}
              </p>
            )}
          </div>
        )}

        {stage === 2 && (
          <div className="vo-body" ref={body}>
            <h2 className="h-sm" tabIndex={-1}>
              Opening your account
            </h2>
            <ol className="vo-progress" aria-label="Progress">
              {CREATE_STEPS.map((s, i) => {
                const state = i < progress! ? "done" : i === progress ? "now" : "";
                return (
                  <li key={s} className={state} aria-current={state === "now" ? "step" : undefined}>
                    <span className="n" aria-hidden>
                      {state === "done" ? <Icon name="check" size="sm" /> : state === "now" ? <span className="spinner" /> : i + 1}
                    </span>
                    <span>{s}</span>
                  </li>
                );
              })}
            </ol>
            <p className="small muted">Building the key takes a few seconds. Keep this tab open. Your encrypted key file downloads when the account is open.</p>
          </div>
        )}
      </section>

      <aside className="panel vo-aside rise" style={{ ["--i" as string]: 1 }} aria-labelledby="vo-how-h">
        <div className="vo-aside-art" aria-hidden>
          <Qelvin key={stage} pose={stage === 0 ? "wave" : stage === 1 ? "think" : "walk"} size={80} bob={stage !== 2} />
          <span className="vo-aside-say">{stage === 0 ? "Hi! Let's set up your vault." : stage === 1 ? "Paper, not screenshots." : "Building your keys…"}</span>
        </div>
        <h2 className="h-sm" id="vo-how-h">
          How your vault works
        </h2>
        <ul className="vo-points">
          <li>
            <Icon name="key" />
            <div>
              <b>A key that stays here.</b> Your LMS key is built in this browser and saved encrypted. Download the backup file and keep it safe.
            </div>
          </li>
          <li>
            <Icon name="wallet" />
            <div>
              <b>Two signatures per action.</b> Listing, transfers and withdrawals need your vault key plus the connected wallet.
            </div>
          </li>
          <li>
            <Icon name="gauge" />
            <div>
              <b>1,024 one-time signatures.</b> Each action uses one. Rotate the key before they run out; your items stay put.
            </div>
          </li>
          <li>
            <Icon name="shield" />
            <div>
              <b>A recovery code for bad days.</b> It moves the account to a new wallet and key after a waiting period.
            </div>
          </li>
        </ul>
      </aside>
    </div>
  );
}

/** Recovery code in numbered groups. The element's text is exactly the formatted code. */
export function RecoveryCode({ code }: { code: string }) {
  const groups = code.split("-");
  return (
    <div className="code vo-code px-frame" role="group" aria-label="Recovery code">
      {groups.map((g, i) => (
        <span key={i} className="g">
          <span className="w">{g}</span>
          {i < groups.length - 1 && <span className="sep">-</span>}
        </span>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ account card

/** PQ account card for the vault header: Qelvin on guard, signature meter, backup and lock. */
export function AccountCard() {
  const { chain, session, setSession } = useApp();
  const acct = useOnchainAccount();
  const s = session!;
  const usage = acct ? keyUsage(s, acct) : null;
  const wrongWallet = acct && chain && acct.cosigner.toLowerCase() !== chain.account.toLowerCase();
  const pose = wrongWallet ? "think" : usage?.low ? "sad" : "shield";
  return (
    <section className={`panel vh-card ${usage?.low ? "low" : ""}`} aria-label="PQ key">
      <div className="vh-card-top">
        <span className="vh-card-k">
          <span className={`pq-dot ${wrongWallet ? "setup" : ""}`} aria-hidden />
          PQ key
        </span>
        {wrongWallet ? <Badge tone="soon" icon="wallet">Other wallet</Badge> : <Badge tone="pq" icon="shield">Active</Badge>}
      </div>
      {usage ? (
        <>
          <div className="vh-guard">
            <span className="vh-guard-q" aria-hidden>
              <Qelvin pose={pose} size={80} />
            </span>
            <div className="vh-sig">
              <span className="vh-sig-v num">{fmtInt(usage.left)}</span>
              <span className="vh-sig-k">signatures left</span>
            </div>
          </div>
          <SigMeter
            used={usage.used}
            low={usage.low}
            meta={[`${fmtInt(usage.used)} of ${fmtInt(LEAVES)} used`, `Epoch ${acct!.keyEpoch}`]}
          />
          {usage.low && (
            <p className="hint warn">
              {fmtInt(usage.used)} of {fmtInt(LEAVES)} one-time signatures used. Consider a key rotation soon: it takes one signature and
              gives the account a fresh set of 1,024. <a className="link" href="#/me/security">Rotate key</a>
            </p>
          )}
        </>
      ) : (
        <div className="stack tight">
          <Skeleton h={28} w="40%" />
          <Skeleton h={14} />
          <Skeleton w="60%" h={10} />
        </div>
      )}
      <div className="vh-card-f">
        <Button size="sm" variant="secondary" icon="download" onClick={() => downloadKeyFile(s.file)}>
          Download key backup
        </Button>
        <Button size="sm" variant="ghost" icon="lock" onClick={() => setSession(null)}>
          Lock
        </Button>
      </div>
    </section>
  );
}

/** Mono key id with a copy button. */
export function KeyId({ id }: { id: string }) {
  return <CopyAddress address={`0x${id}`} chars={6} label="Copy key ID" />;
}

/**
 * Earlier key files kept in this browser (see saveKeyFile), with restore and download.
 * Entries the app cannot use (damaged or edited metadata) are listed too, download only:
 * they may still hold the only copy of a secret.
 */
export function KeyFileHistory({ onRestore, forceOpen }: { onRestore?: (f: KeyFile) => void; forceOpen?: boolean }) {
  const { chain } = useApp();
  const c = chain!;
  const load = () => {
    const cur = unusableCurrentKeyFile(c.chainId, c.deployment.vault);
    return [...(cur ? [{ ...cur, current: true }] : []), ...keyFileHistoryEntries(c.chainId, c.deployment.vault).map((e) => ({ ...e, current: false }))];
  };
  const [hist, setHist] = useState(load);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen]);
  if (!hist.length) return null;
  const when = (t: number) => new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return (
    <section className="panel vo-hist" aria-labelledby="vo-hist-h">
      <div className="panel-b stack">
        <button type="button" className="vo-recover-link" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="key" size="sm" />
          <span id="vo-hist-h">Earlier key files in this browser ({hist.length})</span>
          <Icon name={open ? "up" : "down"} size="sm" />
        </button>
        {open && (
          <>
            <p className="small muted">
              When a new key file is saved here (a new account or a recovery), the one it replaces is kept in this list. Restore a file to
              unlock it again; the file it replaces moves into this list, so nothing is lost. Entries marked unreadable metadata cannot be
              used here, but they are kept: download them and keep them safe.
            </p>
            <ul className="vo-hist-list">
              {hist.map((e, i) =>
                e.file ? (
                  <li key={`${i}:${e.file.ct}`} className="row">
                    <span className="grow">
                      <b>{e.file.accountId ? `PQ #${e.file.accountId}` : "No account (unfinished setup)"}</b>
                      <span className="small muted"> · saved {when(e.file.createdAt)}</span>
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon="refresh"
                      onClick={() => {
                        restoreKeyFile(e.file!);
                        setHist(load());
                        onRestore?.(e.file!);
                      }}
                    >
                      Restore
                    </Button>
                    <Button size="sm" variant="ghost" icon="download" onClick={() => downloadKeyFile(e.file!)}>
                      Download
                    </Button>
                  </li>
                ) : (
                  <li key={`${i}:raw`} className="row">
                    <span className="grow">
                      <b>{e.current ? "Current key file: unreadable metadata" : "Unreadable metadata"}</b>
                      <span className="small muted"> · {e.problem ?? "Not a Qwaddle key file."} Kept as stored.</span>
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon="download"
                      onClick={() => downloadRawEntry(e.raw, `qwaddle-key-${c.chainId}-unreadable-${i + 1}.json`)}
                    >
                      Download
                    </Button>
                  </li>
                ),
              )}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
