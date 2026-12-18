/**
 * "Guaranteed · Testnet winners & WL" (GTD) section of the Genesis mint box: shown only to a
 * connected wallet that is on the collection's GTD list (claimRoot on chain +
 * /claims/<chain>-<collection>.json with the same root), on collections with a GTD window
 * (claimStart / claimEnd). The wallet mints up to its remaining per-wallet allowance
 * (maxPerWallet - mintedBy, 2 on Genesis, shared with the public phase), paying the normal
 * mint price (on Genesis: free mint with a small platform fee), from the public supply.
 * States: opens in (countdown to claimStart), open (quantity + mint button), ended (after
 * claimEnd: mint in the public phase), all minted.
 * The mint goes through the same path as a public mint: vault account, gas headroom, receipt,
 * then the trait reveal (lib/session.ts claimMint + finishReveal).
 */
import { useState, type ReactNode } from "react";
import { BaseError, ContractFunctionRevertedError, parseEventLogs } from "viem";
import { collectionAbi } from "../abi.generated";
import { useApp } from "../state";
import { CLAIM_ERRORS, claimCount, claimStateFor } from "../lib/claims";
import { hasKeyFile } from "../lib/keystore";
import { publicLeft, type Collection } from "../lib/market";
import { addPendingReveal, clearPendingReveal } from "../lib/pendingReveal";
import { claimMint, finishReveal } from "../lib/session";
import { isCancelledGenesis } from "../lib/launch";
import { claimWindow, fmtUtc, fmtUtcRange, freeMintOpen, hasClaims } from "../lib/stages";
import { Badge } from "./Badge";
import { Button, ButtonLink } from "./Button";
import { Stepper } from "./Form";
import { Icon } from "./Icon";
import { Countdown, mintPriceLine, useTick } from "./MintStages";
import { ethExact, itemLink, Link, TokenImg, useLoad } from "./core";
import { Celebrate } from "./Qelvin";

/** Rethrows a GTD mint revert with friendly text (ClaimClosed, BadProof, WalletLimit, WrongPayment, SoldOut, NotSealed). */
function claimError(e: unknown): never {
  if (e instanceof BaseError) {
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError);
    const name = revert instanceof ContractFunctionRevertedError ? revert.data?.errorName : undefined;
    if (name && CLAIM_ERRORS[name]) throw Object.assign(new Error(CLAIM_ERRORS[name]), { noRetry: name === "WalletLimit" || name === "BadProof" });
  }
  throw e;
}

const priceEth = (wei: bigint) => (wei === 0n ? "Free" : `${ethExact(wei)} ETH`);

