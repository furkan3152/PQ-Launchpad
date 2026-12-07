/**
 * Trade dialogs shared by the collection, item and vault pages.
 *
 * - BuyModal: fixed-price purchase into the buyer's vault account (wallet pays).
 * - ListModal: list, or edit the price (cancel + relist: two vault signatures).
 * - CancelListingModal: cancel an active listing (one vault signature).
 * - TransferModal: move the item to another vault account (one vault signature).
 * - UnvaultModal: withdraw the item to the connected wallet (one vault signature).
 * - DepositNftModal: put an item from the connected wallet back into a vault account
 *   (wallet only: approve + depositNFT, no vault signature).
 *
 * Every vault operation goes through lib/session.execute (LMS one-time signature +
 * cosigner wallet) wrapped in run() for the toast and busy state.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { encodeAbiParameters, formatEther, type Address, type Hex } from "viem";
import { vaultAbi } from "../abi.generated";
import { useApp, useGate } from "../state";
import { explain, onTx, type Reader } from "../lib/chain";
import { ethInputError, ethInputText as ethInput, groupInt, parseEthInput } from "../lib/ethText";
import { OpType } from "../lib/digest";
import { LEAF_WARN_USED, hasKeyFile, leavesLeft } from "../lib/keystore";
import { accountsOfWallet, buy, depositNft, execute, LEAVES, readAccount, vaultApproved } from "../lib/session";
import { readCollection, tokenState, type Collection, type Listing } from "../lib/market";
import { readLaunchInfo } from "../lib/gate";
import {
  Button,
  ButtonLink,
  Callout,
  Celebrate,
  Checkbox,
  CollectionName,
  Field,
  Icon,
  Input,
  KeyValues,
  Modal,
  PriceInput,
  Qelvin,
  Skeleton,
  TokenImg,
  eth,
  ethExact,
  short,
  useLoad,
} from "./ui";

// ------------------------------------------------------------------ shared helpers

const BPS = 10_000n;
const feeMemo = new Map<string, Promise<number>>();

/** Marketplace fee in basis points (immutable on the vault, so cached for the session). */
export function marketFeeBps(r: Reader): Promise<number> {
  const k = `${r.chainId}:${r.deployment.vault.toLowerCase()}`;
  let p = feeMemo.get(k);
  if (!p) {
    p = r.publicClient.readContract({ address: r.deployment.vault, abi: vaultAbi, functionName: "MARKET_FEE_BPS" }).then(Number);
    feeMemo.set(k, p);
    p.catch(() => feeMemo.delete(k));
  }
  return p;
}

