/**
 * Vault security: key details, rotation, cosigner change, pending-recovery alert and the
 * recovery flow for an account whose wallet or key was lost. Every action is the same
 * lib/session call as before, wrapped in run() for the toast and busy state.
 */
import { useEffect, useRef, useState } from "react";
import { encodeAbiParameters, getAddress, isAddress, zeroAddress, type Address } from "viem";
import { vaultAbi } from "../abi.generated";
import { useApp } from "../state";
import { OpType } from "../lib/digest";
import { encryptSecret, fromHex, newSecret, saveKeyFile, downloadKeyFile, toHex, type KeyFile } from "../lib/keystore";
import { LEAVES, execute, finalizeRecovery, pendingRecovery, readAccount, rotateKey, startRecovery } from "../lib/session";
import { KeyFileHistory, KeyId, SigMeter, keyUsage, useOnchainAccount } from "./KeyPanel";
import {
  Badge,
  Button,
  Callout,
  Checkbox,
  CopyAddress,
  Field,
  Icon,
  Input,
  KeyValues,
  Modal,
  Qelvin,
  SkeletonText,
  fmtInt,
  useLoad,
  type IconName,
} from "./ui";

/** "3 days", "6 hours", "45 minutes". */
export function fmtDuration(seconds: bigint | number) {
  const s = Number(seconds);
  const unit = (n: number, w: string) => `${n.toLocaleString("en-US", { maximumFractionDigits: 1 })} ${w}${n === 1 ? "" : "s"}`;
  if (s >= 86400) return unit(s / 86400, "day");
  if (s >= 3600) return unit(s / 3600, "hour");
  return unit(Math.max(1, Math.round(s / 60)), "minute");
}

const fmtDate = (ts: bigint) =>
  new Date(Number(ts) * 1000).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Recovery waiting period (immutable on the vault). */
function useRecoveryDelay() {
  const { reader } = useApp();
  return useLoad(
    () => (reader ? reader.publicClient.readContract({ address: reader.deployment.vault, abi: vaultAbi, functionName: "RECOVERY_DELAY" }) : null),
    [reader],
  ).data;
}

function PanelHead({ icon, title, aside, id }: { icon: IconName; title: string; aside?: React.ReactNode; id?: string }) {
  return (
    <div className="panel-h">
      <Icon name={icon} className="vs-ic" />
      <h2 id={id}>{title}</h2>
      {aside && <div className="vs-aside">{aside}</div>}
    </div>
  );
}

/** Security tab for the unlocked account. */
export function Security() {
  const { chain, session, setSession } = useApp();
  if (!chain) return null;
  return (
    <div className="vs">
      {session && <PendingRecoveryAlert />}
      {session && (
        <div className="vs-cols">
          <div className="vs-col">
            <KeyDetails />
            <RecoveryNotes />
          </div>
          <div className="vs-col">
            <RotateKey />
            <ChangeCosigner />
          </div>
        </div>
      )}
      <RecoverAccount />
      {session && <KeyFileHistory onRestore={() => setSession(null)} />}
    </div>
  );
}

function PendingRecoveryAlert() {
  const { chain, session, run, version } = useApp();
  const c = chain!;
  const s = session!;
  const { data: pending } = useLoad(() => pendingRecovery(c, s.accountId), [c, s.accountId, version]);
  if (!pending || pending.readyAt === 0n) return null;
  return (
    <section className="panel danger vs-alert" role="alert" aria-labelledby="vs-alert-h">
      <div className="panel-b vs-alert-b">
        <span className="vs-alert-q" aria-hidden>
          <Qelvin pose="sad" size={80} />
        </span>
        <div className="grow">
          <h2 className="h-sm" id="vs-alert-h">
            Recovery pending on this account
          </h2>
          <p className="small">
            New wallet <span className="mono">{pending.newCosigner}</span> can take over after {fmtDate(pending.readyAt)}. If this was not you,
            cancel it now.
          </p>
        </div>
        <Button
          variant="danger"
          icon="x"
          onClick={() => run("Cancel recovery", (step) => execute(c, s.key, s.accountId, OpType.CancelRecovery, "0x", step))}
        >
          Cancel recovery
        </Button>
      </div>
    </section>
  );
}

