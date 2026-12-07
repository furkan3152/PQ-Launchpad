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
import { listingImpact } from "../lib/guards";
import { LEAF_RESERVE, LEAF_WARN_USED, encryptSecret, fromHex, newSecret, saveKeyFile, downloadKeyFile, toHex, type KeyFile } from "../lib/keystore";
import {
  LEAVES,
  acceptCosignerIfPending,
  execute,
  finalizeRecovery,
  pendingCosignerOf,
  pendingRecovery,
  readAccount,
  rotateKey,
  startRecovery,
} from "../lib/session";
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

/**
 * Security tab for the unlocked account. `listed` is the number of the account's open
 * listings (a key rotation or cosigner change ends them). The pending-recovery alert is
 * not here: the vault page shows it above every tab (PendingRecoveryAlert).
 */
export function Security({ listed }: { listed?: number }) {
  const { chain, session, setSession } = useApp();
  if (!chain) return null;
  return (
    <div className="vs">
      {session && (
        <div className="vs-cols">
          <div className="vs-col">
            <KeyDetails />
            <RecoveryNotes />
          </div>
          <div className="vs-col">
            <RotateKey listed={listed} />
            <ChangeCosigner listed={listed} />
          </div>
        </div>
      )}
      <RecoverAccount />
      {session && <KeyFileHistory onRestore={() => setSession(null)} />}
    </div>
  );
}

/** Pending recovery (takeover) of the unlocked account, read on every reload. */
export function usePendingRecovery() {
  const { chain, session, version } = useApp();
  return useLoad(() => (chain && session ? pendingRecovery(chain, session.accountId) : null), [chain, session?.accountId, version]).data;
}