export function FreeClaim({ col, wrap = (n) => n }: { col: Collection; wrap?: (node: ReactNode) => ReactNode }) {
  const { reader, chain, session, run, busy, version, connectWallet } = useApp();
  const win = claimWindow(col);
  // Only collections with a GTD window have claimMint; older ones (claimReserve) are not offered here.
  // Cancelled Genesis mint (lib/launch): no GTD section at all.
  const on = hasClaims(col) && win !== null && !isCancelledGenesis(col);
  const wallet = chain?.account ?? null;
  const { data: st } = useLoad(
    () => (on && reader && wallet ? claimStateFor(reader, col.address, col.claimRoot, col.maxPerWallet, wallet) : null),
    [on, reader, wallet, col.address, col.claimRoot, col.maxPerWallet, version],
  );
  // A wallet that is not listed: only said when the published list (root matching the chain) was read.
  const { data: listSize } = useLoad(
    () => (on && reader && wallet && st?.kind === "none" ? claimCount(reader.chainId, col.address, col.claimRoot) : null),
    [on, reader, wallet, st?.kind, col.address, col.claimRoot],
  );
  const now = useTick(on && (st?.kind === "eligible" ? st.remaining > 0n : st?.kind === "none" && !!wallet));
  const [qty, setQty] = useState(2);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<{ ids: bigint[]; revealed: boolean } | null>(null);
  if (on && win && wallet && st?.kind === "none" && listSize != null && freeMintOpen(col, now)) {
    const pub = new Date(Number(col.startTime) * 1000);
    const at = `${String(pub.getUTCHours()).padStart(2, "0")}:${String(pub.getUTCMinutes()).padStart(2, "0")} UTC`;
    return wrap(
      <p className="hint" role="status">
        This wallet is not on the GTD list. Public mint opens {at}.
      </p>,
    );
  }
  if (!on || !win || !st || st.kind !== "eligible") return null;

  const open = freeMintOpen(col, now);
  const over = now >= win.end;
  const left = publicLeft(col, now);
  const cap = Number([st.remaining, left, 2n].reduce((m, v) => (v < m ? v : m)));
  const q = Math.max(1, Math.min(qty, cap || 1));
  const total = col.price * BigInt(q);
  const perWallet = Number(col.maxPerWallet);

  const mintNow = async () => {
    if (!chain || !session) return;
    setPending(true);
    let ids: bigint[] = [];
    let revealed = false;
    const ok = await run(`Mint ${q} ${col.name} (GTD)`, async (step) => {
      step("Checking your guaranteed mint…");
      const receipt = await claimMint(chain, col.address, st.proof, BigInt(q), session.accountId, total).catch(claimError);
      const ev = parseEventLogs({ abi: collectionAbi, eventName: "ClaimMinted", logs: receipt.logs })[0]?.args;
      if (ev) ids = Array.from({ length: Number(ev.quantity) }, (_, i) => ev.firstId + BigInt(i));
      if (col.onchainTraits) {
        addPendingReveal({ chainId: chain.chainId, collection: col.address, name: col.name, block: receipt.blockNumber.toString() });
        try {
          revealed = await finishReveal(chain, col.address, step);
        } catch {
          revealed = false;
        }
        if (revealed) clearPendingReveal(chain.chainId, col.address);
      }
    });
    setPending(false);
    if (ok) {
      setDone({ ids, revealed });
      setQty(2);
    }
  };

  let body: ReactNode;
  if (done) {
    body = (
      <div className="fc-done" role="status">
        <Celebrate qelvin size={40} />
        <div className="stack tight grow">
          <b>
            {done.ids.length > 1 ? `Your ${done.ids.length} ${col.name} are` : `Your ${col.name} is`} in your vault
          </b>
          <span className="small muted">
            {done.revealed || !col.onchainTraits ? "Traits are stored on chain." : "Traits are not stored yet: open the item and click Reveal now within about a minute."}
          </span>
          {done.ids.length > 0 && (
            <span className="row tight">
              {done.ids.map((id) => (
                <span className="fc-art" key={String(id)}>
                  <Link to={itemLink(col.address, id)} title={`${col.name} #${id}`}>
                    <TokenImg col={col} id={id} />
                  </Link>
                </span>
              ))}
            </span>
          )}
        </div>
      </div>
    );
  } else if (st.remaining <= 0n) {
    body = (
      <div className="fc-row">
        <Icon name="check" />
        <span className="grow">This wallet minted {perWallet} of {perWallet}, the limit per wallet.</span>
        <ButtonLink to="/me" size="sm" variant="ghost">
          Open vault
        </ButtonLink>
      </div>
    );
  } else if (over) {
    body = (
      <div className="fc-row">
        <Icon name="clock" />
        <span className="grow">The GTD window has ended. You can still mint in the public phase (same price, {perWallet} per wallet in total).</span>
      </div>
    );
  } else if (left <= 0n) {
    body = <p className="small muted">Sold out.</p>;
  } else if (!open) {
    body = (
      <div className="fc-row">
        <Icon name="clock" />
        <span className="grow">
          {col.sealed && now < win.start ? (
            <>
              Your guaranteed mint opens in <Countdown to={win.start} /> <span className="faint">({fmtUtc(win.start)})</span>
            </>
          ) : (
            "Your guaranteed mint has not opened yet."
          )}
        </span>
      </div>
    );
  } else if (!chain) {
    body = (
      <Button variant="gold" size="lg" block onClick={() => void connectWallet()}>
        Connect wallet to mint
      </Button>
    );
  } else if (!session) {
    body = (
      <ButtonLink to="/me" variant="gold" size="lg" block icon="key">
        {hasKeyFile(chain.chainId, chain.deployment.vault) ? "Unlock your vault to mint" : "Create your vault to mint"}
      </ButtonLink>
    );
  } else {
    body = (
      <div className="stack tight">
        <div className="hm-mint-btns">
          {cap > 1 && <Stepper value={q} onChange={setQty} max={cap} label="Quantity to mint" />}
          <Button variant="gold" size="lg" className="grow" loading={pending} disabled={!!busy && !pending} onClick={() => void mintNow()}>
            Mint {q} · {priceEth(total)}
          </Button>
        </div>
        <span className="small muted">
          Total {priceEth(total)} for {q} NFT{q === 1 ? "" : "s"}, plus network fees.
        </span>
      </div>
    );
  }

  const minted = Number(st.minted);
  return wrap(
    <div className="fc px-frame" aria-label="Guaranteed · Testnet winners & WL">
      <div className="fc-h">
        <Badge tone="gold" icon="star">
          Guaranteed · Testnet winners & WL
        </Badge>
        <span className="small muted">
          You are on the GTD list: up to {perWallet} {col.name} per wallet, {fmtUtcRange(win.start, win.end)}.
          {minted > 0 && !done ? ` You minted ${minted} of ${perWallet}.` : ""}
        </span>
      </div>
      <div className="fc-price small">
        <b>{mintPriceLine(col)}</b>
      </div>
      {body}
      {st.remaining > 0n && !done && !over && (
        <p className="hint">Paid like any mint price, straight into your vault. The {perWallet} per wallet counts the GTD and public phases together.</p>
      )}
    </div>,
  );
}