function KeyDetails() {
  const { chain, session, notify, setSession } = useApp();
  const s = session!;
  const acct = useOnchainAccount();
  const usage = acct ? keyUsage(s, acct) : null;
  const recUsed = acct ? Number(acct.recoveryNextLeaf) : 0;
  const copyPub = () =>
    void navigator.clipboard?.writeText(`0x${toHex(s.key.pub)}`).then(
      () => notify("ok", "Public key copied", "The LMS public key of your current epoch."),
      () => notify("err", "Could not copy", "The browser blocked clipboard access."),
    );
  return (
    <section className="panel" aria-labelledby="vs-key-h">
      <PanelHead icon="key" title="Vault key" id="vs-key-h" aside={<Badge tone="pq" icon="shield">LMS H10 / W4</Badge>} />
      <div className="panel-b stack">
        {acct && usage ? (
          <>
            <SigMeter
              used={usage.used}
              low={usage.low}
              size="lg"
              meta={[`${fmtInt(usage.used)} of ${fmtInt(LEAVES)} signatures used`, `${fmtInt(usage.left)} left`]}
            />
            <KeyValues
              rows={[
                { k: "Account", v: <span className="mono">PQ #{s.accountId.toString()}</span> },
                { k: "Key ID", v: <KeyId id={s.key.keyId} /> },
                { k: "Key epoch", v: <span className="num">{acct.keyEpoch}</span> },
                { k: "Cosigner wallet", v: <CopyAddress address={acct.cosigner} label="Copy cosigner address" /> },
                {
                  k: "Recovery key",
                  v: (
                    <span className="num">
                      {recUsed === 0 ? "Never used" : `${fmtInt(recUsed)} of ${fmtInt(LEAVES)} used`}
                    </span>
                  ),
                },
                { k: "Connected wallet", v: chain ? <CopyAddress address={chain.account} label="Copy wallet address" /> : "—" },
              ]}
            />
          </>
        ) : (
          <SkeletonText lines={5} />
        )}
      </div>
      <div className="panel-f">
        <Button size="sm" icon="download" onClick={() => downloadKeyFile(s.file)}>
          Download key backup
        </Button>
        <Button size="sm" variant="ghost" icon="copy" onClick={copyPub}>
          Copy public key
        </Button>
        <Button size="sm" variant="ghost" icon="lock" onClick={() => setSession(null)}>
          Lock vault
        </Button>
      </div>
    </section>
  );
}

function RecoveryNotes() {
  const delay = useRecoveryDelay();
  return (
    <section className="panel" aria-labelledby="vs-rec-h">
      <PanelHead icon="shield" title="Recovery code" id="vs-rec-h" />
      <div className="panel-b vs-rec-b">
        <span className="vs-rec-q" aria-hidden>
          <Qelvin pose="shield" size={80} still />
        </span>
        <ul className="vs-notes">
          <li>The recovery code you wrote down when you opened the account is the only way back if you lose both this key file and its password, or your wallet.</li>
          <li>
            Recovery moves the account to a new wallet and a new key after a waiting period of{" "}
            <b>{delay !== undefined ? fmtDuration(delay) : "…"}</b>.
          </li>
          <li>During that period your current key can cancel it. A pending recovery shows up at the top of this tab.</li>
          <li>The code is not stored anywhere by Qwaddle. Keep it offline.</li>
        </ul>
      </div>
    </section>
  );
}

function RotateKey() {
  const { chain, session, setSession, run, busy } = useApp();
  const c = chain!;
  const s = session!;
  const acct = useOnchainAccount();
  const usage = acct ? keyUsage(s, acct) : null;
  return (
    <section className={`panel ${usage?.low ? "vs-warn" : ""}`} aria-labelledby="vs-rot-h">
      <PanelHead icon="refresh" title="Rotate key" id="vs-rot-h" aside={usage?.low ? <Badge tone="soon">Recommended</Badge> : undefined} />
      <div className="panel-b stack">
        <p className="small muted">
          Moves the account to a fresh tree of 1,024 one-time keys derived from the same secret. Do this before the meter in your account
          reaches the end. Your items, listings and balance stay where they are.
        </p>
        <KeyValues
          rows={[
            { k: "Current epoch", v: acct ? <span className="num">{acct.keyEpoch}</span> : "…" },
            { k: "After rotation", v: acct ? <span className="num">{acct.keyEpoch + 1}</span> : "…" },
            { k: "Uses", v: "1 signature" },
          ]}
        />
      </div>
      <div className="panel-f">
        <Button
          variant={usage?.low ? "primary" : "secondary"}
          icon="refresh"
          loading={busy?.startsWith("Rotate key")}
          disabled={!!busy}
          onClick={() =>
            run("Rotate key", async (step) => {
              const key = await rotateKey(c, s.key, s.master, s.accountId, step);
              setSession({ ...s, key });
            })
          }
        >
          Rotate key
        </Button>
      </div>
    </section>
  );
}

function ChangeCosigner() {
  const { chain, session, run } = useApp();
  const c = chain!;
  const s = session!;
  const [cosigner, setCosigner] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [checked, setChecked] = useState(false);
  const [pending, setPending] = useState(false);
  const v = cosigner.trim();
  const valid = isAddress(v) && v.toLowerCase() !== zeroAddress;
  const same = valid && v.toLowerCase() === c.account.toLowerCase();
  const error = v && !isAddress(v) ? "Not a valid address (0x followed by 40 hex characters, checksum must match)." : same ? "This is already the cosigner." : null;

  async function submit() {
    setPending(true);
    const ok = await run("Change cosigner", (step) =>
      execute(c, s.key, s.accountId, OpType.SetCosigner, encodeAbiParameters([{ type: "address" }], [getAddress(v) as Address]), step),
    );
    setPending(false);
    if (ok) {
      setConfirming(false);
      setCosigner("");
      setChecked(false);
    }
  }

  return (
    <section className="panel danger" aria-labelledby="vs-cos-h">
      <PanelHead icon="swap" title="Change cosigner wallet" id="vs-cos-h" />
      <div className="panel-b stack">
        <p className="small muted">After this, only the new wallet can send transactions for this account.</p>
        <Field label="New cosigner address" error={error ?? undefined}>
          {(id, d) => (
            <Input id={id} aria-describedby={d} mono icon="wallet" placeholder="0x…" value={cosigner} invalid={!!error} onChange={(e) => setCosigner(e.target.value)} />
          )}
        </Field>
      </div>
      <div className="panel-f">
        <Button variant="danger-ghost" disabled={!valid || same} onClick={() => setConfirming(true)}>
          Change cosigner
        </Button>
      </div>
      <Modal
        open={confirming}
        size="sm"
        title="Change cosigner wallet"
        dismissible={!pending}
        onClose={() => setConfirming(false)}
        footer={
          <>
            <Button size="lg" disabled={pending} onClick={() => setConfirming(false)}>
              Keep current
            </Button>
            <Button size="lg" variant="danger" loading={pending} disabled={!checked} onClick={() => void submit()}>
              Change cosigner
            </Button>
          </>
        }
      >
        <Callout tone="danger" icon="alert">
          The account moves to this wallet. If you cannot connect it, only the recovery code can bring the account back.
        </Callout>
        <div className="vs-addr mono">{valid ? getAddress(v) : v}</div>
        <Checkbox checked={checked} onChange={setChecked}>
          I control this wallet and can connect it here.
        </Checkbox>
        <p className="small muted">You approve this with one signature from your vault key and your current wallet.</p>
      </Modal>
    </section>
  );
}

/** For users who lost their wallet or key: uses the offline recovery code. */
export function RecoverAccount() {
  const { chain, run, version, busy } = useApp();
  const c = chain!;
  // One new main secret per account across retries: a retry after a recovery that did
  // land finds it pending with this very key and sends nothing.
  const attempt = useRef<{ accountId: string; master: Uint8Array; password?: string; file?: KeyFile } | null>(null);
  useEffect(() => () => void attempt.current?.master.fill(0), []);
  const [done, setDone] = useState<{ accountId: string; already: boolean } | null>(null);
  const [accountId, setAccountId] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const delay = useRecoveryDelay();
  const hex = code.replace(/[^0-9a-fA-F]/g, "");
  const codeOk = hex.length === 64;
  const id = accountId ? BigInt(accountId) : null;
  const { data: status } = useLoad(
    () =>
      id
        ? Promise.all([readAccount(c, id), pendingRecovery(c, id), c.publicClient.getBlock()])
            .then(([a, r, b]) => ({ exists: a.cosigner !== zeroAddress, readyAt: r.readyAt, newCosigner: r.newCosigner, now: b.timestamp }))
            .catch(() => ({ exists: false, readyAt: 0n, newCosigner: zeroAddress as Address, now: 0n }))
        : null,
    [c, accountId, version],
  );
  const known = status && id !== null;
  // Chain time, not the local clock (they differ on test chains).
  const ready = !!known && status.readyAt > 0n && status.now >= status.readyAt;

  return (
    <section className="panel vs-recover" aria-labelledby="vs-recover-h">
      <PanelHead icon="key" title="Recover an account" id="vs-recover-h" />
      <div className="panel-b stack">
        <p className="small muted">
          Lost your wallet or your PQ key? Connect a <b>new</b> wallet, enter the recovery code you wrote down and choose a password for
          the new key. After the waiting period{delay !== undefined ? ` (${fmtDuration(delay)})` : ""} anyone can finalize, and the account
          moves to the new wallet and key. Until then the old key can cancel.
        </p>
        <ol className="vs-rsteps" aria-label="Recovery steps">
          <li className="px-frame">
            <span className="n">1</span> Start recovery from the new wallet
          </li>
          <li className="px-frame">
            <span className="n">2</span> Wait {delay !== undefined ? fmtDuration(delay) : "for the delay"}
          </li>
          <li className="px-frame">
            <span className="n">3</span> Finalize, then unlock with the new password
          </li>
        </ol>
        <div className="vs-rgrid">
          <Field
            label="PQ account number"
            error={known && !status.exists ? "No account with this number." : undefined}
            hint={
              known && status.exists && status.readyAt > 0n
                ? ready
                  ? "Recovery is ready to finalize."
                  : `Recovery pending until ${fmtDate(status.readyAt)}.`
                : undefined
            }
          >
            {(fid, d) => (
              <Input
                id={fid}
                aria-describedby={d}
                icon="vault"
                inputMode="numeric"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value.replace(/\D/g, ""))}
              />
            )}
          </Field>
          <Field label="New password (10+)" error={password && password.length < 10 ? "At least 10 characters." : undefined}>
            {(fid, d) => (
              <Input
                id={fid}
                aria-describedby={d}
                type="password"
                icon="lock"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Field label="Recovery code" hint={code && !codeOk ? `${hex.length} of 64 characters` : undefined}>
          {(fid, d) => (
            <Input
              id={fid}
              aria-describedby={d}
              mono
              icon="key"
              autoComplete="off"
              spellCheck={false}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="xxxx-xxxx-…"
            />
          )}
        </Field>
        <p className="small muted">
          The code is checked against the account first. Your current key file is only replaced once the code matches, and the file it
          replaces stays under Earlier key files.
        </p>
        {done && (
          <Callout tone="aurora" icon="check">
            {done.already
              ? `A recovery of PQ #${done.accountId} to this wallet and key is already pending, so nothing was sent again.`
              : `Recovery of PQ #${done.accountId} started.`}{" "}
            The new key file is saved in this browser and was downloaded. Finalize from this wallet once the waiting period is over.
          </Callout>
        )}
      </div>
      <div className="panel-f">
        <Button
          variant="primary"
          icon="key"
          disabled={!accountId || password.length < 10 || !codeOk || !!busy}
          onClick={() =>
            run("Start recovery", async (step) => {
              setDone(null);
              const recoverySecret = fromHex(hex);
              try {
                if (attempt.current?.accountId !== accountId) {
                  attempt.current?.master.fill(0);
                  attempt.current = { accountId, master: newSecret() };
                }
                const a = attempt.current;
                // The stored key file is replaced only after the recovery code is confirmed
                // to belong to the account (startRecovery calls back before signing).
                const r = await startRecovery(c, BigInt(accountId), recoverySecret, a.master, step, async () => {
                  if (!a.file || a.password !== password) {
                    step("Encrypting the new key…");
                    a.file = { ...(await encryptSecret(a.master, password, { chainId: c.chainId, vault: c.deployment.vault })), accountId };
                    a.password = password;
                  }
                  saveKeyFile(a.file);
                });
                downloadKeyFile(a.file!);
                setDone({ accountId, already: r.alreadyPending });
              } finally {
                recoverySecret.fill(0);
              }
            })
          }
        >
          Start recovery
        </Button>
        <Button
          disabled={!accountId || !!busy || (!!known && !ready)}
          disabledReason={known && status.readyAt > 0n && !ready ? `Ready after ${fmtDate(status.readyAt)}` : undefined}
          onClick={() => run("Finalize recovery", () => finalizeRecovery(c, BigInt(accountId)))}
        >
          Finalize recovery
        </Button>
      </div>
    </section>
  );
}
