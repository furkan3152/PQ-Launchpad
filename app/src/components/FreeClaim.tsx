/**
 * "Free mint · Testnet winners" section of the Genesis mint box: shown only to a connected
 * wallet that is on the collection's claim list (claimRoot on chain + /claims/<chain>-<collection>.json
 * with the same root). States: opens in (countdown to claimStart; startTime on older contracts
 * without a window), open (mint button), ended (after claimEnd: mint in the public phase), minted.
 * The claim goes through the same path as a mint: vault account, gas headroom, receipt,
 * then the trait reveal (lib/session.ts claimReserve + finishReveal).
 */
import { useState, type ReactNode } from "react";
import { BaseError, ContractFunctionRevertedError, parseEventLogs } from "viem";
import { collectionAbi } from "../abi.generated";
import { useApp } from "../state";
import { CLAIM_ERRORS, claimStateFor } from "../lib/claims";
import { hasKeyFile } from "../lib/keystore";
import type { Collection } from "../lib/market";
import { addPendingReveal, clearPendingReveal } from "../lib/pendingReveal";
import { claimReserve, finishReveal } from "../lib/session";
import { claimWindow, fmtUtc, fmtUtcRange, freeMintOpen, hasClaims } from "../lib/stages";
import { Badge } from "./Badge";
import { Button, ButtonLink } from "./Button";
import { Icon } from "./Icon";
import { Countdown, useTick } from "./MintStages";
import { itemLink, Link, TokenImg, useLoad } from "./core";
import { Celebrate } from "./Qelvin";

/** Rethrows a claim revert with friendly text (ClaimClosed, AlreadyClaimed, BadProof, SoldOut, MintClosed, NotSealed). */
function claimError(e: unknown): never {
  if (e instanceof BaseError) {
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError);
    const name = revert instanceof ContractFunctionRevertedError ? revert.data?.errorName : undefined;
    if (name && CLAIM_ERRORS[name]) throw Object.assign(new Error(CLAIM_ERRORS[name]), { noRetry: name === "AlreadyClaimed" || name === "BadProof" });
  }
  throw e;
}

export function FreeClaim({ col, wrap = (n) => n }: { col: Collection; wrap?: (node: ReactNode) => ReactNode }) {
  const { reader, chain, session, run, busy, version, connectWallet } = useApp();
  const on = hasClaims(col);
  const wallet = chain?.account ?? null;
  const { data: st } = useLoad(() => (on && reader && wallet ? claimStateFor(reader, col.address, col.claimRoot, wallet) : null), [on, reader, wallet, col.address, col.claimRoot, version]);
  const now = useTick(on && st?.kind === "eligible" && !st.claimed);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<{ id: bigint | null; revealed: boolean } | null>(null);
  if (!on || !st || st.kind !== "eligible") return null;

  const win = claimWindow(col);
  const start = win ? win.start : Number(col.startTime);
  const open = freeMintOpen(col, now);
  const over = win ? now >= win.end : col.endTime !== 0n && now > Number(col.endTime);
  const reserveLeft = col.reserve > col.reserveMinted;

  const claim = async () => {
    if (!chain || !session) return;
    setPending(true);
    let id: bigint | null = null;
    let revealed = false;
    const ok = await run(`Free mint ${col.name}`, async (step) => {
      step("Checking your free mint…");
      const receipt = await claimReserve(chain, col.address, st.proof, session.accountId).catch(claimError);
      id = parseEventLogs({ abi: collectionAbi, eventName: "ReserveClaimed", logs: receipt.logs })[0]?.args.tokenId ?? null;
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
    if (ok) setDone({ id, revealed });
  };

  let body: ReactNode;
  if (done) {
    body = (
      <div className="fc-done" role="status">
        <Celebrate qelvin size={40} />
        <div className="stack tight grow">
          <b>Your free {col.name} is in your vault</b>
          <span className="small muted">
            {done.revealed || !col.onchainTraits ? "Traits are stored on chain." : "Traits are not stored yet: open the item and click Reveal now within about a minute."}
          </span>
          {done.id !== null && (
            <span className="fc-art">
              <Link to={itemLink(col.address, done.id)} title={`${col.name} #${done.id}`}>
                <TokenImg col={col} id={done.id} />
              </Link>
            </span>
          )}
        </div>
      </div>
    );
  } else if (st.claimed) {
    body = (
      <div className="fc-row">
        <Icon name="check" />
        <span className="grow">This wallet already minted its free Genesis.</span>
        <ButtonLink to="/me" size="sm" variant="ghost">
          Open vault
        </ButtonLink>
      </div>
    );
  } else if (over) {
    body = (
      <div className="fc-row">
        <Icon name="clock" />
        <span className="grow">Free mint ended — you can still mint in the public phase.</span>
      </div>
    );
  } else if (!reserveLeft) {
    body = <p className="small muted">All free-mint spots are taken. You can still mint in the public phase.</p>;
  } else if (!open) {
    body = (
      <div className="fc-row">
        <Icon name="clock" />
        <span className="grow">
          {col.sealed && now < start ? (
            <>
              Your free mint opens in <Countdown to={start} /> <span className="faint">({win ? fmtUtc(win.start) : fmtUtc(start)})</span>
            </>
          ) : (
            "Your free mint opens with the public mint."
          )}
        </span>
      </div>
    );
  } else if (!chain) {
    body = (
      <Button variant="gold" size="lg" block onClick={() => void connectWallet()}>
        Connect wallet to mint free
      </Button>
    );
  } else if (!session) {
    body = (
      <ButtonLink to="/me" variant="gold" size="lg" block icon="key">
        {hasKeyFile(chain.chainId, chain.deployment.vault) ? "Unlock your vault to mint free" : "Create your vault to mint free"}
      </ButtonLink>
    );
  } else {
    body = (
      <Button variant="gold" size="lg" block loading={pending} disabled={!!busy && !pending} onClick={() => void claim()}>
        Mint 1 free Genesis
      </Button>
    );
  }

  return wrap(
    <div className="fc px-frame" aria-label="Free mint · Testnet winners & WL">
      <div className="fc-h">
        <Badge tone="gold" icon="star">
          Free mint · Testnet winners & WL
        </Badge>
        <span className="small muted">
          You are on the free-mint list: 1 free {col.name}, no mint price{win ? `, ${fmtUtcRange(win.start, win.end)}` : ""}.
        </span>
      </div>
      {body}
      {!st.claimed && !done && !over && <p className="hint">Only network fees apply. It goes straight into your vault, like a mint.</p>}
    </div>,
  );
}
