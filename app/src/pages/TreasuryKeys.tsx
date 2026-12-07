/**
 * Treasury key setup (#/admin/treasury-keys). Used by the owner BEFORE a deployment.
 *
 * Works without a wallet, without the admin role and without a deployment file: it only
 * generates keys in this browser. Secrets never leave the page except as the encrypted
 * key file the user downloads; the recovery master is shown once as a recovery code.
 * Both are dropped from state (and the bytes zeroed) once the user confirms the backups.
 */
import { useEffect, useRef, useState } from "react";
import { getAddress, isAddress, zeroAddress } from "viem";
import { downloadKeyFile, formatRecoveryCode, type KeyFile } from "../lib/keystore";
import { TREASURY_ACCOUNT_ID, generateTreasuryKeys } from "../lib/treasury";
import { RecoveryCode } from "../components/KeyPanel";
import { Button, ButtonLink, Callout, Checkbox, Field, Icon, Input, KeyValues, Kicker } from "../components/ui";

/** The chain this site build talks to. Only used for a warning: the field starts empty. */
const SITE_CHAIN = String(import.meta.env.VITE_CHAIN_ID ?? 31337);

const KNOWN_CHAINS: Record<string, string> = {
  "4663": "Robinhood Chain",
  "46630": "Robinhood Chain testnet",
  "31337": "Local dev chain",
};

function checkVault(raw: string): { addr: string | null; error: string | null; hint: string | null } {
  const v = raw.trim();
  if (!v) return { addr: null, error: null, hint: null };
  if (!/^0x[0-9a-fA-F]{40}$/.test(v)) return { addr: null, error: "Not a valid address: 0x followed by 40 hex characters.", hint: null };
  if (!isAddress(v)) return { addr: null, error: "The checksum does not match. Copy the address again from the deploy output.", hint: null };
  if (v.toLowerCase() === zeroAddress) return { addr: null, error: "The zero address cannot be used.", hint: null };
  const lower = v === v.toLowerCase() || v === `0x${v.slice(2).toUpperCase()}`;
  return {
    addr: getAddress(v),
    error: null,
    hint: lower ? "Valid, but all one case, so there is no checksum to verify. Double-check it against the deploy output." : "Checksum matches.",
  };
}

const STEPS = ["Build the main key", "Build the recovery key", "Encrypt the key file", "Check the key file"] as const;
const STEP_INDEX = { main: 0, recovery: 1, encrypt: 2, check: 3 } as const;

/** Values safe to keep on screen: public keys and what they are bound to. */
interface PublicPart {
  chainId: number;
  vault: string;
  mainPub: string;
  recoveryPub: string;
}