/** Alert for a recovery running against the unlocked account, with Cancel. Shown above every vault tab. */
export function PendingRecoveryAlert() {
  const { chain, session, run } = useApp();
  const c = chain!;
  const s = session!;
  const pending = usePendingRecovery();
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

/** Wallet proposed as the next cosigner of the unlocked account (SetCosigner), or null. */
export function usePendingCosigner(): Address | null | undefined {
  const { chain, session, version } = useApp();
  return useLoad(() => (chain && session ? pendingCosignerOf(chain, session.accountId) : null), [chain, session?.accountId, version]).data;
}

/**
 * Pending cosigner change for the vault header, seen from either side: the current
 * cosigner is told the change waits for the new wallet; the proposed wallet gets the
 * explicit Accept action (nothing else accepts the role for it).
 */
export function PendingCosignerNote() {
  const { chain, session, run, busy } = useApp();
  const proposed = usePendingCosigner();
  if (!chain || !session || !proposed) return null;
  const me = proposed.toLowerCase() === chain.account.toLowerCase();
  return (
    <Callout tone="gold" icon="wallet">
      <p className="small">
        {me ? (
          <>
            <b>This wallet was proposed as the new cosigner of PQ #{session.accountId.toString()}.</b> It takes over signing only after
            you accept the role (one wallet transaction). Until then the current cosigner stays in charge.
          </>
        ) : (
          <>
            <b>Cosigner change pending.</b> <span className="mono">{proposed}</span> was proposed and has not accepted yet. The current
            cosigner stays in charge until it does; proposing another address from Security replaces this proposal.
          </>
        )}
      </p>
      {me && (
        <Button
          size="sm"
          variant="secondary"
          icon="check"
          loading={!!busy?.startsWith("Accept cosigner role")}
          disabled={!!busy}
          onClick={() =>
            void run("Accept cosigner role", async (step) => {
              if (!(await acceptCosignerIfPending(chain, session.accountId, step))) throw new Error("This wallet is no longer the proposed cosigner.");
            })
          }
        >
          Accept cosigner role
        </Button>
      )}
    </Callout>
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
            {usage.low && (
              <p className="hint warn">
                {fmtInt(usage.used)} signatures used (warning from {fmtInt(LEAF_WARN_USED)}). Consider rotating the key soon (below). The last {LEAF_RESERVE} one-time keys are
                kept for the rotation, so ordinary actions stop {LEAF_RESERVE} signatures before the end.
              </p>
            )}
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
          <li>During that period your current key can cancel it. A pending recovery shows up at the top of every vault tab.</li>
          <li>The code is not stored anywhere by Qwaddle. Keep it offline.</li>
        </ul>
      </div>
    </section>
  );
}

/** "1 listing" / "3 listings". */
const listingsText = (n: number) => `${n} listing${n === 1 ? "" : "s"}`;

function RotateKey({ listed }: { listed?: number }) {
  const { chain, session, setSession, run, busy, notify } = useApp();
  const c = chain!;
  const s = session!;
  const acct = useOnchainAccount();
  const usage = acct ? keyUsage(s, acct) : null;
  const [confirming, setConfirming] = useState(false);
  const impact = listingImpact(listed);

  async function rotate() {
    const ending = listed;
    const ok = await run("Rotate key", async (step) => {
      const key = await rotateKey(c, s.key, s.master, s.accountId, step);
      setSession({ ...s, key });
    });
    setConfirming(false);
    if (ok && ending === undefined) {
      notify("ok", "Open listings ended", "Any listings you had ended with the old key. List the items again from your vault.", { sticky: true });
    } else if (ok && ending !== undefined && ending > 0) {
      notify("ok", `Your ${listingsText(ending)} ended`, "List the items again from your vault; new listings use the new key.", { sticky: true });
    }
  }

  return (
    <section className={`panel ${usage?.low ? "vs-warn" : ""}`} aria-labelledby="vs-rot-h">
      <PanelHead icon="refresh" title="Rotate key" id="vs-rot-h" aside={usage?.low ? <Badge tone="soon">Recommended</Badge> : undefined} />
      <div className="panel-b stack">
        <p className="small muted">
          Moves the account to a fresh tree of 1,024 one-time keys derived from the same secret. Do this before the meter in your account
          reaches the end. Your items and balance stay where they are. Open listings end and need to be listed again with the new key.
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
          onClick={() => (impact.confirm ? setConfirming(true) : void rotate())}
        >
          Rotate key
        </Button>
      </div>
      <Modal
        open={confirming}
        size="sm"
        title="Rotate key"
        dismissible={!busy}
        onClose={() => setConfirming(false)}
        footer={
          <>
            <Button size="lg" disabled={!!busy} onClick={() => setConfirming(false)}>
              Keep current key
            </Button>
            <Button size="lg" variant="primary" icon="refresh" loading={busy?.startsWith("Rotate key")} disabled={!!busy} onClick={() => void rotate()}>
              {listed === undefined ? "Rotate key" : `Rotate and end ${listingsText(listed)}`}
            </Button>
          </>
        }
      >
        <Callout tone="feet" icon="alert">
          {listed === undefined
            ? "Your open listings could not be counted right now. Any open listings will end."
            : `${listingsText(listed)} will end.`}{" "}
          Listings are signed with the current key, so a new key cancels them. You can list the items again right after.
        </Callout>
      </Modal>
    </section>
  );
}

function ChangeCosigner({ listed }: { listed?: number }) {
  const { chain, session, run, version, busy } = useApp();
  const c = chain!;
  const s = session!;
  const [cosigner, setCosigner] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [checked, setChecked] = useState(false);
  const [pending, setPending] = useState(false);
  const { data: proposed } = useLoad(() => pendingCosignerOf(c, s.accountId), [c, s.accountId, version]);
  const v = cosigner.trim();
  const valid = isAddress(v) && v.toLowerCase() !== zeroAddress;
  const same = valid && v.toLowerCase() === c.account.toLowerCase();
  const error = v && !isAddress(v) ? "Not a valid address (0x followed by 40 hex characters, checksum must match)." : same ? "This is already the cosigner." : null;
  const impact = listingImpact(listed);
  const proposedIsMe = !!proposed && proposed.toLowerCase() === c.account.toLowerCase();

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
      <PanelHead icon="swap" title="Change cosigner wallet" id="vs-cos-h" aside={proposed ? <Badge tone="soon">Change pending</Badge> : undefined} />
      <div className="panel-b stack">
        <p className="small muted">
          This proposes a new wallet. The new wallet must connect here and accept the role before it can send transactions; until then
          this wallet stays the cosigner. Open listings end once the change goes through.
        </p>
        {proposed && (
          <Callout tone="gold" icon="wallet">
            <p>
              Cosigner change pending: <span className="mono">{proposed}</span>{" "}
              {proposedIsMe ? "is this wallet." : "has not accepted yet."} Proposing another address replaces this one.
            </p>
            {proposedIsMe && (
              <Button
                size="sm"
                variant="secondary"
                icon="check"
                loading={!!busy?.startsWith("Accept cosigner role")}
                disabled={!!busy}
                onClick={() =>
                  void run("Accept cosigner role", async (step) => {
                    if (!(await acceptCosignerIfPending(c, s.accountId, step))) throw new Error("This wallet is no longer the proposed cosigner.");
                  })
                }
              >
                Accept cosigner role
              </Button>
            )}
          </Callout>
        )}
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
          This proposes the wallet below. The account moves only after that wallet connects here and accepts the role; until then this
          wallet stays the cosigner. Once it moves, {impact.confirm ? `${impact.text} end` : "any open listings end"}, and if you
          cannot connect the new wallet, only the recovery code can bring the account back.
        </Callout>
        <div className="vs-addr mono">{valid ? getAddress(v) : v}</div>
        <Checkbox checked={checked} onChange={setChecked}>
          I control this wallet and can connect it here.
        </Checkbox>
        <p className="small muted">You propose this with one signature from your vault key and your current wallet.</p>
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
  // Finalize is disabled only after a successful read; after a failed check the vault itself
  // refuses an early finalize, so the button stays usable.
  const { data: raw } = useLoad(
    () =>
      id
        ? Promise.all([readAccount(c, id), pendingRecovery(c, id), c.publicClient.getBlock()])
            .then(([a, r, b]) => ({
              id: accountId,
              failed: false as const,
              exists: a.cosigner.toLowerCase() !== zeroAddress,
              readyAt: r.readyAt,
              newCosigner: r.newCosigner,
              now: b.timestamp,
            }))
            // A failed read is "could not check", never "no such account".
            .catch(() => ({ id: accountId, failed: true as const }))
        : null,
    [c, accountId, version],
  );
  // useLoad keeps the previous answer while a new number loads: only trust one for this number.
  const status = raw && raw.id === accountId && id !== null ? raw : null;
  const failed = status?.failed === true;
  const known = status && !status.failed ? status : null;
  // Chain time, not the local clock (they differ on test chains).
  const ready = !!known && known.readyAt > 0n && known.now >= known.readyAt;

  return (
    <section className="panel vs-recover" aria-labelledby="vs-recover-h">
      <PanelHead icon="key" title="Recover an account" id="vs-recover-h" />
      <div className="panel-b stack">
        <p className="small muted">
          Lost your wallet or your PQ key? Connect a <b>new</b> wallet, enter the recovery code you wrote down and choose a password for
          the new key. After the waiting period{delay !== undefined ? ` (${fmtDuration(delay)})` : ""}, finalize it from this new wallet
          and the account moves to the new wallet and key. Until then the old key can cancel. Finalizing ends the account's open listings.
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
            error={
              known && !known.exists
                ? "No account with this number."
                : failed
                  ? `Could not check PQ #${accountId} right now (network). Retrying…`
                  : undefined
            }
            hint={
              known && known.exists && known.readyAt > 0n
                ? ready
                  ? "Recovery is ready to finalize."
                  : `Recovery pending until ${fmtDate(known.readyAt)}.`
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
          disabledReason={
            known && known.readyAt > 0n && !ready ? `Ready after ${fmtDate(known.readyAt)}` : known && !ready ? "No recovery is pending for this account" : undefined
          }
          onClick={() => run("Finalize recovery", () => finalizeRecovery(c, BigInt(accountId)))}
        >
          Finalize recovery
        </Button>
      </div>
    </section>
  );
}