/** "1%", "2.5%" from basis points. */
export const bpsPct = (bps: number) => `${(bps / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

/** Exact payout split, mirroring QwaddleVault.buy() (integer division per part). */
export function payout(price: bigint, feeBps: number, royaltyBps: number) {
  const fee = (price * BigInt(feeBps)) / BPS;
  const royalty = (price * BigInt(royaltyBps)) / BPS;
  return { fee, royalty, receive: price - fee - royalty };
}

export { parseEthInput };

/** Network fee estimates: up to 8 decimals (an estimate, not an amount anyone sets). */
function ethFee(wei: bigint) {
  const [i = "0", d = ""] = formatEther(wei).split(".");
  const dd = d.slice(0, 8).replace(/0+$/, "");
  if (!dd && wei > 0n && i === "0") return "<0.00000001";
  return `${groupInt(i)}${dd ? `.${dd}` : ""}`;
}

const enc = (col: Address, id: bigint, t: "uint256" | "address", v: bigint | Address) =>
  encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: t }], [col, id, v as never]);

/** One-time signatures left on the unlocked vault key; null while loading or locked. */
export function useSignaturesLeft() {
  const { chain, session, version } = useApp();
  const { data } = useLoad(
    () =>
      chain && session
        ? readAccount(chain, session.accountId).then((a) => leavesLeft(session.key.keyId, a.nextLeaf))
        : null,
    [chain, session, version],
  );
  return chain && session ? (data ?? null) : null;
}

type Phase = "idle" | "sign" | "wallet" | "submitted" | "done";

interface Op {
  label: string;
  op: OpType;
  data: Hex;
}

/**
 * Runs vault operations one after another through run(), tracking the current
 * step for the in-dialog progress view and keeping the error text for inline display.
 */
function useVaultOps() {
  const { chain, session, run } = useApp();
  const [phase, setPhase] = useState<Phase>("idle");
  const [index, setIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // A click queued before React re-renders must not start a second run.
  const busy = useRef(false);
  // A retry can finish after the dialog was closed; its success callback must not act then.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  /**
   * Runs `ops` in order. `onOpDone(i)` fires after op i lands; `onOk` fires once all ops
   * have landed, whether on the first run or on a retry from the toast. The toast's Retry
   * resumes at the first op that has not landed, so a finished step is never sent again,
   * and the dialog's phase follows the retried run (success screen, or idle with the error).
   */
  const exec = async (label: string, ops: Op[], opts: { onOpDone?: (i: number) => void; onOk?: () => void } = {}) => {
    if (!chain || !session || busy.current) return false;
    busy.current = true;
    setIndex(0);
    let next = 0;
    const settle = (ok: boolean) => {
      busy.current = false;
      setPhase(ok ? "done" : "idle");
      if (ok && mounted.current) opts.onOk?.();
    };
    // Also runs on the toast's Retry, after the first run has settled.
    const attempt = async (step: (s: string) => void) => {
      busy.current = true;
      setError(null);
      const off = onTx((e) => setPhase(e.phase === "wallet" ? "wallet" : "submitted"));
      try {
        for (; next < ops.length; next++) {
          const op = ops[next]!;
          setIndex(next);
          setPhase("sign");
          await execute(chain, session.key, session.accountId, op.op, op.data, (s) => {
            step(ops.length > 1 ? `${op.label}: ${s}` : s);
            if (/^Signing/.test(s)) setPhase("sign");
          });
          opts.onOpDone?.(next);
        }
        setError(null);
      } catch (e) {
        setError(next > 0 ? partialText(ops, next, e) : explain(e));
        setPhase("idle");
        throw e;
      } finally {
        off();
      }
    };
    const ok = await run(label, attempt, { onRetried: settle });
    settle(ok);
    return ok;
  };
  return { phase, index, error, exec, pending: phase !== "idle" && phase !== "done" };
}

/** Error text when some steps of a multi-step operation landed and a later one did not. */
function partialText(ops: Op[], failedAt: number, e: unknown) {
  const landed = ops
    .slice(0, failedAt)
    .map((o) => o.label)
    .join(", ");
  return `${landed} went through on chain. ${ops[failedAt]!.label} did not: ${explain(e)}`;
}

/** Numbered step list ("1 Sign with vault key → 2 Confirm in wallet"). */
function StepList({ steps, active, done }: { steps: ReactNode[]; active: number; done?: boolean }) {
  return (
    <ol className="tm-steps px-frame" aria-label="Progress">
      {steps.map((s, i) => {
        const state = done || i < active ? "done" : i === active ? "now" : "";
        return (
          <li key={i} className={state} aria-current={state === "now" ? "step" : undefined}>
            <span className="n" aria-hidden>
              {state === "done" ? <Icon name="check" size="sm" /> : i + 1}
            </span>
            <span>{s}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Step list while a signed operation runs, with Qelvin waddling along. */
function PendingSteps({ steps, active }: { steps: ReactNode[]; active: number }) {
  return (
    <div className="tm-pending">
      <Qelvin pose="walk" size={80} />
      <StepList steps={steps} active={active} />
    </div>
  );
}

/** Success moment: the item in a small ice frame with a snow burst, and a happy Qelvin. */
function SuccessHero({ col, tokenId, title, children }: { col: Collection | undefined; tokenId: bigint; title: string; children?: ReactNode }) {
  return (
    <div className="tm-hero">
      <div className="tm-hero-art">
        <Celebrate>
          <span className="tm-hero-frame">{col ? <TokenImg col={col} id={tokenId} /> : <Skeleton h="100%" />}</span>
        </Celebrate>
        <Qelvin pose="happy" size={80} className="tm-hero-qv" />
      </div>
      <div className="tm-hero-t">
        <span className="tm-hero-k">{title}</span>
        <span className="tm-hero-n truncate">
          {col?.name ?? "Item"} <span className="tm-num">#{tokenId.toString()}</span>
        </span>
        {children}
      </div>
    </div>
  );
}

/** Steps for a series of signed vault operations. */
function opSteps(ops: string[], index: number, phase: Phase) {
  const steps: string[] = [];
  for (const l of ops) {
    const pre = ops.length > 1 ? `${l}: ` : "";
    steps.push(`${pre}Sign with your vault key`, `${pre}Confirm in your wallet`);
  }
  const within = phase === "sign" ? 0 : 1;
  return { steps, active: phase === "done" ? steps.length : index * 2 + within };
}

/** Thumb + name + collection, with an optional right-hand column. */
function ItemSummary({ col, tokenId, right }: { col: Collection | undefined; tokenId: bigint; right?: ReactNode }) {
  return (
    <div className="tm-item px-frame">
      <span className="tm-thumb">{col ? <TokenImg col={col} id={tokenId} /> : <Skeleton h="100%" />}</span>
      <div className="tm-item-t">
        <div className="tm-item-n truncate">
          {col?.name ?? <Skeleton w={120} />} <span className="tm-num">#{tokenId.toString()}</span>
        </div>
        {col && (
          <div className="tm-item-c">
            <CollectionName col={col} sealSize="sm" />
          </div>
        )}
      </div>
      {right && <div className="tm-item-r">{right}</div>}
    </div>
  );
}

/** Footer content when the wallet is not connected or the vault is locked; null when ready. */
function vaultGate({ chain, session, connectWallet }: ReturnType<typeof useApp>, onClose: () => void, verb: string): ReactNode {
  if (!chain)
    return (
      <>
        <Button size="lg" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button size="lg" variant="primary" icon="wallet" data-autofocus onClick={() => void connectWallet()}>
          Connect wallet
        </Button>
      </>
    );
  if (!session)
    return (
      <>
        <Button size="lg" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <ButtonLink size="lg" to="/me" variant="primary" icon="key" data-autofocus onClick={onClose}>
          {hasKeyFile(chain.chainId, chain.deployment.vault) ? "Unlock" : "Create a"} vault to {verb}
        </ButtonLink>
      </>
    );
  return null;
}

/** Signature budget note shown before a signed action. */
function SignatureNote({ uses, children }: { uses: number; children?: ReactNode }) {
  const left = useSignaturesLeft();
  const low = left !== null && LEAVES - left >= LEAF_WARN_USED;
  const count = uses === 1 ? "a one-time signature" : `${uses} one-time signatures`;
  return (
    <div className={`tm-note px-frame ${low ? "low" : ""}`}>
      <Qelvin pose="shield" size={40} className="tm-note-qv" />
      <span>
        {children} You approve this with {count} from your vault key and your wallet.{" "}
        {left !== null && (
          <>
            <b className="num">{left.toLocaleString("en-US")}</b> of {LEAVES.toLocaleString("en-US")} signatures left.
          </>
        )}
        {low && (
          <>
            {" "}
            Consider rotating your key soon.{" "}
            <a className="link" href="#/vault/security">
              Rotate key
            </a>
          </>
        )}
      </span>
    </div>
  );
}

// ------------------------------------------------------------------ buy

export interface BuyModalProps {
  address: Address;
  tokenId: bigint;
  listing: Listing;
  /** Called when the dialog closes; `bought` is true after a confirmed purchase. */
  onDone: (bought?: boolean) => void;
}

const BUY_STEPS = ["Confirm the payment in your wallet", "Item lands in your vault after 1 confirmation"];

export function BuyModal({ address, tokenId, listing, onDone }: BuyModalProps) {
  const app = useApp();
  const { reader, chain, session, run, version } = app;
  const [agree, setAgree] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  // The listing as last confirmed on-chain; starts with what the caller showed.
  const [live, setLive] = useState<Listing | null>(listing);
  const liveRef = useRef<Listing | null>(listing);
  const [changed, setChanged] = useState(false);
  const primary = useRef<HTMLButtonElement>(null);
  const { data: col } = useLoad<Collection>(() => (reader ? readCollection(reader, address) : null), [reader, address]);

  const [balance, setBalance] = useState<bigint | null>(null);
  useEffect(() => {
    if (!reader || !chain) return;
    let on = true;
    reader.publicClient.getBalance({ address: chain.account }).then((b) => on && setBalance(b), () => undefined);
    return () => {
      on = false;
    };
  }, [reader, chain, version]);

  /** Reads the token's current listing; flags a change against what the buyer agreed to. */
  const recheck = async (): Promise<Listing | null | undefined> => {
    if (!reader) return undefined;
    try {
      const s = await tokenState(reader, address, tokenId);
      const now = s.listing;
      const prev = liveRef.current;
      if (!now || !prev || now.id !== prev.id || now.price !== prev.price) {
        setChanged(!!now || !!prev);
        setAgree(false);
      }
      liveRef.current = now;
      setLive(now);
      return now;
    } catch {
      return undefined;
    }
  };
  useEffect(() => {
    if (phase === "idle") void recheck();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reader, address, tokenId]);

  // Network fee estimate (gas × gas price); "—" when it cannot be estimated.
  const { data: gasCost } = useLoad<bigint | null>(
    () =>
      chain && session && live
        ? Promise.all([
            chain.publicClient.estimateContractGas({
              address: chain.deployment.vault,
              abi: vaultAbi,
              functionName: "buy",
              args: [live.id, session.accountId],
              value: live.price,
              account: chain.account,
            }),
            chain.publicClient.getGasPrice(),
          ]).then(
            ([g, p]) => g * p,
            () => null,
          )
        : null,
    [chain, session, live?.id, live?.price],
  );

  const price = live?.price ?? listing.price;
  const own = !!session && !!live && session.accountId === live.seller;
  const need = price + (gasCost ?? 0n);
  const short_ = balance !== null && balance < need;
  const pending = phase !== "idle" && phase !== "done";

  // A second click queued before the button turns busy must not open a second payment.
  const busy = useRef(false);
  const confirm = async () => {
    if (busy.current || !chain || !session || !live) return;
    busy.current = true;
    const agreed = live;
    // The dialog follows the first run and any retry from the toast: success screen, or
    // back to idle with the error shown.
    const settle = (ok: boolean) => {
      busy.current = false;
      setPhase(ok ? "done" : "idle");
    };
    // Re-read right before paying (also on the toast's Retry): never send a price the
    // buyer did not see, and never pay for a listing that is gone.
    const pay = async () => {
      const now = await recheck();
      if (now === undefined) throw new Error("Could not check the listing. Nothing was sent; try again.");
      if (!now || now.id !== agreed.id || now.price !== agreed.price) {
        const msg = !now
          ? "This item is no longer listed. Someone else bought it or the seller cancelled. Nothing was charged."
          : "The listing changed before you paid. Nothing was charged. Check the new price and confirm again.";
        setError(msg);
        throw Object.assign(new Error(msg), { noRetry: true });
      }
      try {
        await buy(chain, now.id, session.accountId, now.price);
      } catch (e) {
        // Lost a race, or the seller cancelled while the wallet was open: say so plainly.
        const after = await recheck();
        if (after === undefined || (after && after.id === now.id)) {
          setError(explain(e));
          throw e;
        }
        const msg =
          "This item was just sold or the listing was cancelled, so you did not buy it and the price was not charged. If your wallet sent the transaction, only its network fee was spent.";
        setError(msg);
        throw Object.assign(new Error(msg), { noRetry: true });
      }
    };
    const attempt = async () => {
      busy.current = true;
      setError(null);
      setPhase("wallet");
      const off = onTx((e) => setPhase(e.phase === "wallet" ? "wallet" : "submitted"));
      try {
        await pay();
      } finally {
        off();
      }
    };
    const ok = await run(`Buy ${col?.name ?? "item"} #${tokenId}`, attempt, { onRetried: settle });
    settle(ok);
  };

  if (phase === "done")
    return (
      <Modal
        open
        onClose={() => onDone(true)}
        title="Purchase complete"
        footer={
          <>
            <ButtonLink size="lg" to="/vault" onClick={() => onDone(true)}>
              Open vault
            </ButtonLink>
            <Button size="lg" variant="primary" data-autofocus onClick={() => onDone(true)}>
              Done
            </Button>
          </>
        }
      >
        <div className="tm-success">
          <SuccessHero col={col} tokenId={tokenId} title="Yours now">
            <span className="tm-price">
              {ethExact(price)} <small>ETH</small>
            </span>
          </SuccessHero>
          <Callout tone="aurora" icon="vault">
            It's in your vault (PQ #{session?.accountId.toString()}). Moving it needs your vault key and your wallet.
          </Callout>
        </div>
      </Modal>
    );

  const gate = vaultGate(app, () => onDone(false), "buy");

  return (
    <Modal
      open
      onClose={() => onDone(false)}
      title="Complete purchase"
      dismissible={!pending}
      initialFocus={primary}
      footer={
        gate ?? (
          <>
            <Button size="lg" variant="ghost" onClick={() => onDone(false)} disabled={pending}>
              Cancel
            </Button>
            <Button
              ref={primary}
              size="lg"
              variant="primary"
              loading={pending}
              disabled={!live || own || !agree || short_}
              disabledReason={
                !live ? "No longer listed" : own ? "This is your own listing" : short_ ? "Not enough ETH" : !agree ? "Tick the box to confirm" : undefined
              }
              onClick={() => void confirm()}
            >
              {!live ? "No longer available" : short_ ? "Not enough ETH" : "Confirm purchase"}
            </Button>
          </>
        )
      }
    >
      <ItemSummary
        col={col}
        tokenId={tokenId}
        right={
          <>
            <span className="tm-price">
              {ethExact(price)} <small>ETH</small>
            </span>
            <span className="tm-sub">Seller · PQ #{(live ?? listing).seller.toString()}</span>
          </>
        }
      />

      {changed && live && (
        <Callout tone="feet" icon="alert">
          The listing changed while this window was open. The price is now <b>{ethExact(live.price)} ETH</b>. Check the total and confirm again.
        </Callout>
      )}
      {!live && (
        <Callout tone="danger" icon="alert">
          This item is no longer listed. It may have sold or the seller cancelled.
        </Callout>
      )}

      <KeyValues
        rows={[
          { k: "Item price", v: `${ethExact(price)} ETH` },
          { k: "Market fee & creator earnings", v: <span className="muted">Paid by seller</span> },
          { k: "Network fee (est.)", v: gasCost === undefined && chain && session ? <Skeleton w={70} /> : gasCost ? `${ethFee(gasCost)} ETH` : "—" },
          { k: "You pay", v: `${ethExact(price)} ETH`, total: true },
        ]}
      />

      {chain && session && (
        <KeyValues
          rows={[
            {
              k: "Delivered to",
              v: (
                <span className="row tight">
                  <Icon name="vault" size="sm" className="tm-aurora" />
                  Your PQ #{session.accountId.toString()}
                </span>
              ),
            },
            {
              k: "Paying from",
              v: (
                <span className="mono">
                  {short(chain.account)}
                  {balance !== null ? ` · ${eth(balance)} ETH` : ""}
                </span>
              ),
            },
          ]}
        />
      )}

      {short_ && balance !== null && (
        <Callout tone="feet" icon="alert">
          You need {ethExact(need - balance)} ETH more in this wallet{gasCost ? ", including the network fee" : ", plus the network fee"}.
        </Callout>
      )}
      {own && (
        <Callout tone="ice" icon="info">
          This is your own listing. Cancel it from the item page instead.
        </Callout>
      )}

      {chain && session && live && !own && (
        <>
          <Checkbox checked={agree} onChange={setAgree} disabled={pending}>
            I understand on-chain purchases are final.
          </Checkbox>
          {pending ? (
            <PendingSteps steps={BUY_STEPS} active={phase === "submitted" ? 1 : 0} />
          ) : (
            <StepList steps={BUY_STEPS} active={-1} />
          )}
        </>
      )}
      {error && (
        <p className="hint err" role="alert">
          {error}
        </p>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------ list / edit price

export interface MarketContext {
  /** Lowest active listing in the collection, excluding this item. */
  floor: bigint | null;
  lastSale: bigint | null;
  /** Floor of the item's rarest trait (excluding this item), when any is listed. */
  topTrait: { name: string; floor: bigint } | null;
}

export interface ListModalProps {
  col: Collection;
  tokenId: bigint;
  /** The current listing when editing the price (cancel + relist). */
  listing: Listing | null;
  market: MarketContext;
  onDone: (changed?: boolean) => void;
}

export function ListModal({ col, tokenId, listing, market, onDone }: ListModalProps) {
  const app = useApp();
  const { reader, chain, session } = app;
  const [text, setText] = useState(listing ? ethInput(listing.price) : "");
  const [touched, setTouched] = useState(false);
  const [listedAt, setListedAt] = useState<bigint | null>(null);
  // Set once the "Cancel old listing" step of an edit has landed: from then on the item is
  // not listed, so a new attempt only lists (cancelling the closed listing again would fail).
  const [cancelled, setCancelled] = useState(false);
  const old = cancelled ? null : listing;
  const editing = !!old;
  const [runLabels, setRunLabels] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const ops = useVaultOps();
  const { data: feeBps } = useLoad(() => (reader ? marketFeeBps(reader) : null), [reader]);

  const price = parseEthInput(text);
  const invalid = text.trim() !== "" && (price === null || price === 0n);
  const inputError = invalid ? (ethInputError(text) ?? "Enter a price above 0.") : null;
  const same = !!old && price === old.price;
  const floor = market.floor;
  const ratio = price && floor ? Number((price * 10_000n) / floor) / 10_000 : null;
  const far = ratio !== null && (ratio < 0.5 || ratio > 3);
  const split = price && feeBps !== undefined ? payout(price, feeBps, col.royaltyBps) : null;

  const chips = useMemo(() => {
    const c: { key: string; label: string; value: bigint; title: string }[] = [];
    if (floor) c.push({ key: "floor", label: "Floor", value: floor, title: `Collection floor: ${eth(floor)} ETH` });
    if (floor) c.push({ key: "plus", label: "+10%", value: (floor * 11n) / 10n, title: `10% above floor: ${eth((floor * 11n) / 10n)} ETH` });
    if (market.lastSale) c.push({ key: "last", label: "Last sale", value: market.lastSale, title: `Last sale: ${eth(market.lastSale)} ETH` });
    if (market.topTrait)
      c.push({ key: "trait", label: "Trait floor", value: market.topTrait.floor, title: `Floor for ${market.topTrait.name}: ${eth(market.topTrait.floor)} ETH` });
    return c;
  }, [floor, market.lastSale, market.topTrait]);

  const hint =
    invalid && touched ? null : ratio === null ? null : Math.abs(ratio - 1) < 0.005 ? (
      <span>Matches the floor</span>
    ) : ratio > 1 ? (
      <span className="up">{fmtRatio(ratio - 1)} above floor</span>
    ) : (
      <span className="warn">{fmtRatio(1 - ratio)} below floor</span>
    );

  const submit = async () => {
    setTouched(true);
    if (!price || invalid || same) {
      input.current?.focus();
      return;
    }
    setFormError(null);
    let all: Op[];
    try {
      const list: Op = { label: "List", op: OpType.List, data: enc(col.address, tokenId, "uint256", price) };
      all = old
        ? [{ label: "Cancel old listing", op: OpType.Cancel, data: encodeAbiParameters([{ type: "uint256" }], [old.id]) }, { ...list, label: "Relist" }]
        : [list];
    } catch (e) {
      setFormError(explain(e));
      return;
    }
    setRunLabels(all.map((o) => o.label));
    await ops.exec(`${editing ? "Edit price" : "List"} ${col.name} #${tokenId}`, all, {
      onOpDone: (i) => {
        if (all[i]!.op === OpType.Cancel) setCancelled(true);
      },
      onOk: () => setListedAt(price),
    });
  };

  if (ops.phase === "done" && listedAt !== null)
    return (
      <Modal
        open
        onClose={() => onDone(true)}
        title={listing ? "Price updated" : "Listed for sale"}
        footer={
          <Button size="lg" variant="primary" block data-autofocus onClick={() => onDone(true)}>
            View listing
          </Button>
        }
      >
        <div className="tm-success">
          <SuccessHero col={col} tokenId={tokenId} title={listing ? "New price" : "For sale"}>
            <span className="tm-price">
              {ethExact(listedAt)} <small>ETH</small>
            </span>
          </SuccessHero>
          <Callout tone="aurora" icon="check">
            Listed at a fixed price with no expiry. It stays in your vault until it sells, and you can cancel any time.
          </Callout>
        </div>
      </Modal>
    );

  const gate = vaultGate(app, () => onDone(false), "list");
  const progress = opSteps(runLabels, ops.index, ops.phase);

  return (
    <Modal
      open
      onClose={() => onDone(false)}
      title={editing ? "Edit price" : "List for sale"}
      dismissible={!ops.pending}
      initialFocus={gate ? undefined : input}
      footer={
        gate ?? (
          <>
            <Button size="lg" variant="ghost" onClick={() => onDone(false)} disabled={ops.pending}>
              Cancel
            </Button>
            <Button
              size="lg"
              variant="primary"
              loading={ops.pending}
              disabled={!price || invalid || same || feeBps === undefined}
              disabledReason={same ? "That is the current price" : !price ? "Enter a price" : undefined}
              onClick={() => void submit()}
            >
              {editing ? "Sign and update price" : "Sign and list"}
            </Button>
          </>
        )
      }
    >
      <ItemSummary
        col={col}
        tokenId={tokenId}
        right={
          <>
            <span className="tm-sub">
              Floor <b>{floor ? `${eth(floor)} ETH` : "—"}</b>
            </span>
            <span className="tm-sub">
              Last sale <b>{market.lastSale ? `${eth(market.lastSale)} ETH` : "—"}</b>
            </span>
          </>
        }
      />

      {ops.pending ? (
        <PendingSteps steps={progress.steps} active={progress.active} />
      ) : (
        <>
          <Field
            label="Price"
            error={touched && inputError ? inputError : (formError ?? ops.error)}
            hint={!ops.error && !(touched && invalid) && old ? `Current price ${ethExact(old.price)} ETH` : undefined}
          >
            {(id, describedBy) => (
              <div className="stack tight">
                <PriceInput
                  ref={input}
                  id={id}
                  aria-describedby={describedBy}
                  value={text}
                  invalid={touched && invalid}
                  onChange={(e) => setText(e.target.value)}
                  onBlur={() => setTouched(true)}
                  onKeyDown={(e) => e.key === "Enter" && void submit()}
                />
                <div className="tm-quick-row">
                  {chips.length > 0 && (
                    <div className="tm-quick" role="group" aria-label="Quick prices">
                      {chips.map((c) => (
                        <button
                          key={c.key}
                          type="button"
                          title={c.title}
                          aria-pressed={price === c.value}
                          onClick={() => {
                            setText(ethInput(c.value));
                            setTouched(true);
                          }}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  )}
                  {hint && (
                    <span className="tm-hint" aria-live="polite">
                      {hint}
                    </span>
                  )}
                </div>
              </div>
            )}
          </Field>

          {cancelled && (
            <Callout tone="feet" icon="alert">
              Your old listing is closed, so this item is not for sale right now. Sign again to list it at the new price.
            </Callout>
          )}

          {far && floor && (
            <Callout tone="feet" icon="alert">
              This price is {ratio! < 0.5 ? "less than half" : "more than 3×"} the floor ({eth(floor)} ETH). Check it before you sign.
            </Callout>
          )}

          <KeyValues
            rows={[
              { k: "Listing price", v: price ? `${ethExact(price)} ETH` : "—" },
              { k: `Marketplace fee${feeBps !== undefined ? ` (${bpsPct(feeBps)})` : ""}`, v: split ? `− ${ethExact(split.fee)} ETH` : "—" },
              { k: `Creator earnings (${bpsPct(col.royaltyBps)})`, v: split ? `− ${ethExact(split.royalty)} ETH` : "—" },
              { k: "You receive", v: <span className="tm-receive">{split ? `${ethExact(split.receive)} ETH` : "—"}</span>, total: true },
            ]}
          />

          {chain && session && (
            <SignatureNote uses={editing ? 2 : 1}>
              {editing
                ? "Editing the price cancels the current listing and lists again at the new price."
                : "Your item stays in your vault until it sells. Fixed price, no expiry, cancel any time."}
            </SignatureNote>
          )}
        </>
      )}
    </Modal>
  );
}

const fmtRatio = (r: number) => `${(r * 100).toLocaleString("en-US", { maximumFractionDigits: r < 0.1 ? 1 : 0 })}%`;

// ------------------------------------------------------------------ cancel listing

export function CancelListingModal({ col, tokenId, listing, onDone }: { col: Collection; tokenId: bigint; listing: Listing; onDone: (changed?: boolean) => void }) {
  const ops = useVaultOps();
  const app = useApp();
  const { chain, session } = app;
  const progress = opSteps(["Cancel"], ops.index, ops.phase);
  const submit = async () => {
    await ops.exec(
      `Cancel listing ${col.name} #${tokenId}`,
      [{ label: "Cancel", op: OpType.Cancel, data: encodeAbiParameters([{ type: "uint256" }], [listing.id]) }],
      { onOk: () => onDone(true) },
    );
  };
  const gate = vaultGate(app, () => onDone(false), "cancel");
  return (
    <Modal
      open
      size="sm"
      onClose={() => onDone(false)}
      title="Cancel listing"
      dismissible={!ops.pending}
      footer={
        gate ?? (
          <>
            <Button size="lg" variant="ghost" onClick={() => onDone(false)} disabled={ops.pending}>
              Keep listing
            </Button>
            <Button size="lg" variant="danger" loading={ops.pending} data-autofocus onClick={() => void submit()}>
              Cancel listing
            </Button>
          </>
        )
      }
    >
      <ItemSummary col={col} tokenId={tokenId} right={<span className="tm-price">{ethExact(listing.price)} <small>ETH</small></span>} />
      {ops.pending ? (
        <PendingSteps steps={progress.steps} active={progress.active} />
      ) : (
        <>
          <p className="muted">The item stays in your vault and is no longer for sale.</p>
          {chain && session && <SignatureNote uses={1} />}
          {ops.error && (
            <p className="hint err" role="alert">
              {ops.error}
            </p>
          )}
        </>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------ transfer

export function TransferModal({ col, tokenId, listed, onDone }: { col: Collection; tokenId: bigint; listed: boolean; onDone: (changed?: boolean) => void }) {
  const app = useApp();
  const { reader, chain, session } = app;
  const [text, setText] = useState("");
  const [checked, setChecked] = useState(false);
  const [target, setTarget] = useState<{ id: bigint; cosigner: Address } | "missing" | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const ops = useVaultOps();
  const id = /^\d+$/.test(text) ? BigInt(text) : null;
  const self = !!session && id === session.accountId;

  // Look the account up as the user types (debounced): it must exist on-chain.
  useEffect(() => {
    setTarget(null);
    setChecked(false);
    if (!reader || id === null || id === 0n) return;
    let on = true;
    const t = window.setTimeout(() => {
      readAccount(reader, id).then(
        (a) => on && setTarget(a.cosigner === "0x0000000000000000000000000000000000000000" ? "missing" : { id, cosigner: a.cosigner }),
        () => on && setTarget("missing"),
      );
    }, 300);
    return () => {
      on = false;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reader, text]);

  const ok = target !== null && target !== "missing" && !self;
  const submit = async () => {
    if (!ok || !checked) return;
    await ops.exec(
      `Send ${col.name} #${tokenId} to PQ #${target.id}`,
      [{ label: "Send", op: OpType.TransferNft, data: enc(col.address, tokenId, "uint256", target.id) }],
      { onOk: () => onDone(true) },
    );
  };
  const progress = opSteps(["Send"], ops.index, ops.phase);
  const gate = vaultGate(app, () => onDone(false), "send");
  const err =
    id === 0n ? "Account numbers start at 1." : self ? "That is your own account." : target === "missing" ? "No PQ account with that number." : ops.error;

  return (
    <Modal
      open
      onClose={() => onDone(false)}
      title="Send to another vault"
      dismissible={!ops.pending}
      initialFocus={gate ? undefined : input}
      footer={
        gate ?? (
          <>
            <Button size="lg" variant="ghost" onClick={() => onDone(false)} disabled={ops.pending}>
              Cancel
            </Button>
            <Button
              size="lg"
              variant="primary"
              icon="send"
              loading={ops.pending}
              disabled={!ok || !checked}
              disabledReason={!ok ? "Enter an existing account number" : !checked ? "Tick the box to confirm" : undefined}
              onClick={() => void submit()}
            >
              Sign and send
            </Button>
          </>
        )
      }
    >
      <ItemSummary col={col} tokenId={tokenId} />
      {ops.pending ? (
        <PendingSteps steps={progress.steps} active={progress.active} />
      ) : (
        <>
          <Field
            label="PQ account number"
            error={err}
            hint={ok ? `PQ #${target.id} · cosigner ${short(target.cosigner)}` : "The item moves straight into that PQ account."}
          >
            {(fid, describedBy) => (
              <Input
                ref={input}
                id={fid}
                aria-describedby={describedBy}
                icon="vault"
                mono
                inputMode="numeric"
                autoComplete="off"
                placeholder="e.g. 12"
                value={text}
                invalid={!!err && !ops.error}
                onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 12))}
              />
            )}
          </Field>
          {listed && (
            <Callout tone="ice" icon="info">
              Sending closes your current listing.
            </Callout>
          )}
          {ok && (
            <Checkbox checked={checked} onChange={setChecked}>
              I checked the account number. Transfers can't be undone.
            </Checkbox>
          )}
          {chain && session && <SignatureNote uses={1} />}
        </>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------ unvault

export function UnvaultModal({ col, tokenId, listed, onDone }: { col: Collection; tokenId: bigint; listed: boolean; onDone: (changed?: boolean) => void }) {
  const app = useApp();
  const { chain, session } = app;
  const [checked, setChecked] = useState(false);
  const ops = useVaultOps();
  const submit = async () => {
    if (!chain || !checked) return;
    await ops.exec(
      `Withdraw ${col.name} #${tokenId}`,
      [{ label: "Withdraw", op: OpType.UnvaultNft, data: enc(col.address, tokenId, "address", chain.account) }],
      { onOk: () => onDone(true) },
    );
  };
  const progress = opSteps(["Withdraw"], ops.index, ops.phase);
  const gate = vaultGate(app, () => onDone(false), "withdraw");
  return (
    <Modal
      open
      onClose={() => onDone(false)}
      title="Withdraw to wallet"
      dismissible={!ops.pending}
      footer={
        gate ?? (
          <>
            <Button size="lg" variant="ghost" onClick={() => onDone(false)} disabled={ops.pending}>
              Keep in vault
            </Button>
            <Button size="lg" variant="danger" icon="logout" loading={ops.pending} disabled={!checked} disabledReason="Tick the box to confirm" onClick={() => void submit()}>
              Withdraw
            </Button>
          </>
        )
      }
    >
      <ItemSummary col={col} tokenId={tokenId} />
      {ops.pending ? (
        <PendingSteps steps={progress.steps} active={progress.active} />
      ) : (
        <>
          {chain && (
            <KeyValues
              rows={[
                { k: "From", v: session ? `Your PQ #${session.accountId}` : "Your vault" },
                { k: "To wallet", v: <span className="mono">{short(chain.account)}</span> },
              ]}
            />
          )}
          <Callout tone="danger" icon="alert">
            Post-quantum protection ends when this item leaves the vault: in your wallet it is guarded only by your wallet's key (ECDSA). You can then list it on other marketplaces such as OpenSea, but sales there are not signed with your PQ key. Its record shows it left the vault, and you can deposit it back at any time.
            {listed ? " Your current listing is closed." : ""}
          </Callout>
          {chain && session && (
            <>
              <Checkbox checked={checked} onChange={setChecked}>
                I want to move this item out of the vault.
              </Checkbox>
              <SignatureNote uses={1} />
            </>
          )}
          {ops.error && (
            <p className="hint err" role="alert">
              {ops.error}
            </p>
          )}
        </>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------ burn for a launch credit

const BURN_WORD = "BURN";

/**
 * Burns a launch-pass (Genesis) item from the unlocked vault account for one launch credit
 * (OP_BURN_NFT, signed with the vault key like every other vault action). Irreversible, so
 * it asks for a tick and the typed word BURN, and shows the credits before and after.
 */
export function BurnModal({ col, tokenId, listed, onDone }: { col: Collection; tokenId: bigint; listed: boolean; onDone: (changed?: boolean) => void }) {
  const app = useApp();
  const { reader, session, version } = app;
  const { gate } = useGate();
  const [checked, setChecked] = useState(false);
  const [closedOk, setClosedOk] = useState(false);
  const [typed, setTyped] = useState("");
  const [retry, setRetry] = useState(0);
  const ops = useVaultOps();
  const { data: info, error: infoError } = useLoad(
    () => (reader && session ? readLaunchInfo(reader, session.accountId) : null),
    [reader, session, version, retry],
  );
  // Launching is closed to this wallet: credits cannot be spent until the admin opens
  // launches or allowlists it, so the burn needs one more acknowledgement.
  const launchClosed = !!gate && !gate.launchesOpen && !gate.canLaunch;
  // Burning must still be on for this collection, or the op fails and spends a signature.
  const passOk = !!info?.pass?.collection && info.pass.collection.toLowerCase() === col.address.toLowerCase();
  const confirmed = checked && typed.trim().toUpperCase() === BURN_WORD && (!launchClosed || closedOk);
  const submit = async () => {
    if (!confirmed || !passOk) return;
    const data = encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [col.address, tokenId]);
    const done = await ops.exec(`Burn ${col.name} #${tokenId}`, [{ label: "Burn", op: OpType.BurnNft, data }]);
    if (done) onDone(true);
  };
  const progress = opSteps(["Burn"], ops.index, ops.phase);
  const gateFooter = vaultGate(app, () => onDone(false), "burn");
  const cost = info?.pass?.cost ?? null;
  const before = info?.credits.total ?? null;
  const loading = !info && !infoError;
  const reason = infoError
    ? "Launch credits could not be loaded"
    : loading
      ? "Loading launch credits…"
      : !passOk
        ? "Burning for launch credits is off for this collection"
        : launchClosed && !closedOk
          ? "Tick both boxes and type BURN to confirm"
          : `Tick the box and type ${BURN_WORD} to confirm`;
  const credit = (n: number | null) => (n === null ? (infoError ? "—" : <Skeleton w={40} />) : cost ? `${n} / ${cost}` : String(n));
  return (
    <Modal
      open
      onClose={() => onDone(false)}
      title="Burn for a launch credit"
      dismissible={!ops.pending}
      footer={
        gateFooter ?? (
          <>
            <Button size="lg" variant="ghost" onClick={() => onDone(false)} disabled={ops.pending}>
              Keep it
            </Button>
            <Button
              size="lg"
              variant="danger"
              icon="trash"
              loading={ops.pending}
              disabled={!confirmed || !passOk || !info}
              disabledReason={reason}
              onClick={() => void submit()}
            >
              Burn forever
            </Button>
          </>
        )
      }
    >
      <ItemSummary col={col} tokenId={tokenId} />
      {ops.pending ? (
        <PendingSteps steps={progress.steps} active={progress.active} />
      ) : (
        <>
          <KeyValues
            rows={[
              { k: "From", v: session ? `Your PQ #${session.accountId}` : "Your vault" },
              { k: "Launch credits now", v: credit(before) },
              { k: "After this burn", v: credit(before === null ? null : before + 1), total: true },
            ]}
          />
          {infoError && (
            <p className="hint err" role="alert">
              Could not load your launch credits ({infoError}).{" "}
              <Button size="sm" variant="ghost" icon="refresh" onClick={() => setRetry(retry + 1)}>
                Retry
              </Button>
            </p>
          )}
          {info && !passOk && (
            <Callout tone="danger" icon="alert">
              Burning for launch credits is not on for this collection right now (the admin changed or turned off the launch pass). Nothing can be burned here.
            </Callout>
          )}
          {launchClosed && (
            <Callout tone="danger" icon="alert">
              Launching is closed to you right now. Credits can only be used once the admin opens launches to everyone or allowlists your wallet, and that may not happen. Until then a burn gives you credits you cannot use.
            </Callout>
          )}
          <Callout tone="danger" icon="alert">
            Burning destroys this item for good. It cannot be undone, restored or minted again, and it is not paid for: you get one launch credit, nothing else. Credits stay with this PQ account, cannot be sold or moved, and are spent when you launch a collection
            {cost ? ` (${cost} per launch right now)` : ""}.{listed ? " Your current listing is closed." : ""} The admin can change the number of credits a launch needs (0 to 100) or turn burning off at any time, without delay; credits you hold are kept but may not be enough later.
          </Callout>
          {session && (
            <>
              <Checkbox checked={checked} onChange={setChecked}>
                I understand this item is destroyed and I get no ETH back.
              </Checkbox>
              {launchClosed && (
                <Checkbox checked={closedOk} onChange={setClosedOk}>
                  I understand I cannot launch a collection right now and may never be able to use these credits.
                </Checkbox>
              )}
              <Field label={`Type ${BURN_WORD} to confirm`}>
                {(id, describedBy) => (
                  <Input id={id} aria-describedby={describedBy} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" placeholder={BURN_WORD} mono />
                )}
              </Field>
              <SignatureNote uses={1} />
            </>
          )}
          {ops.error && (
            <p className="hint err" role="alert">
              {ops.error}
            </p>
          )}
        </>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------ deposit (wallet -> vault)

const ZERO_ADDR = "0x0000000000000000000000000000000000000000";

/**
 * Puts an item the connected wallet holds back into a vault account. Needs only the
 * wallet (approve, then depositNFT); taking it out again needs the PQ key as well.
 */
export function DepositNftModal({ col, tokenId, onDone }: { col: Collection; tokenId: bigint; onDone: (changed?: boolean) => void }) {
  const { reader, chain, session, run, version, connectWallet } = useApp();
  const [text, setText] = useState(session ? session.accountId.toString() : "");
  const [target, setTarget] = useState<{ id: bigint; cosigner: Address } | "missing" | null>(null);
  const [otherOk, setOtherOk] = useState(false);
  const [phase, setPhase] = useState<"idle" | "pending" | "done">("idle");
  const [stage, setStage] = useState<"approve" | "deposit">("approve");
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = /^\d+$/.test(text) ? BigInt(text) : null;

  // No unlocked vault: suggest the account this wallet cosigns, when there is one.
  const { data: mine } = useLoad(() => (chain && !session ? accountsOfWallet(chain) : null), [chain, session]);
  useEffect(() => {
    if (!session && mine?.length && text === "") setText(mine[0]!.toString());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine]);

  // The account must exist on-chain; its cosigner tells whether it is this wallet's own.
  useEffect(() => {
    setTarget(null);
    setOtherOk(false);
    if (!reader || id === null || id === 0n) return;
    let on = true;
    const t = window.setTimeout(() => {
      readAccount(reader, id).then(
        (a) => on && setTarget(a.cosigner === ZERO_ADDR ? "missing" : { id, cosigner: a.cosigner }),
        () => on && setTarget("missing"),
      );
    }, 300);
    return () => {
      on = false;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reader, text]);

  const { data: approved } = useLoad(
    () => (chain ? vaultApproved(chain, chain.account, col.address, tokenId) : null),
    [chain, col.address, tokenId, version],
  );

  const found = target !== null && target !== "missing" ? target : null;
  const own = !!found && !!chain && found.cosigner.toLowerCase() === chain.account.toLowerCase();
  const ready = !!found && (own || otherOk);
  const pending = phase === "pending";
  const err = id === 0n ? "Account numbers start at 1." : target === "missing" ? "No PQ account with that number." : null;

  const submit = async () => {
    if (!chain || !found || !ready) return;
    setError(null);
    setStage(approved ? "deposit" : "approve");
    const settle = (ok: boolean) => setPhase(ok ? "done" : "idle");
    const ok = await run(
      `Deposit ${col.name} #${tokenId}`,
      async (step) => {
        setPhase("pending");
        setError(null);
        try {
          await depositNft(chain, col.address, tokenId, found.id, step, setStage);
        } catch (e) {
          setError(explain(e));
          throw e;
        }
      },
      { onRetried: settle },
    );
    settle(ok);
  };

  if (phase === "done" && found)
    return (
      <Modal
        open
        onClose={() => onDone(true)}
        title="Back in the vault"
        footer={
          <>
            <ButtonLink size="lg" to="/vault" onClick={() => onDone(true)}>
              Open vault
            </ButtonLink>
            <Button size="lg" variant="primary" data-autofocus onClick={() => onDone(true)}>
              Done
            </Button>
          </>
        }
      >
        <div className="tm-success">
          <SuccessHero col={col} tokenId={tokenId} title="Deposited" />
          <Callout tone="aurora" icon="vault">
            It's in PQ #{found.id.toString()} now. Listing, sending or withdrawing it needs the vault key and the cosigner wallet.
          </Callout>
        </div>
      </Modal>
    );

  const steps = [approved ? "Vault already approved for this item" : "Approve the vault for this item", `Deposit into ${found ? `PQ #${found.id}` : "the vault"}`];
  const active = pending ? (stage === "approve" ? 0 : 1) : approved ? 1 : -1;

  return (
    <Modal
      open
      onClose={() => onDone(false)}
      title="Deposit to vault"
      dismissible={!pending}
      initialFocus={chain && !session ? input : undefined}
      footer={
        !chain ? (
          <>
            <Button size="lg" variant="ghost" onClick={() => onDone(false)}>
              Cancel
            </Button>
            <Button size="lg" variant="primary" icon="wallet" data-autofocus onClick={() => void connectWallet()}>
              Connect wallet
            </Button>
          </>
        ) : (
          <>
            <Button size="lg" variant="ghost" onClick={() => onDone(false)} disabled={pending}>
              Keep in wallet
            </Button>
            <Button
              size="lg"
              variant="primary"
              icon="vault"
              loading={pending}
              disabled={!ready || approved === undefined}
              disabledReason={!found ? "Enter your PQ account number" : !ready ? "Tick the box to confirm" : undefined}
              data-autofocus={session ? true : undefined}
              onClick={() => void submit()}
            >
              {approved === false ? "Approve and deposit" : "Deposit"}
            </Button>
          </>
        )
      }
    >
      <ItemSummary col={col} tokenId={tokenId} />
      {pending ? (
        <PendingSteps steps={steps} active={active} />
      ) : (
        <>
          <Field
            label="PQ account number"
            error={err}
            hint={
              found
                ? own
                  ? `PQ #${found.id} · your account (cosigner ${short(found.cosigner)})`
                  : `PQ #${found.id} · cosigner ${short(found.cosigner)}`
                : "The vault account the item goes into."
            }
          >
            {(fid, describedBy) => (
              <Input
                ref={input}
                id={fid}
                aria-describedby={describedBy}
                icon="vault"
                mono
                inputMode="numeric"
                autoComplete="off"
                placeholder="e.g. 12"
                value={text}
                invalid={!!err}
                onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 12))}
              />
            )}
          </Field>
          {found && !own && (
            <>
              <Callout tone="danger" icon="alert">
                PQ #{found.id.toString()} is not cosigned by this wallet. Depositing there hands the item to that account, and only its owner can take it out.
              </Callout>
              <Checkbox checked={otherOk} onChange={setOtherOk}>
                I want to give this item to PQ #{found.id.toString()}.
              </Checkbox>
            </>
          )}
          <StepList steps={steps} active={approved ? 1 : -1} />
          <div className="tm-note px-frame">
            <Qelvin pose="shield" size={40} className="tm-note-qv" />
            <span>Putting an item into the vault needs only your wallet. Taking it out again needs your PQ key too.</span>
          </div>
        </>
      )}
      {error && !pending && (
        <p className="hint err" role="alert">
          {error}
        </p>
      )}
    </Modal>
  );
}