export function TreasuryKeys() {
  // Starts empty on purpose: the keys are bound to the chain, and the owner may run this on
  // the testnet site to make mainnet keys. A silently prefilled 46630 would make keys that can
  // never sign on mainnet, and nothing in the public keys would show it.
  const [chainId, setChainId] = useState("");
  const [vault, setVault] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [pub, setPub] = useState<PublicPart | null>(null);
  // Secrets: the encrypted key file and the raw recovery master, until the user confirms.
  const [file, setFile] = useState<KeyFile | null>(null);
  const [recovery, setRecovery] = useState<Uint8Array | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const [wroteCode, setWroteCode] = useState(false);
  const [finished, setFinished] = useState(false);

  // Zero the recovery bytes if the page is left before the user finishes. `mounted` also
  // covers leaving while the keys are still being built (see generate()).
  const recRef = useRef<Uint8Array | null>(null);
  const mounted = useRef(true);
  recRef.current = recovery;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      recRef.current?.fill(0);
    };
  }, []);

  const chainNum = Number(chainId);
  const chainOk = /^\d+$/.test(chainId) && Number.isSafeInteger(chainNum) && chainNum > 0;
  const v = checkVault(vault);
  const short = password.length > 0 && password.length < 10;
  const mismatch = password2 !== "" && password !== password2;
  const ready = chainOk && !!v.addr && password.length >= 10 && password === password2 && progress === null;

  async function generate() {
    if (!ready || !v.addr) return;
    setError(null);
    setProgress(0);
    try {
      const keys = await generateTreasuryKeys(chainNum, v.addr, password, (s) => {
        if (mounted.current) setProgress(STEP_INDEX[s]);
      });
      if (!mounted.current) {
        // The page was left while the keys were built: drop them, nothing was shown or saved.
        keys.recovery.fill(0);
        return;
      }
      setPub({ chainId: keys.chainId, vault: keys.vault, mainPub: keys.mainPub, recoveryPub: keys.recoveryPub });
      setFile(keys.file);
      setRecovery(keys.recovery);
      setDownloaded(false);
      setWroteCode(false);
      // The password is only needed to encrypt; do not keep it around.
      setPassword("");
      setPassword2("");
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (mounted.current) setProgress(null);
    }
  }

  function finish() {
    recovery?.fill(0);
    setRecovery(null);
    setFile(null);
    setFinished(true);
  }

  function startOver() {
    recovery?.fill(0);
    setRecovery(null);
    setFile(null);
    setPub(null);
    setFinished(false);
    setVault("");
    setChainId("");
  }

  const chainLabel = (id: number) => `${KNOWN_CHAINS[String(id)] ?? "Chain"} (${id})`;
  const envBlock = pub
    ? `TREASURY_CHAIN_ID=${pub.chainId}\nTREASURY_MAIN_PUB=${pub.mainPub}\nTREASURY_RECOVERY_PUB=${pub.recoveryPub}\nTREASURY_VAULT=${pub.vault}`
    : "";
  const otherChain = chainOk && chainId !== SITE_CHAIN;

  return (
    <div className="page admin-page ad-narrow tk-page">
      <div className="ad-head">
        <div className="ttl">
          <Kicker tone="gold">Admin · before deployment</Kicker>
          <h1 className="h-lg">Treasury keys</h1>
          <p className="muted">
            Creates the post-quantum keys of the treasury account (PQ #{TREASURY_ACCOUNT_ID}) in this browser. Only the two public keys go into
            the deployment. Nothing here is sent over the network, and no wallet is needed.
          </p>
        </div>
      </div>

      {!pub && (
        <section className="panel" aria-labelledby="tk-form-h">
          <div className="panel-b stack">
            <h2 className="h-sm" id="tk-form-h">
              1. Where the keys will be used
            </h2>
            <p className="small muted">
              Keys are bound to one chain and one vault address. Run the deploy script once without treasury keys: it stops and prints the
              address the vault will get. Paste that address here. Keys made for another chain or address will not work, and the public keys
              do not show which chain they were made for, so pick the chain carefully.
            </p>
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                void generate();
              }}
            >
              <Field
                label="Chain ID"
                error={chainId && !chainOk ? "Enter a positive whole number." : undefined}
                hint={chainOk ? chainLabel(chainNum) : "The chain the vault will be deployed on. Pick one below or type it."}
              >
                {(id, d) => (
                  <Input
                    id={id}
                    aria-describedby={d}
                    inputMode="numeric"
                    icon="layers"
                    placeholder="4663 or 46630"
                    value={chainId}
                    invalid={!!chainId && !chainOk}
                    onChange={(e) => setChainId(e.target.value.trim())}
                  />
                )}
              </Field>
              <div className="row wrap-row" role="group" aria-label="Choose the chain">
                {(["4663", "46630"] as const).map((c) => (
                  <Button key={c} type="button" size="sm" variant={chainId === c ? "primary" : "secondary"} aria-pressed={chainId === c} onClick={() => setChainId(c)}>
                    {chainLabel(Number(c))}
                  </Button>
                ))}
              </div>
              {otherChain && (
                <Callout tone="danger" icon="alert">
                  This site runs on {chainLabel(Number(SITE_CHAIN))}, but the keys will be made for {chainLabel(chainNum)}. That is right only if
                  the vault will be deployed on {chainLabel(chainNum)}. Keys made for the wrong chain cannot be used, and the treasury would be lost.
                </Callout>
              )}
              <Field label="Vault address (from the deploy script)" error={v.error} hint={v.hint}>
                {(id, d) => (
                  <Input
                    id={id}
                    aria-describedby={d}
                    mono
                    icon="vault"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="0x…"
                    value={vault}
                    invalid={!!v.error}
                    onChange={(e) => setVault(e.target.value)}
                  />
                )}
              </Field>
              <h2 className="h-sm">2. Password for the key file</h2>
              <Field
                label="Password (10+ characters)"
                error={short ? `${10 - password.length} more character${10 - password.length === 1 ? "" : "s"} needed.` : undefined}
                hint={
                  !short
                    ? "It encrypts the treasury key file. Nobody can reset it for you. Do not let the browser save it: a saved password sits on the same computer as the key file."
                    : undefined
                }
              >
                {(id, d) => (
                  <Input id={id} aria-describedby={d} type="password" icon="lock" autoComplete="off" value={password} invalid={short} onChange={(e) => setPassword(e.target.value)} />
                )}
              </Field>
              <Field label="Repeat password" error={mismatch ? "Passwords do not match." : undefined}>
                {(id, d) => (
                  <Input id={id} aria-describedby={d} type="password" icon="lock" autoComplete="off" value={password2} invalid={mismatch} onChange={(e) => setPassword2(e.target.value)} />
                )}
              </Field>
              <Button type="submit" variant="primary" size="lg" icon="key" loading={progress !== null} disabled={!ready}>
                Generate treasury keys
              </Button>
            </form>
            {progress !== null && (
              <ol className="vo-progress" aria-label="Progress">
                {STEPS.map((s, i) => {
                  const state = i < progress ? "done" : i === progress ? "now" : "";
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
            )}
            {progress !== null && <p className="small muted">Building each key takes a few seconds. Keep this tab open.</p>}
            {error && (
              <p className="hint err" role="alert">
                {error}
              </p>
            )}
          </div>
        </section>
      )}

      {pub && (
        <section className="panel" aria-labelledby="tk-pub-h">
          <div className="panel-b stack">
            <h2 className="h-sm" id="tk-pub-h">
              Public keys for the deployment
            </h2>
            <KeyValues
              rows={[
                { k: "Chain", v: chainLabel(pub.chainId) },
                { k: "Vault", v: <span className="mono tk-wrap">{pub.vault}</span> },
                { k: "Account", v: `PQ #${TREASURY_ACCOUNT_ID} (treasury)` },
              ]}
            />
            <CopyValue label="TREASURY_MAIN_PUB" value={pub.mainPub} />
            <CopyValue label="TREASURY_RECOVERY_PUB" value={pub.recoveryPub} />
            <CopyValue label="TREASURY_CHAIN_ID" value={String(pub.chainId)} />
            <CopyValue label="All four deploy settings" value={envBlock} pre />
            <p className="small muted">
              These are public. Send all four to whoever runs the deployment. They only work for the chain and vault address above; the deploy
              script refuses to run when TREASURY_CHAIN_ID is not the chain it deploys on.
            </p>
          </div>
        </section>
      )}

      {pub && !finished && file && recovery && (
        <section className="panel" aria-labelledby="tk-save-h">
          <div className="panel-b stack">
            <h2 className="h-sm" id="tk-save-h">
              Save the two backups
            </h2>
            <Callout tone="danger" icon="alert">
              Keep the key file and its password safe, and write the recovery code on paper. They are not stored anywhere else. If the key file
              or its password is lost, only the recovery code can move the treasury to a new key. If both are lost, the treasury and everything
              in it are lost for good.
            </Callout>

            <h3 className="h-sm">Key file (main key, encrypted)</h3>
            <p className="small muted">
              After the deployment, open the Vault page with the treasury's cosigner wallet, choose Import key file and pick this file. It unlocks
              PQ #{TREASURY_ACCOUNT_ID} with the password you just set. The file name carries the chain ID
              (qwaddle-treasury-key-{file.chainId}-{TREASURY_ACCOUNT_ID}.json): check that it is the chain you deploy on.
            </p>
            <div className="row wrap-row">
              <Button
                variant={downloaded ? "secondary" : "primary"}
                icon="download"
                onClick={() => {
                  downloadKeyFile(file, { records: false, name: `qwaddle-treasury-key-${file.chainId}-${TREASURY_ACCOUNT_ID}.json` });
                  setDownloaded(true);
                }}
              >
                {downloaded ? "Download again" : "Download key file"}
              </Button>
              {downloaded && (
                <span className="hint">
                  <Icon name="check" size="sm" /> Downloaded. Keep a copy off this computer too.
                </span>
              )}
            </div>

            <h3 className="h-sm">Recovery code (recovery key)</h3>
            <p className="small muted">
              Shown once. Write it on paper and keep it apart from the key file. With the recovery code a new wallet and key can take over the
              treasury after the waiting period; the main key can cancel that during the wait.
            </p>
            <RecoveryCode code={formatRecoveryCode(recovery)} />
            <Checkbox checked={wroteCode} onChange={setWroteCode}>
              I wrote the recovery code down
            </Checkbox>
            <Button
              variant="primary"
              size="lg"
              icon="shield"
              disabled={!downloaded || !wroteCode}
              disabledReason={!downloaded ? "Download the key file first" : !wroteCode ? "Confirm you wrote the code down" : undefined}
              onClick={finish}
            >
              Done: clear the secrets from this page
            </Button>
          </div>
        </section>
      )}

      {pub && finished && (
        <Callout tone="aurora" icon="check">
          The secrets were cleared from this page. Only the public keys above remain. Next: use them for the deployment, then import the key file
          on the Vault page after the deployment.
        </Callout>
      )}

      <div className="row wrap-row">
        <ButtonLink to="/admin" variant="ghost" icon="left">
          Back to Admin
        </ButtonLink>
        {pub && finished && (
          <Button variant="ghost" icon="refresh" onClick={startOver}>
            Make keys for another vault
          </Button>
        )}
      </div>
    </div>
  );
}

function CopyValue({ label, value, pre }: { label: string; value: string; pre?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="tk-copy">
      <div className="row between">
        <span className="kicker plain">{label}</span>
        <Button
          size="sm"
          variant="secondary"
          icon={copied ? "check" : "copy"}
          aria-label={`Copy ${label}`}
          onClick={() =>
            void navigator.clipboard?.writeText(value).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1400);
            })
          }
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      {pre ? <pre className="mono tk-wrap tk-val">{value}</pre> : <code className="mono tk-wrap tk-val">{value}</code>}
    </div>
  );
}
