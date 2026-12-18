/**
 * Home: Official Genesis hero with a live mint box, partner drops rail, market table,
 * minting-now cards, freshly listed items and the vault explainer band.
 * Every number comes from chain reads or vault events (lib/home.ts).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useApp } from "../state";
import { parseEventLogs } from "viem";
import { collectionAbi, vaultAbi } from "../abi.generated";
import { fmtPct, hasWindow, mintState, publicLeft, supplyText, type Collection } from "../lib/market";
import { dailyVolume, loadHero, loadHome, mintedBy, pickGenesis, recentMints, windowVolume, type HomeData, type MarketRow } from "../lib/home";
import { finishReveal, mint } from "../lib/session";
import { addPendingReveal, clearPendingReveal } from "../lib/pendingReveal";
import { hasKeyFile } from "../lib/keystore";
import { MILESTONE_TITLES, launchMilestones } from "../lib/milestones";
import { go } from "../router";
import { Countdown, MintStages, NextStageCompact, isFeeMint, mintPriceText, useGenesisStages, useStageNow, useTick } from "../components/MintStages";
import { FreeClaim } from "../components/FreeClaim";
import { freeMintOpen } from "../lib/stages";
import { PebblesTop10 } from "../components/PebblesTop10";
import { WL_CLOSE_FALLBACK } from "../lib/wl";
import { LowBalanceHint } from "../components/Testnet";
import { GenesisApology } from "../components/GenesisApology";
import { GENESIS_MINT_CANCELLED, isCancelledGenesis } from "../lib/launch";
import {
  Badge,
  Button,
  ButtonLink,
  Callout,
  CollectionAvatar,
  CollectionImg,
  Celebrate,
  CollectionName,
  EmptyState,
  Icon,
  Kicker,
  Link,
  NftCard,
  NftCardSkeleton,
  OfficialBadge,
  Progress,
  Qelvin,
  SectionHead,
  Seg,
  Sheet,
  Skeleton,
  SkeletonRows,
  Sparkline,
  Stat,
  Stepper,
  Table,
  Td,
  Th,
  Ticker,
  TokenImg,
  colLink,
  eth,
  ethExact,
  fmtInt,
  mintedPct,
  WalletCapNote,
  itemLink,
  riseStyle,
  short,
  useInView,
  useLoad,
  useRefreshOnVisible,
  useReducedMotion,
} from "../components/ui";

const MAX_BATCH = 20; // QwaddleCollection.MAX_BATCH
const POLL_MS = 20_000;

// ---------------------------------------------------------------- helpers

const priceText = (wei: bigint) => (wei === 0n ? "Free" : `${ethExact(wei)} ETH`);
const pctOf = (a: bigint, b: bigint) => (b > 0n ? Number((a * 1000n) / b) / 10 : 0);

/** "in 3d", "in 5h", "in 12m"; a date beyond a week. */
function startsIn(at: bigint, now: number) {
  const d = Number(at) - now;
  if (d <= 0) return "now";
  if (d > 7 * 86400) return new Date(Number(at) * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (d >= 86400) return `in ${Math.floor(d / 86400)}d`;
  if (d >= 3600) return `in ${Math.floor(d / 3600)}h`;
  return `in ${Math.max(1, Math.floor(d / 60))}m`;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);


/** "3,333 total · 150 team reserve · 3,183 public" under the minted count (collections with a reserve). */
function SupplyLine({ col }: { col: Collection }) {
  const text = supplyText(col);
  return text ? <p className="hint hm-supply">{text}</p> : null;
}

function byline(col: Collection) {
  return col.official ? "Qwaddle" : short(col.creator);
}

/**
 * Re-checks Genesis' minted count every 20s while the tab is visible and returns a
 * counter that changes when it moved, so the page reloads only when there is news.
 */
function useMintPulse(col: Collection | undefined) {
  const { reader } = useApp();
  const [pulse, setPulse] = useState(0);
  const seen = useRef<bigint | null>(null);
  useEffect(() => {
    seen.current = col?.totalMinted ?? null;
  }, [col?.totalMinted]);
  useEffect(() => {
    if (!reader || !col) return;
    const id = window.setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const n = await reader.publicClient.readContract({ address: col.address, abi: collectionAbi, functionName: "totalMinted" });
        if (seen.current !== null && n !== seen.current) {
          seen.current = n;
          setPulse((p) => p + 1);
        }
      } catch {
        /* transient RPC errors: try again next tick */
      }
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [reader, col?.address]); // eslint-disable-line react-hooks/exhaustive-deps
  return pulse;
}

// ---------------------------------------------------------------- page

export function Home({ query }: { query: string }) {
  const { reader, readerError, retryReader, version } = useApp();
  const [pulse, setPulse] = useState(0);
  // Other people's mints, listings and sales: re-read when the tab comes back or every minute.
  const fresh = useRefreshOnVisible();
  // The hero (Genesis + a block timestamp) is one quick read of its own, so the mint box does
  // not wait for the market below, which scans the vault's log history.
  const hero = useLoad(() => (reader ? loadHero(reader) : null), [reader, version, pulse, fresh]);
  // A failed load retries by itself (useLoad, with backoff) and from the Retry button. It
  // scans the vault's log history, so only a couple of quick retries; the minute refresh keeps trying.
  const { data, error, retry } = useLoad(() => (reader ? loadHome(reader) : null), [reader, version, pulse, fresh], { maxRetries: 2 });
  // Genesis from the hero read; from the market load when that one failed or found none.
  // undefined while neither has answered, null when the network has no official collection.
  const genesis = useMemo(() => {
    const fromData = data ? pickGenesis(data.cols) : undefined;
    const g = hero.data?.col ?? fromData;
    return g ?? (hero.data || data ? null : undefined);
  }, [hero.data, data]);
  const livePulse = useMintPulse(genesis ?? undefined);
  // Clock correction (a device with a wrong clock): loadHero and loadHome apply the block
  // timestamps they read as soon as each arrives (noteChainTime), before anything is drawn from them.
  useEffect(() => {
    if (livePulse) setPulse(livePulse);
  }, [livePulse]);
  const retryAll = () => {
    retry();
    hero.retry();
  };

  if (readerError && !reader) {
    return (
      <div className="page">
        <EmptyState
          title="Cannot reach the network"
          pose="idle"
          action={
            <Button variant="secondary" icon="refresh" onClick={retryReader}>
              Retry
            </Button>
          }
        >
          {readerError}
        </EmptyState>
      </div>
    );
  }

  const q = query.trim();
  return (
    <div className="page home">
      {((error && !data) || (hero.error && genesis === undefined)) && (
        <div className="hm-error">
          <Callout tone="danger" icon="alert">
            <span>Could not load the market. {error ?? hero.error} Retrying on its own.</span>{" "}
            <Button size="sm" variant="ghost" icon="refresh" onClick={retryAll}>
              Retry now
            </Button>
          </Callout>
        </div>
      )}
      {q && data && <SearchResults data={data} query={q} />}

      <GenesisApology />
      <WlCta />

      <section className="hm-top" aria-label="Featured">
        {genesis !== undefined ? (
          genesis ? (
            <Hero col={genesis} data={data} />
          ) : (
            <div className="hm-hero hm-hero-empty">
              <EmptyState title="Genesis is not out yet" pose="wave">
                The house collection has not been created on this network.
              </EmptyState>
            </div>
          )
        ) : (
          <HeroSkeleton />
        )}
        <Rail data={data} genesis={genesis ?? undefined} />
      </section>

      <PebblesTop10 />

      <MarketSection data={data} query={q} />
      <MintingNow data={data} />
      <FreshlyListed data={data} genesis={genesis ?? undefined} />
      <VaultBand />
    </div>
  );
}

// ---------------------------------------------------------------- Genesis WL call to action

/** Genesis WL banner at the top of Home while applications are open: sample cards and one big button. */
function WlCta() {
  if (GENESIS_MINT_CANCELLED) return null;
  if (Date.now() / 1000 >= WL_CLOSE_FALLBACK) return null;
  return (
    <a className="wl-cta px-frame rise" href="#/wl" aria-label="Genesis WL is open: get your WL card">
      <span className="wl-cta-cards" aria-hidden>
        <img src="/wl/sample-2.png" alt="" width={480} height={270} />
        <img src="/wl/sample-3.png" alt="" width={480} height={270} />
        <img src="/wl/sample-1.png" alt="" width={480} height={270} />
      </span>
      <span className="wl-cta-body">
        <span className="wl-cta-tag">Genesis WL · open</span>
        <span className="wl-cta-title">Get your WL card</span>
        <span className="wl-cta-sub">Every wallet gets its own Genesis penguin card. Post it on X and apply: WL holders get a guaranteed mint of 2 Genesis, Fri Dec 18, 13:30–14:30 UTC.</span>
        <span className="wl-cta-go">
          Get your WL card <Icon name="arrow" size="sm" />
        </span>
      </span>
    </a>
  );
}

// ---------------------------------------------------------------- hero

function HeroSkeleton() {
  return (
    <div className="hm-hero is-loading" aria-busy="true" aria-label="Loading Genesis">
      <div className="hm-hero-content">
        <Skeleton w={150} h={11} />
        <Skeleton w="70%" h={44} style={{ marginTop: 18 }} />
        <Skeleton w="55%" h={14} style={{ marginTop: 14 }} />
        <Skeleton w="85%" h={14} style={{ marginTop: 14 }} />
        <div className="hm-mintbox panel">
          <div className="row loose">
            <Skeleton w={80} h={30} />
            <Skeleton w={100} h={30} />
            <Skeleton w={60} h={30} />
          </div>
          <Skeleton h={8} style={{ margin: "18px 0" }} />
          <Skeleton h={48} radius={0} />
        </div>
      </div>
    </div>
  );
}

function HeroBadge({ col, now: stageNow }: { col: Collection; now: number }) {
  // The page only re-renders at stage starts; the "Opens in 5h" text needs a live clock.
  const ticking = useTick(mintState(col, BigInt(stageNow)) === "soon");
  const now = Math.max(stageNow, ticking);
  const s = mintState(col, BigInt(now));
  if (isCancelledGenesis(col)) return <Badge>Mint closed</Badge>;
  if (s === "live") return <Badge tone="live">Minting now</Badge>;
  // The GTD window runs before the public mint opens: say it is live rather than "Opens in".
  if (s === "soon" && freeMintOpen(col, now)) return <Badge tone="live">GTD live</Badge>;
  if (s === "soon") return <Badge tone="soon">Opens {startsIn(col.startTime, now)}</Badge>;
  if (s === "soldout") return <Badge>Sold out</Badge>;
  if (s === "ended") return <Badge>Mint ended</Badge>;
  return <Badge tone="soon">Coming soon</Badge>;
}

/** `data` (the market load) may still be on its way: only the parts that need it wait. */
function Hero({ col, data }: { col: Collection; data?: HomeData }) {
  const reduce = useReducedMotion();
  const [heroRef, heroVisible] = useInView<HTMLElement>();
  const [boxRef, boxVisible] = useInView<HTMLDivElement>();
  const [sheet, setSheet] = useState(false);
  const row = data?.rows.find((r) => r.col.address === col.address);
  const stages = useGenesisStages();
  // Ticks over at each stage start (not every second), so the mint opens without a reload.
  const now = useStageNow(col, stages);
  const state = mintState(col, BigInt(now));
  // While the GTD window is open, a listed wallet sees its guaranteed mint first.
  const freeFirst = freeMintOpen(col, now) && state !== "soldout" && state !== "ended";
  const recent = data ? recentMints(data.acts, col.address, 4) : [];
  const [party, setParty] = useState<{ key: number; n: number; first: bigint | null; revealed: boolean } | null>(null);
  useEffect(() => {
    if (!party) return;
    // Long enough for the traits to be revealed in a busy mint (the next mint stores them).
    const id = window.setTimeout(() => setParty(null), 15000);
    return () => window.clearTimeout(id);
  }, [party]);
  const onMinted = (n: number, first: bigint | null, revealed = false) => setParty((p) => ({ key: (p?.key ?? 0) + 1, n, first, revealed }));

  return (
    <>
      <article className="hm-hero px-frame rise" ref={heroRef} aria-labelledby="hm-hero-title">
        <div className="hm-hero-bg hero-in" aria-hidden />
        {!reduce && <div className={`aurora hm-hero-aurora ${heroVisible ? "" : "paused"}`} aria-hidden />}
        <div className="hm-hero-shade" aria-hidden />
        <IcePeek paused={!heroVisible} />
        <div className="hm-hero-status">
          <HeroBadge col={col} now={now} />
        </div>
        <div className="hm-hero-content">
          <Kicker tone="gold">Official collection</Kicker>
          <h1 id="hm-hero-title" className="t-brand-xl hm-hero-title">
            <Link to={colLink(col.address)}>{col.name}</Link>
          </h1>
          <div className="hm-hero-by">
            <OfficialBadge />
            <span>
              by <b>Qwaddle</b>
            </span>
            {col.onchainTraits && (
              <>
                <span className="faint" aria-hidden>
                  ·
                </span>
                <span>32×32 on-chain</span>
              </>
            )}
          </div>
          {col.description && <p className="hm-hero-desc">{col.description}</p>}

          <div className="hm-mintbox panel" ref={boxRef}>
            {state === "soldout" || state === "ended" ? (
              <SoldOutBox col={col} row={row} loading={!data} state={state} cancelled={isCancelledGenesis(col)} />
            ) : (
              <>
                <div className="hm-mint-stats">
                  {isFeeMint(col) ? (
                    <Stat label="Mint price" value="Free mint" sub={`+ ${ethExact(col.price)} ETH platform fee per NFT`} />
                  ) : (
                    <Stat label="Mint price" value={col.price === 0n ? "Free" : ethExact(col.price)} unit={col.price === 0n ? undefined : "ETH"} />
                  )}
                  <Stat label="Minted" value={<Ticker value={Number(col.totalMinted)} />} unit={`/ ${fmtInt(col.maxSupply)}`} />
                  <Stat label="Per wallet" value={fmtInt(col.maxPerWallet)} />
                </div>
                <SupplyLine col={col} />
                {freeFirst && <FreeClaim col={col} />}
                {(state === "soon" || (state === "live" && hasWindow(col))) && <MintStages col={col} stages={stages} big={state === "soon"} />}
                <div className="hm-mint-prog">
                  <div className="row between">
                    <span>{state === "live" ? (col.endTime ? `Public mint · closes ${new Date(Number(col.endTime) * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : "Public mint") : state === "soon" ? "Public mint" : "Setting up"}</span>
                    <span>
                      <b className="num">{mintedPct(col.totalMinted, col.maxSupply)}</b> minted
                    </span>
                  </div>
                  <div className="hm-prog">
                    <Progress value={Number(col.totalMinted)} max={Number(col.maxSupply)} label={`${col.name} minted`} />
                  </div>
                </div>
                <MintControls col={col} state={state} showView onMinted={onMinted} />
              </>
            )}
            {!freeFirst && <FreeClaim col={col} />}
            {party && <MintParty key={party.key} n={party.n} first={party.first} revealed={party.revealed} col={col} onClose={() => setParty(null)} />}
          </div>
        </div>
        {recent.length > 0 && <JustMinted col={col} ids={recent} />}
      </article>

      {(state === "live" || state === "soon") && (
        <>
          <div className={`hm-mbar px-frame ${boxVisible ? "" : "on"}`} aria-hidden={boxVisible}>
            <div className="grow">
              <div className="hm-mbar-price">{mintPriceText(col)}</div>
              <div className="hm-mbar-sub">
                {state === "soon" ? (
                  <NextStageCompact col={col} stages={stages} />
                ) : (
                  <>
                    {fmtInt(col.totalMinted)} / {fmtInt(col.maxSupply)} minted
                  </>
                )}
              </div>
            </div>
            <Button variant="primary" tabIndex={boxVisible ? -1 : 0} onClick={() => setSheet(true)}>
              {state === "soon" ? "Schedule" : "Mint"}
            </Button>
          </div>
          <Sheet open={sheet} onClose={() => setSheet(false)} title={`Mint ${col.name}`}>
            <div className="stack loose">
              <div className="row between">
                <Stat label="Mint price" value={mintPriceText(col)} size="sm" />
                <Stat label="Minted" value={`${fmtInt(col.totalMinted)} / ${fmtInt(col.maxSupply)}`} size="sm" />
              </div>
              <SupplyLine col={col} />
              <Progress value={Number(col.totalMinted)} max={Number(col.maxSupply)} label={`${col.name} minted`} variant="thin" />
              {freeFirst && <FreeClaim col={col} />}
              {(state === "soon" || (state === "live" && hasWindow(col))) && <MintStages col={col} stages={stages} big={state === "soon"} />}
              <MintControls col={col} state={state} onDone={() => setSheet(false)} onMinted={onMinted} />
              {!freeFirst && <FreeClaim col={col} />}
              <p className="hint">Minted straight into your vault.</p>
            </div>
          </Sheet>
        </>
      )}
    </>
  );
}

function SoldOutBox({ col, row, loading, state, cancelled }: { col: Collection; row?: MarketRow; loading?: boolean; state: "soldout" | "ended"; cancelled?: boolean }) {
  // Floor and owners come from the market load: a skeleton until it is in, never a guess.
  const wait = <Skeleton w={56} h={24} />;
  return (
    <>
      <div className="hm-mint-stats">
        <Stat label="Floor" value={loading ? wait : row?.floor != null ? eth(row.floor) : "—"} unit={!loading && row?.floor != null ? "ETH" : undefined} />
        <Stat label={state === "soldout" || cancelled ? "Minted" : "Minted before close"} value={fmtInt(col.totalMinted)} unit={`/ ${fmtInt(col.maxSupply)}`} />
        <Stat label="Owners" value={loading ? wait : row ? fmtInt(row.owners) : "—"} />
      </div>
      {cancelled && (
        <p className="hm-mint-closed" role="status">
          <b>Genesis mint closed.</b> The mint was cancelled and every buyer refunded in full. Holders keep their Genesis.
        </p>
      )}
      <div className="hm-mint-btns">
        <ButtonLink to={colLink(col.address)} variant="primary" size="lg" className="grow">
          Browse the collection
        </ButtonLink>
      </div>
    </>
  );
}

/** Quantity stepper + mint button; walks the visitor through wallet and vault key first. */
function MintControls({
  col,
  state,
  showView,
  onDone,
  onMinted,
}: {
  col: Collection;
  state: ReturnType<typeof mintState>;
  showView?: boolean;
  onDone?: () => void;
  onMinted?: (n: number, first: bigint | null, revealed?: boolean) => void;
}) {
  const { chain, session, run, connectWallet, busy, version } = useApp();
  const [qty, setQty] = useState(1);
  const { data: mine } = useLoad(() => (chain ? mintedBy(chain, col.address, chain.account) : null), [chain, col.address, version]);
  const left = publicLeft(col);
  const walletLeft = mine === undefined ? col.maxPerWallet : col.maxPerWallet > mine ? col.maxPerWallet - mine : 0n;
  const capBig = [left, walletLeft, BigInt(MAX_BATCH)].reduce((m, v) => (v < m ? v : m));
  const cap = Number(capBig);
  const q = Math.max(1, Math.min(qty, cap || 1));
  const total = col.price * BigInt(q);
  const live = state === "live";

  let action: ReactNode;
  if (!live) {
    action = (
      <Button variant="primary" size="lg" className="grow" disabled disabledReason={state === "soon" ? "The public mint has not opened yet" : "The mint is not open"}>
        {state === "soon" ? (
          <>
            Mint opens in <Countdown to={Number(col.startTime)} />
          </>
        ) : (
          "Not available"
        )}
      </Button>
    );
  } else if (!chain) {
    action = (
      <Button variant="primary" size="lg" className="grow" icon="wallet" onClick={() => void connectWallet()}>
        Connect wallet to mint
      </Button>
    );
  } else if (!session) {
    action = (
      <ButtonLink to="/me" variant="primary" size="lg" className="grow" icon="key">
        {hasKeyFile(chain.chainId, chain.deployment.vault) ? "Unlock your vault to mint" : "Create your vault to mint"}
      </ButtonLink>
    );
  } else if (cap <= 0 && left <= 0n) {
    action = (
      <Button variant="primary" size="lg" className="grow" disabled disabledReason="Sold out">
        Sold out
      </Button>
    );
  } else {
    action = (
      <Button
        variant="primary"
        size="lg"
        className="grow"
        loading={busy !== null && busy.startsWith("Mint")}
        disabled={busy !== null}
        onClick={async () => {
          let first: bigint | null = null;
          let revealed = false;
          const ok = await run(`Mint ${q} ${col.name}`, async (step) => {
            const receipt = await mint(chain, col.address, BigInt(q), session.accountId, total);
            first = parseEventLogs({ abi: vaultAbi, eventName: "NftMinted", logs: receipt.logs })[0]?.args.firstTokenId ?? null;
            // Store the trait draw right away (as on the collection page); remembered until
            // stored, so the PendingReveal "Reveal now" path can finish it later.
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
          if (ok) {
            setQty(1);
            onDone?.();
            onMinted?.(q, first, revealed);
          }
        }}
      >
        Mint {q} · {priceText(total)}
      </Button>
    );
  }

  // wallet allowance used up: a note replaces the stepper and the dead button
  if (live && chain && session && mine !== undefined && walletLeft <= 0n && left > 0n) {
    return (
      <div className="stack tight">
        <WalletCapNote max={col.maxPerWallet} />
        {showView && (
          <ButtonLink to={colLink(col.address)} className="hm-view">
            View collection
          </ButtonLink>
        )}
      </div>
    );
  }

  return (
    <div className="stack tight">
      <div className="hm-mint-btns">
        {live && chain && session && cap > 1 && <Stepper value={q} onChange={setQty} max={cap} label="Quantity to mint" />}
        {action}
        {showView && (
          <ButtonLink to={colLink(col.address)} size="lg" className="hm-view">
            View collection
          </ButtonLink>
        )}
      </div>
      {live && chain && mine !== undefined && (
        <div className="hint">
          You minted {fmtInt(mine)} of {fmtInt(col.maxPerWallet)} allowed per wallet.
        </div>
      )}
      {live && <LowBalanceHint />}
    </div>
  );
}

/**
 * Pixel ice hole drawn as one SVG of 1-pixel rects (2 CSS px per pixel, the same
 * scale as an 80px Qelvin). `back` is the whole hole, `front` only the near rim
 * that Qelvin's body dips behind.
 */
const HOLE_W = 44;
const HOLE_H = 12;
function holeRects(front: boolean) {
  const out: { x: number; y: number; w: number; c: string }[] = [];
  const cy = (HOLE_H - 1) / 2;
  const seg = (x: number, y: number, w: number, c: string) => w > 0 && out.push({ x, y, w, c });
  for (let y = 0; y < HOLE_H; y++) {
    const dy = (y - cy) / (HOLE_H / 2);
    const half = Math.round((HOLE_W / 2) * Math.sqrt(Math.max(0, 1 - dy * dy)));
    if (half <= 0) continue;
    const iy = (y - cy) / (HOLE_H / 2 - 2);
    const ih = Math.abs(iy) < 1 ? Math.round((HOLE_W / 2 - 4) * Math.sqrt(1 - iy * iy)) : 0;
    const lower = y > cy;
    const rim = lower ? "var(--px-w)" : "var(--px-W)";
    const x0 = HOLE_W / 2 - half;
    if (front) {
      // near rim only: the lower half of the ring, drawn over Qelvin's body
      if (!lower) continue;
      seg(x0, y, half - ih, rim);
      seg(HOLE_W / 2 + ih, y, half - ih, rim);
      if (y === HOLE_H - 1 && ih === 0) seg(x0 + 3, y, half * 2 - 6, "var(--px-b)");
      continue;
    }
    seg(x0, y, half * 2, rim);
    if (ih > 0) seg(HOLE_W / 2 - ih, y, ih * 2, y < cy ? "var(--px-N)" : "var(--px-K)");
  }
  return out;
}
const HOLE_BACK = holeRects(false);
const HOLE_FRONT = holeRects(true);

function Hole({ front }: { front?: boolean }) {
  const rects = front ? HOLE_FRONT : HOLE_BACK;
  return (
    <svg className={front ? "hm-hole-front" : "hm-hole-back"} viewBox={`0 0 ${HOLE_W} ${HOLE_H}`} shapeRendering="crispEdges" aria-hidden>
      {rects.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.c} />
      ))}
    </svg>
  );
}

/** Qelvin pops out of an ice hole in the hero floor, waves, and ducks back in. Static peek under reduced motion. */
function IcePeek({ paused }: { paused?: boolean }) {
  return (
    <div className={`hm-peek ${paused ? "paused" : ""}`} aria-hidden>
      <Hole />
      <div className="hm-peek-well">
        <div className="hm-peek-pop">
          <Qelvin pose="wave" size={80} />
        </div>
      </div>
      <Hole front />
      <i className="hm-peek-splash" />
    </div>
  );
}

/** Shown in the mint box right after a successful mint: a snow burst and a jumping Qelvin. */
function MintParty({ n, first, revealed, col, onClose }: { n: number; first: bigint | null; revealed: boolean; col: Collection; onClose: () => void }) {
  return (
    <div className="hm-party" role="status">
      <Celebrate qelvin size={80} />
      <div className="hm-party-txt">
        <b>
          Minted {n} {col.name}
        </b>
        <span>
          {n === 1 ? "It is" : "They are"} in your vault now.
          {col.onchainTraits &&
            (revealed
              ? " Traits are stored on chain."
              : " Traits are drawn from the next block and shown once they are stored on chain, so the art shows as revealing until then.")}
        </span>
        {first !== null && (
          <span className="cp-minted-art">
            {Array.from({ length: Math.min(n, 10) }, (_, i) => first + BigInt(i)).map((id) => (
              <Link key={String(id)} to={itemLink(col.address, id)} title={`${col.name} #${id}`}>
                <TokenImg col={col} id={id} />
              </Link>
            ))}
          </span>
        )}
        <div className="row tight">
          <ButtonLink to="/me" variant="primary" size="sm" iconRight="arrow">
            Open your vault
          </ButtonLink>
          <Button size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Last five Genesis mints from vault events; new arrivals dissolve in. */
function JustMinted({ col, ids }: { col: Collection; ids: bigint[] }) {
  const seen = useRef<Set<string> | null>(null);
  const first = seen.current === null;
  const fresh = new Set(ids.map(String).filter((id) => first || !seen.current!.has(id)));
  useEffect(() => {
    seen.current = new Set(ids.map(String));
  });
  return (
    <div className="hm-recent panel" aria-label="Just minted">
      <span className="hm-recent-label">Just minted</span>
      <ul className="hm-recent-stack">
        {[...ids].reverse().map((id, i) => (
          <li key={String(id)} className={fresh.has(String(id)) ? "just-minted" : ""} style={{ animationDelay: first ? `${i * 90}ms` : undefined }}>
            <a className="px-frame" href={`#${itemLink(col.address, id)}`} title={`${col.name} #${id}`}>
              <TokenImg col={col} id={id} />
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------- rail

function Rail({ data, genesis }: { data?: HomeData; genesis?: Collection }) {
  const { gate } = useApp();
  if (!data) {
    return (
      <aside className="hm-rail panel" aria-label="Partner drops" aria-busy="true">
        <div className="panel-h">
          <span className="kicker plain hm-rail-title">Partner drops</span>
        </div>
        <div className="hm-rail-list">
          {[0, 1, 2, 3].map((i) => (
            <div className="hm-drop" key={i}>
              <Skeleton w={56} h={56} radius={12} />
              <div className="grow stack tight">
                <Skeleton w="60%" />
                <Skeleton w="40%" h={10} />
                <Skeleton w="90%" h={4} />
              </div>
            </div>
          ))}
        </div>
      </aside>
    );
  }
  const order = { live: 0, soon: 1, soldout: 2, ended: 3, setup: 4 } as const;
  const partners = data.cols
    .filter((c) => !c.official && c.sealed)
    .sort((a, b) => order[mintState(a, BigInt(data.now))] - order[mintState(b, BigInt(data.now))] || Number(b.startTime - a.startTime))
    .slice(0, 5);
  const open = gate?.launchesOpen ?? false;

  if (partners.length === 0 && !open) return <PreLaunchRail data={data} genesis={genesis} />;

  return (
    <aside className="hm-rail panel rise" style={riseStyle(2)} aria-labelledby="hm-rail-title">
      <div className="panel-h">
        <h2 id="hm-rail-title" className="kicker plain hm-rail-title">
          Partner drops
        </h2>
      </div>
      {partners.length === 0 ? (
        <EmptyState compact title="No partner drops yet" pose="wave" action={<ButtonLink to="/create" variant="primary" size="sm">Launch a collection</ButtonLink>}>
          The launchpad is open to everyone.
        </EmptyState>
      ) : (
        <ul className="hm-rail-list">
          {partners.map((c, i) => (
            <li key={c.address} className="rise" style={riseStyle(i + 3)}>
              <PartnerRow col={c} now={data.now} />
            </li>
          ))}
        </ul>
      )}
      <div className="hm-rail-note px-frame">
        <Qelvin pose="think" size={40} className="hm-rail-q" />
        <span className="ico px-frame" aria-hidden>
          <Icon name={open ? "unlock" : "lock"} />
        </span>
        <span>
          {open ? (
            <>
              Anyone can launch a collection now. <Link to="/create" className="link">Open Studio</Link>
            </>
          ) : (
            <>
              Creator Studio is open to allowlisted creators for now. <Link to="/create" className="link">Learn more</Link>
            </>
          )}
        </span>
      </div>
    </aside>
  );
}

function PartnerRow({ col, now }: { col: Collection; now: number }) {
  const s = mintState(col, BigInt(now));
  return (
    <a className="hm-drop" href={`#${colLink(col.address)}`}>
      <span className="hm-drop-art px-frame">
        <CollectionImg col={col} />
      </span>
      <span className="grow">
        <span className="row between tight">
          <span className="hm-drop-nm truncate">{col.name}</span>
          {s === "live" && <Badge tone="live">Live</Badge>}
          {s === "soon" && <Badge tone="soon">Soon</Badge>}
          {s === "soldout" && <Badge>Sold out</Badge>}
          {s === "ended" && <Badge>Ended</Badge>}
        </span>
        <span className="hm-drop-sub">
          by <span className="mono">{byline(col)}</span> · {s === "soon" ? `Starts ${startsIn(col.startTime, now)}` : mintPriceText(col)}
        </span>
        {s === "soon" ? (
          <span className="hm-drop-prog">
            <Icon name="clock" size="sm" className="faint" />
            <span>
              {mintPriceText(col)} · {fmtInt(col.maxSupply)} supply
            </span>
          </span>
        ) : (
          <span className="hm-drop-prog">
            <Progress value={Number(col.totalMinted)} max={Number(col.maxSupply)} variant="thin" label={`${col.name} minted`} />
            <span className="num">{mintedPct(col.totalMinted, col.maxSupply)}</span>
          </span>
        )}
      </span>
    </a>
  );
}

function PreLaunchRail({ data, genesis }: { data: HomeData; genesis?: Collection }) {
  const { gate } = useApp();
  const row = genesis ? data.rows.find((r) => r.col.address === genesis.address) : undefined;
  const gs = genesis ? mintState(genesis, BigInt(data.now)) : "setup";
  const genesisDone = gs === "soldout" || gs === "ended";
  const states = launchMilestones({
    genesisDone,
    genesisLive: gs === "live",
    allowlistCount: gate?.allowlist.length ?? 0,
    launchesOpen: !!gate?.launchesOpen,
  });
  const subs = ["The house collection mints here before partner launches.", "Allowlisted partners launch their drops.", "Any wallet can launch a collection."];
  const steps = MILESTONE_TITLES.map((label, i) => ({ label, sub: subs[i], state: states[i] }));
  const tag = { done: "Done", now: "Now", along: "Allowlist", next: "Next", later: "Later" } as const;
  return (
    <aside className="hm-rail panel hm-prelaunch rise" style={riseStyle(2)} aria-labelledby="hm-rail-title">
      <div className="panel-h">
        <h2 id="hm-rail-title" className="kicker plain hm-rail-title">
          Partner drops
        </h2>
      </div>
      <div className="hm-pre-hero">
        <span className="hm-pre-q">
          <Qelvin pose="think" size={80} />
          <span className="hm-bubble px-frame" aria-hidden>
            soon
          </span>
        </span>
        <div>
          <h3 className="t-brand-md">Community drops open after Genesis</h3>
          <p>Partner collections will show up here as they launch.</p>
        </div>
      </div>
      <ol className="hm-steps">
        {steps.map((s, i) => (
          <li key={s.label} className={`is-${s.state}`}>
            <span className="n px-frame" aria-hidden>
              {s.state === "done" ? <Icon name="check" size="sm" /> : i + 1}
            </span>
            <span className="grow">
              <b>{s.label}</b>
              <span>{s.sub}</span>
            </span>
            <span className={`hm-step-tag ${s.state}`}>{tag[s.state]}</span>
          </li>
        ))}
      </ol>
      <div className="hm-pre-stats px-frame">
        <Stat size="sm" label="Owners" value={row ? fmtInt(row.owners) : "—"} />
        <Stat size="sm" label="Floor" value={row?.floor != null ? eth(row.floor) : "—"} unit={row?.floor != null ? "ETH" : undefined} />
        <Stat size="sm" label="Listed" value={row ? fmtInt(row.listed) : "—"} />
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------- market table

type Mode = "trending" | "top";
type Range = "1h" | "6h" | "24h" | "7d" | "all";
const RANGE_SEC: Record<Range, number> = { "1h": 3600, "6h": 6 * 3600, "24h": 86400, "7d": 7 * 86400, all: 0 };
const RANGE_LABEL: Record<Range, string> = { "1h": "1h", "6h": "6h", "24h": "24h", "7d": "7d", all: "All" };

function MarketSection({ data, query }: { data?: HomeData; query: string }) {
  const [mode, setMode] = useState<Mode>("trending");
  const [range, setRange] = useState<Range>("24h");
  const r = mode === "top" ? "all" : range;
  const since = RANGE_SEC[r] ? (data?.now ?? 0) - RANGE_SEC[r] : 0;
  const ql = query.toLowerCase();

  const ranked = useMemo(() => {
    if (!data) return [];
    return data.rows
      .filter((row) => row.col.sealed)
      .filter((row) => !ql || row.col.name.toLowerCase().includes(ql) || row.col.symbol.toLowerCase().includes(ql))
      .map((row) => ({ row, win: windowVolume(row, since) }))
      .sort((a, b) =>
        mode === "top"
          ? Number(b.row.volumeAll - a.row.volumeAll) || Number(b.row.col.totalMinted - a.row.col.totalMinted)
          : Number(b.win.volume - a.win.volume) || b.win.count - a.win.count || Number(b.row.volumeAll - a.row.volumeAll) || Number(b.row.col.totalMinted - a.row.col.totalMinted),
      )
      .slice(0, 10);
  }, [data, since, mode, ql]);

  return (
    <section className="section" aria-labelledby="hm-market">
      <SectionHead
        id="hm-market"
        kicker={<Kicker>Market</Kicker>}
        title={mode === "top" ? "Top collections" : "Trending collections"}
        actions={
          <>
            <Seg<Mode>
              label="Ranking"
              value={mode}
              onChange={setMode}
              options={[
                { value: "trending", label: "Trending" },
                { value: "top", label: "Top" },
              ]}
            />
            {mode === "trending" && (
              <span className="hm-range">
                <Seg<Range> label="Time range" value={range} onChange={setRange} options={(Object.keys(RANGE_SEC) as Range[]).map((v) => ({ value: v, label: RANGE_LABEL[v] }))} />
              </span>
            )}
          </>
        }
      />
      <div className="panel hm-table">
        {!data ? (
          <SkeletonRows rows={5} />
        ) : ranked.length === 0 ? (
          <EmptyState compact title={query ? "No collections match" : "No collections yet"} pose="idle">
            {query ? `Nothing matches "${query}". Clear the search to see every collection.` : "Collections appear here once they are launched."}
          </EmptyState>
        ) : (
          <Table caption={`${mode === "top" ? "Top" : "Trending"} collections, ${mode === "top" ? "all time" : RANGE_LABEL[range]} volume`}>
            <thead>
              <tr>
                <Th>Collection</Th>
                <Th num>Floor</Th>
                <Th num>Volume{mode === "trending" && range !== "all" ? ` (${RANGE_LABEL[range]})` : ""}</Th>
                <Th num hideM hideT>
                  Sales
                </Th>
                <Th num hideM>
                  Owners
                </Th>
                <Th num hideM>
                  Items
                </Th>
                <Th num hideM hideT>
                  Listed
                </Th>
                <Th num hideM>
                  Last 7 days
                </Th>
              </tr>
            </thead>
            <tbody>
              {ranked.map(({ row, win }, i) => {
                const daily = dailyVolume(row, data.now);
                const any = daily.some((v) => v > 0);
                return (
                  <tr key={row.col.address} className="clickable rise" style={riseStyle(i)} onClick={() => go(colLink(row.col.address))}>
                    <Td>
                      <a className="coll-cell" href={`#${colLink(row.col.address)}`} onClick={(e) => e.stopPropagation()}>
                        <span className="idx">{i + 1}</span>
                        <CollectionAvatar col={row.col} size={44} />
                        <CollectionName col={row.col} />
                      </a>
                    </Td>
                    <Td num>{row.floor != null ? `${eth(row.floor)} ETH` : "—"}</Td>
                    <Td num>{win.volume > 0n ? `${eth(win.volume)} ETH` : "—"}</Td>
                    <Td num hideM hideT>
                      {fmtInt(win.count)}
                    </Td>
                    <Td num hideM>
                      {fmtInt(row.owners)}
                    </Td>
                    <Td num hideM>
                      {fmtInt(row.col.totalMinted)}
                    </Td>
                    <Td num hideM hideT>
                      {row.col.totalMinted === 0n ? "—" : row.listed === 0 ? "0%" : fmtPct((row.listed / Number(row.col.totalMinted)) * 100)}
                    </Td>
                    <Td num hideM>
                      {any ? <Sparkline values={daily} tone={daily[6]! >= daily[0]! ? "up" : "down"} label={`${row.col.name} daily sale volume, last 7 days`} /> : <span className="faint">No sales</span>}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </div>
      <p className="hint hm-table-note">Volume and sales come from marketplace sales in the vault. Floor is the cheapest active listing.</p>
    </section>
  );
}

// ---------------------------------------------------------------- drops (live, then opening soon)

function MintingNow({ data }: { data?: HomeData }) {
  const drops = useMemo(() => {
    if (!data) return [];
    const now = BigInt(data.now);
    const live = data.cols.filter((c) => mintState(c, now) === "live");
    const soon = data.cols.filter((c) => mintState(c, now) === "soon").sort((a, b) => Number(a.startTime - b.startTime));
    return [...live.sort((a, b) => Number(b.official) - Number(a.official) || pctOf(b.totalMinted, b.maxSupply) - pctOf(a.totalMinted, a.maxSupply)), ...soon].slice(0, 4);
  }, [data]);
  if (data && drops.length === 0) return null;
  return (
    <section className="section" aria-labelledby="hm-minting">
      <SectionHead id="hm-minting" kicker={<Kicker tone="aurora">Launchpad</Kicker>} title="Drops" />
      <div className="hm-drops">
        {!data
          ? [0, 1, 2, 3].map((i) => (
              <div className="hm-dcard px-frame" key={i} aria-hidden>
                <Skeleton h={150} radius={0} />
                <div className="hm-dcard-bd stack tight">
                  <Skeleton w="55%" h={16} />
                  <Skeleton w="35%" h={10} />
                  <Skeleton w="100%" h={4} />
                </div>
              </div>
            ))
          : drops.map((c, i) => <DropCard key={c.address} col={c} data={data} index={i} />)}
      </div>
    </section>
  );
}

function DropCard({ col, data, index }: { col: Collection; data: HomeData; index: number }) {
  const s = mintState(col, BigInt(data.now));
  // Three panes: the latest minted tokens, topped up with the earliest token IDs
  // (IDs run 1..totalMinted). With fewer than three minted, the collection art
  // and "not minted yet" panes keep every card the same shape.
  const ids = recentMints(data.acts, col.address, 3);
  for (let id = 1n; ids.length < 3 && id <= col.totalMinted; id++) if (!ids.includes(id)) ids.push(id);
  const art = ids.length === 0;
  const blanks = 3 - ids.length - (art ? 1 : 0);
  return (
    <a className="hm-dcard px-frame rise" style={riseStyle(index)} href={`#${colLink(col.address)}`}>
      <div className="hm-dcard-cov tiles">
        {art && <CollectionImg col={col} />}
        {ids.map((id) => (
          <TokenImg key={String(id)} col={col} id={id} />
        ))}
        {Array.from({ length: blanks }, (_, i) => (
          <span key={`b${i}`} className="hm-dcard-blank" aria-hidden>
            <Qelvin pose="sleep" size={40} still />
            <span>Not minted yet</span>
          </span>
        ))}
        <span className="hm-dcard-badge">{s === "live" ? <Badge tone="live">Live</Badge> : <Badge tone="soon">{cap(startsIn(col.startTime, data.now))}</Badge>}</span>
      </div>
      <div className="hm-dcard-bd">
        <span className="hm-dcard-av">
          <CollectionAvatar col={col} size={48} />
        </span>
        <div className="hm-dcard-nm">
          <CollectionName col={col} />
        </div>
        <div className="hm-dcard-sub">
          by <span className={col.official ? "" : "mono"}>{byline(col)}</span>
        </div>
        <Progress value={Number(col.totalMinted)} max={Number(col.maxSupply)} variant="thin" label={`${col.name} minted`} />
        <div className="hm-dcard-ft">
          <div>
            <span>Price</span>
            <b>{mintPriceText(col)}</b>
          </div>
          <div className="r">
            <span>Minted</span>
            <b className="num">
              {fmtInt(col.totalMinted)} / {fmtInt(col.maxSupply)}
            </b>
          </div>
        </div>
      </div>
    </a>
  );
}

// ---------------------------------------------------------------- freshly listed

function FreshlyListed({ data, genesis }: { data?: HomeData; genesis?: Collection }) {
  const colsBy = useMemo(() => new Map((data?.cols ?? []).map((c) => [c.address.toLowerCase(), c])), [data]);
  const own = data && genesis ? data.listings.filter((l) => l.collection.toLowerCase() === genesis.address.toLowerCase()) : [];
  const useGenesis = own.length > 0;
  const items = (useGenesis ? own : (data?.listings ?? [])).slice(0, 6);
  return (
    <section className="section" aria-labelledby="hm-fresh">
      <SectionHead
        id="hm-fresh"
        kicker={useGenesis ? <Kicker tone="gold">{genesis!.name}</Kicker> : <Kicker>Marketplace</Kicker>}
        title="Freshly listed"
        actions={
          genesis && (
            <ButtonLink to={colLink(useGenesis ? genesis.address : (items[0]?.collection ?? genesis.address))} size="sm" iconRight="arrow">
              Browse all
            </ButtonLink>
          )
        }
      />
      {!data ? (
        <div className="hm-fresh">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <NftCardSkeleton key={i} index={i} />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="panel">
          <EmptyState compact title="No listings yet" pose="think" action={genesis && <ButtonLink to={colLink(genesis.address)} variant="secondary" size="sm">Browse {genesis.name}</ButtonLink>}>
            Items listed for sale show up here.
          </EmptyState>
        </div>
      ) : (
        <div className="hm-fresh">
          {items.map((l, i) => {
            const col = colsBy.get(l.collection.toLowerCase());
            if (!col) return null;
            return (
              <NftCard
                key={`${l.collection}:${l.tokenId}`}
                col={col}
                tokenId={l.tokenId}
                price={l.price}
                lastSale={data.lastSale.get(`${l.collection.toLowerCase()}:${l.tokenId}`) ?? null}
                index={i}
                action={<a href={`#${itemLink(col.address, l.tokenId)}`} aria-label={`Buy ${col.name} #${l.tokenId} for ${ethExact(l.price)} ETH`}>Buy now</a>}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- vault band

function VaultBand() {
  const steps = [
    { icon: "sparkle" as const, title: "Mint or buy", text: "New items go straight into your vault account, not a plain wallet." },
    { icon: "key" as const, title: "Sign with your vault key", text: "Listing, transfers and withdrawals need a one-time LMS signature plus your connected wallet." },
    { icon: "send" as const, title: "Withdraw any time", text: "Move an item out to your connected wallet whenever you choose." },
  ];
  return (
    <section className="section hm-band panel" aria-labelledby="hm-band">
      <span className="hm-band-ice" aria-hidden />
      <div className="hm-band-intro">
        <div className="hm-band-guard" aria-hidden>
          <span className="hm-bubble px-frame">wallet + key</span>
          <Qelvin pose="shield" size={120} />
          <span className="hm-band-floe" />
        </div>
        <div className="stack tight">
          <Kicker tone="aurora">Your vault</Kicker>
          <h2 id="hm-band" className="h-md">
            Every item lives in your vault
          </h2>
          <p>Your penguins are held in a vault account. Only your wallet plus your vault key can move them.</p>
          <div>
            <ButtonLink to="/me" size="sm" iconRight="arrow">
              Open your vault
            </ButtonLink>
          </div>
        </div>
      </div>
      <ol className="hm-band-steps">
        {steps.map((s, i) => (
          <li key={s.title} className="px-frame">
            <span className="n px-frame" aria-hidden>
              {i + 1}
            </span>
            <div>
              <b>
                <Icon name={s.icon} size="sm" /> {s.title}
              </b>
              <p>{s.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

// ---------------------------------------------------------------- search

function SearchResults({ data, query }: { data: HomeData; query: string }) {
  const ql = query.toLowerCase();
  const cols = data.cols.filter((c) => c.name.toLowerCase().includes(ql) || c.symbol.toLowerCase().includes(ql) || c.address.toLowerCase().startsWith(ql));
  const m = /^(.*?)\s*#?\s*(\d+)$/.exec(ql);
  const items: { col: Collection; id: bigint }[] = [];
  if (m) {
    const id = BigInt(m[2]!);
    for (const c of data.cols) {
      if (m[1] && !c.name.toLowerCase().includes(m[1].trim())) continue;
      if (id >= 1n && id <= c.totalMinted) items.push({ col: c, id });
    }
  }
  const price = new Map(data.listings.map((l) => [`${l.collection.toLowerCase()}:${l.tokenId}`, l.price]));
  return (
    <section className="hm-search panel" aria-labelledby="hm-search" aria-live="polite">
      <div className="row between wrap-row">
        <h2 id="hm-search" className="h-sm">
          Results for “{query}”
        </h2>
        <span className="hint">
          {cols.length} collection{cols.length === 1 ? "" : "s"}
          {items.length ? ` · ${items.length} item${items.length === 1 ? "" : "s"}` : ""}
        </span>
      </div>
      {cols.length === 0 && items.length === 0 ? (
        <p className="muted">No collections or items match. Try a collection name or an item like “Genesis #12”.</p>
      ) : (
        <>
          {cols.length > 0 && (
            <ul className="hm-search-cols">
              {cols.slice(0, 6).map((c) => (
                <li key={c.address}>
                  <a className="hm-search-col px-frame" href={`#${colLink(c.address)}`}>
                    <CollectionAvatar col={c} size={40} />
                    <span className="grow">
                      <CollectionName col={c} />
                      <span className="hint">
                        {fmtInt(c.totalMinted)} / {fmtInt(c.maxSupply)} minted · {mintPriceText(c)}
                      </span>
                    </span>
                    <Icon name="right" size="sm" className="faint" />
                  </a>
                </li>
              ))}
            </ul>
          )}
          {items.length > 0 && (
            <div className="hm-fresh">
              {items.slice(0, 6).map(({ col, id }) => (
                <NftCard key={`${col.address}:${id}`} col={col} tokenId={id} price={price.get(`${col.address.toLowerCase()}:${id}`) ?? null} />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
