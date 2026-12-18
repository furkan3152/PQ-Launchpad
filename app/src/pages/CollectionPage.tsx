import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { formatEther, parseEventLogs, type Address } from "viem";
import { collectionAbi, factoryAbi, vaultAbi } from "../abi.generated";
import { useApp } from "../state";
import { explain, soloReader, type Reader } from "../lib/chain";
import { hasKeyFile } from "../lib/keystore";
import {
  activeListings,
  activity,
  chance,
  fmtPct,
  hasWindow,
  mintState,
  ownerOfCached,
  pool,
  READS_AT_ONCE,
  publicLeft,
  readCollection,
  supplyText,
  statsFor,
  traitSchema,
  type Activity,
  type CategoryDef,
  type Collection,
  type Listing,
} from "../lib/market";
import { finishReveal, mint } from "../lib/session";
import { isNotCollection } from "../lib/gate";
import { addPendingReveal, clearPendingReveal } from "../lib/pendingReveal";
import { useDocTitle } from "../lib/title";
import { fmtUtc, freeMintOpen } from "../lib/stages";
import { Countdown, MintStages, NextStageCompact, isFeeMint, mintPriceText, useGenesisStages, useStageNow } from "../components/MintStages";
import { FreeClaim } from "../components/FreeClaim";
import { GenesisApology } from "../components/GenesisApology";
import { isCancelledGenesis } from "../lib/launch";
import { LowBalanceHint } from "../components/Testnet";
import type { GenesisStages } from "../lib/chain";
import { parseEthInput, priceRangeCheck } from "../lib/ethText";
import {
  WalletCapNote,
  AccountRef,
  Badge,
  Button,
  ButtonLink,
  Callout,
  Chip,
  Celebrate,
  CollectionImg,
  CopyAddress,
  EmptyState,
  Icon,
  IconButton,
  Input,
  NotCollectionWarning,
  Loading,
  NftCard,
  NftCardSkeleton,
  OfficialBadge,
  Progress,
  Qelvin,
  RankChip,
  Seg,
  Select,
  Sheet,
  Skeleton,
  SkeletonText,
  Stat,
  StatusPill,
  Table,
  Tabs,
  Td,
  Th,
  Ticker,
  TokenImg,
  colLink,
  eth,
  ethExact,
  ethN,
  fmtInt,
  mintedPct,
  rarityReady,
  itemLink,
  Link,
  useAutoRetry,
  useInView,
  useReducedMotion,
  useRefreshOnVisible,
} from "../components/ui";
import { ActivityTable } from "../components/ActivityTable";
import { BuyModal } from "../components/TradeModals";
import { useTraitReads } from "../components/traitReads";

const PAGE = 40;
const lc = (a: string) => a.toLowerCase();

// ------------------------------------------------------------------ data

/**
 * Current holder of every minted token, derived from vault events (mint, sale,
 * move, unvault). Tokens whose last event is an unvault are checked on chain,
 * since they may have changed hands outside the vault or been deposited back.
 */
async function holders(r: Reader, col: Collection, acts: Activity[]): Promise<Map<bigint, string>> {
  const own = new Map<bigint, string>();
  /** Tokens whose last vault event is an unvault, with that event as the cache key. */
  const outside = new Map<bigint, string>();
  for (let i = acts.length - 1; i >= 0; i--) {
    const a = acts[i]!; // oldest to newest
    if (a.kind === "mint") {
      for (let id = a.first; id < a.first + a.quantity; id++) own.set(id, `a:${a.account}`), outside.delete(id);
    } else if (a.kind === "sale" || a.kind === "transfer" || a.kind === "deposit") {
      own.set(a.tokenId, `a:${a.account}`);
      outside.delete(a.tokenId);
    } else if (a.kind === "burn") {
      own.delete(a.tokenId);
      outside.delete(a.tokenId);
    } else if (a.kind === "unvault") {
      own.set(a.tokenId, `w:${lc(a.to)}`);
      outside.set(a.tokenId, `${a.block}:${a.tx}`);
    }
  }
  // ownerOf answers are reused for a few minutes (ownerOfCached), so the minute refresh
  // does not re-read every withdrawn token.
  await pool([...outside], READS_AT_ONCE, async ([id, sig]) => {
    const owner = await ownerOfCached(r, col.address, id, sig);
    if (lc(owner) === lc(r.deployment.vault)) {
      const acct = await r.publicClient.readContract({ address: r.deployment.vault, abi: vaultAbi, functionName: "ownerAccount", args: [col.address, id] });
      own.set(id, `a:${acct}`);
    } else own.set(id, `w:${lc(owner)}`);
  });
  return own;
}

/** Changes whenever the collection's vault activity changes (activity is newest first). */
const actsSig = (acts: Activity[]) => `${acts.length}:${acts[0]?.tx ?? ""}:${acts[0]?.block ?? ""}`;
/** With no new activity, listings and holders are re-read at most this often. */
const QUIET_REFRESH_MS = 180_000;

interface PageData {
  col: Collection;
  schema: CategoryDef[];
  acts: Activity[];
  listings: Listing[];
  owners: Map<bigint, string> | null;
}

/**
 * `head` is the collection itself, read first (one round trip): the header, stats and mint
 * box show from it while activity, listings and traits (which scan the vault's log history)
 * are still loading.
 */
type CollectionState = { head?: Collection; data?: PageData; error?: string; notFound?: boolean; slow?: boolean; failures?: number };

/** Shown under the skeleton once a first load takes longer than this. */
const SLOW_MS = 8000;

function useCollection(address: Address) {
  const { reader, version } = useApp();
  const [state, setState] = useState<CollectionState>({});
  const [nonce, setNonce] = useState(0);
  // Other people's listings, sales and mints: re-read when the tab comes back or every minute.
  const fresh = useRefreshOnVisible();
  const retry = useCallback(() => setNonce((n) => n + 1), []);
  /** Listings and holders of the last pass, reused while nothing new happened (see QUIET_REFRESH_MS). */
  const last = useRef<{ address: string; sig: string; at: number; listings: Listing[]; owners: Map<bigint, string> | null } | null>(null);
  const lastVersion = useRef(version);
  useEffect(() => {
    if (!reader) return;
    let live = true;
    // A transaction of this user (version bump) must show at once: no reuse then.
    const forced = lastVersion.current !== version;
    lastVersion.current = version;
    const slow = window.setTimeout(() => live && setState((s) => (s.data ? s : { ...s, slow: true })), SLOW_MS);
    (async () => {
      // The history scan does not depend on the collection read: start both at once.
      const allP = activity(reader);
      allP.catch(() => {});
      // Its own request (soloReader), so the header is not held up by the log scan's requests.
      const col = await readCollection(soloReader(reader), address);
      if (!live) return;
      setState((s) => ({ ...s, head: col }));
      const [schema, all] = await Promise.all([traitSchema(reader, col), allP]);
      const acts = all.filter((a) => lc(a.collection) === lc(address));
      const sig = actsSig(acts);
      const prev = last.current;
      const quiet = !forced && !!prev && prev.address === lc(address) && prev.sig === sig && Date.now() - prev.at < QUIET_REFRESH_MS;
      const listings = quiet ? prev.listings : await activeListings(reader, acts);
      if (!live) return;
      // Keep the holder count already on screen while it is read again.
      setState((s) => ({
        failures: s.failures,
        head: col,
        data: { col, schema, acts, listings, owners: s.data && lc(s.data.col.address) === lc(address) ? s.data.owners : null },
      }));
      if (quiet && prev.owners) return;
      // Holder count can need extra reads; fill it in afterwards.
      const owners = await holders(reader, col, acts).catch(() => null);
      if (!live) return;
      last.current = { address: lc(address), sig, at: Date.now(), listings, owners };
      setState((s) => ({ failures: s.failures, head: col, data: { col, schema, acts, listings, owners: owners ?? s.data?.owners ?? null } }));
    })()
      .catch(async (e) => {
        if (!live) return;
        // "Not found" only when the factory itself says so; any other failure is the network.
        const known = await reader.publicClient
          .readContract({ address: reader.deployment.factory, abi: factoryAbi, functionName: "isCollection", args: [address] })
          .catch(() => null);
        if (!live) return;
        // Every failed pass bumps `failures`, which arms the next automatic retry.
        setState((s) => {
          const failures = (s.failures ?? 0) + 1;
          if (s.data) return { ...s, failures };
          return known === false ? { notFound: true, failures } : { error: explain(e), slow: s.slow, failures, head: s.head };
        });
      })
      .finally(() => window.clearTimeout(slow));
    return () => {
      live = false;
      window.clearTimeout(slow);
    };
  }, [reader, address, version, nonce, fresh]);
  useAutoRetry(!!state.error && !state.data, !!state.data, retry, state.failures ?? 0);
  return { ...state, retry };
}

// ------------------------------------------------------------------ page

export function CollectionPage({ address, tab }: { address: Address; tab: "items" | "activity" }) {
  const { readerError, retryReader, reader } = useApp();
  const { data, head: anyHead, error, notFound, slow, retry } = useCollection(address);
  if (notFound || isNotCollection(error)) return <NotCollectionWarning address={address} />;
  // The collection read already passed the factory check (readCollection); show it while the rest loads.
  const head = anyHead && lc(anyHead.address) === lc(address) ? anyHead : undefined;
  if (!data && head) return <CollectionView col={head} error={error} retry={retry} slow={slow} />;
  if (!data && ((!reader && readerError) || error))
    return (
      <div className="page">
        <EmptyState
          as="h1"
          title="Could not reach the network"
          pose="think"
          action={
            <>
              <Button variant="primary" icon="refresh" onClick={!reader ? retryReader : retry}>
                Retry
              </Button>
              <ButtonLink to="/">Back to Explore</ButtonLink>
            </>
          }
        >
          {!reader ? readerError : error} We'll keep trying in the background.
        </EmptyState>
      </div>
    );
  if (!data) return <CollectionSkeleton slow={slow} />;
  return <CollectionView col={data.col} data={data} tab={tab} />;
}

/**
 * The collection page. Without `data` (activity, listings and traits still loading) the
 * header, supply and mint box show from `col`, and the market stats and the item grid wait
 * as skeletons: never a 0 that only means "not read yet".
 */
function CollectionView({
  col,
  data,
  tab = "items",
  error,
  retry,
  slow,
}: {
  col: Collection;
  data?: PageData;
  tab?: "items" | "activity";
  error?: string;
  retry?: () => void;
  slow?: boolean;
}) {
  useDocTitle(col.name);
  const stages = useGenesisStages();
  // Ticks over at each stage start (not every second), so the mint opens without a reload.
  const now = useStageNow(col, stages);
  const state = mintState(col, BigInt(now));
  const showMint = state === "live" || state === "soon";
  const stats = data ? statsFor(col.address, data.acts, data.listings) : null;
  const minted = Number(col.totalMinted);
  const owners = data?.owners ?? null;
  const uniqueOwners = owners ? new Set(owners.values()).size : null;
  const wait = <Skeleton w={64} h={22} />;
  const [sheet, setSheet] = useState(false);

  return (
    <div className="cp">
      <Banner col={col} state={state} />
      <div className="page">
        <section className={`cp-head ${showMint ? "with-mint" : ""}`}>
          <div className="cp-left">
            <Identity col={col} state={state} />
            {(state === "live" || state === "soon") && (
              <div className="cp-mint-inline px-frame show-m">
                <div className="grow">
                  <div className="cp-mintbar-p">{mintPriceText(col)}</div>
                  <div className="hint">
                    {state === "soon" ? (
                      <NextStageCompact col={col} stages={stages} />
                    ) : (
                      <>
                        {fmtInt(col.totalMinted)} / {fmtInt(col.maxSupply)} minted · {mintedPct(col.totalMinted, col.maxSupply)}
                      </>
                    )}
                  </div>
                </div>
                <Button variant="primary" onClick={() => setSheet(true)}>
                  {state === "soon" ? "Schedule" : "Mint"}
                </Button>
              </div>
            )}
            <div className="cp-stats rise" style={{ ["--i" as string]: 3 }}>
              <Stat
                label="Floor price"
                value={!stats ? wait : stats.floor === null ? "—" : <Ticker value={Number(formatEther(stats.floor))} format={(n) => trimEth(n)} />}
                unit={!stats || stats.floor === null ? undefined : "ETH"}
              />
              <Stat label="Total volume" value={!stats ? wait : <Ticker value={Number(formatEther(stats.volume))} format={(n) => trimEth(n)} />} unit={stats ? "ETH" : undefined} />
              <Stat
                label={`Listed${stats && minted ? ` · ${stats.listed} of ${fmtInt(minted)}` : ""}`}
                value={!stats ? (minted ? wait : "—") : minted ? fmtPct((stats.listed / minted) * 100) : "—"}
              />
              <Stat
                label="Owners (unique)"
                value={uniqueOwners === null ? (minted ? <Skeleton w={48} h={20} /> : "—") : <Ticker value={uniqueOwners} />}
                unit={uniqueOwners && minted ? `${Math.round((uniqueOwners / minted) * 100)}%` : undefined}
              />
              <Stat label="Items" value={<Ticker value={minted} />} unit={`/ ${fmtInt(col.maxSupply)}`} />
              <Stat label="Creator earnings" value={`${col.royaltyBps / 100}%`} />
            </div>
            <ReserveNote col={col} />
            {/* Public mint over (sold out / ended) but the GTD mint may still be open. */}
            {!showMint && <FreeClaim col={col} />}
          </div>
          {showMint && <MintBox col={col} state={state} stages={stages} />}
        </section>
        {isCancelledGenesis(col) && <GenesisApology className="cp-sorry" />}
      </div>

      {!data ? (
        <>
          {error && (
            <div className="page">
              <Callout tone="danger" icon="alert">
                <span>Could not load items and activity. {error} Retrying on its own.</span>{" "}
                {retry && (
                  <Button size="sm" variant="ghost" icon="refresh" onClick={retry}>
                    Retry now
                  </Button>
                )}
              </Callout>
            </div>
          )}
          <BodySkeleton slow={slow} />
        </>
      ) : tab === "items" ? (
        <Items data={data} />
      ) : (
        <>
          <StickyBar col={col} tab="activity" />
          <div className="page">
            <ActivityPanel col={col} acts={data.acts} />
          </div>
        </>
      )}
      {showMint && <MintMobile col={col} state={state} stages={stages} sheet={sheet} setSheet={setSheet} />}
    </div>
  );
}

/**
 * "3,333 total · 150 team reserve (n minted) · 3,183 public" when the collection has a team reserve:
 * tokens the creator mints free, out of maxSupply, that the public mint never sells.
 */
function ReserveNote({ col }: { col: Collection }) {
  const text = supplyText(col, { reserveMinted: true });
  return text ? <p className="hint cp-reserve">{text}</p> : null;
}

const trimEth = (n: number) => ethN(n);

// ------------------------------------------------------------------ banner + identity

/**
 * Fixed 5:1 banner so the header never jumps between loading and loaded.
 * Official: the Genesis crew art. Partners: one row of real minted tokens standing
 * on the ice shelf. Nothing minted yet: the night sky with a plaque and a sleeping Qelvin.
 */
function Banner({ col, state }: { col: Collection; state: ReturnType<typeof mintState> }) {
  const [ref, visible] = useInView<HTMLDivElement>();
  const reduce = useReducedMotion();
  const minted = Number(col.totalMinted);
  const shown = Math.min(minted, 7);
  const ids = Array.from({ length: shown }, (_, i) => BigInt(i + 1));
  return (
    <div className={`cp-banner ${col.official ? "is-official" : "is-partner"}`} ref={ref} aria-hidden>
      {col.official ? (
        <div className="cp-banner-art hero-in" style={{ backgroundImage: "url(/ui/genesis-banner.png)" }} />
      ) : (
        <div className="cp-scene">
          {!reduce && <div className={`aurora ${visible ? "" : "paused"}`} />}
          {ids.length > 0 ? (
            <ul className="cp-lineup hero-in">
              {ids.map((id, i) => (
                <li key={String(id)} className="px-frame" style={{ ["--i" as string]: i }}>
                  <TokenImg col={col} id={id} />
                </li>
              ))}
            </ul>
          ) : (
            <div className="cp-plaque-wrap">
              {state !== "live" && <Qelvin pose="sleep" size={80} />}
              <span className="cp-plaque px-frame">
                {state === "soon" ? `Opens ${when(col.startTime)}` : state === "live" ? "Nothing minted yet" : "No items"}
              </span>
            </div>
          )}
          <div className="cp-shelf" />
        </div>
      )}
      <div className="cp-banner-shade" />
    </div>
  );
}

function Identity({ col, state }: { col: Collection; state: ReturnType<typeof mintState> }) {
  const [more, setMore] = useState(false);
  const [long, setLong] = useState(false);
  const desc = useRef<HTMLParagraphElement>(null);
  // "See more" only when the 3-line clamp actually hides text.
  useEffect(() => {
    const el = desc.current;
    if (!el || more) return;
    const check = () => setLong(el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(check) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [col.description, more]);
  return (
    <div className="cp-ident rise">
      <div className={`cp-avatar px-frame ${col.official ? "is-official" : ""}`}>
        <CollectionImg col={col} />
      </div>
      <div className="cp-nameline">
        <h1 className="t-brand-lg">{col.name}</h1>
        {col.official && <OfficialBadge />}
        {isCancelledGenesis(col) ? <Badge>Mint closed</Badge> : state !== "live" && state !== "soon" && <StatusPill state={state} />}
      </div>
      <div className="cp-meta">
        <span>
          By{" "}
          {col.official ? (
            <b>Qwaddle</b>
          ) : (
            <>
              <b aria-label={`PQ account ${col.creatorAccountId}`}>PQ #{col.creatorAccountId.toString()}</b> <CopyAddress address={col.creator} label="Copy creator address" />
            </>
          )}
        </span>
        <span className="dot" aria-hidden>·</span>
        <span className="mono faint">{col.symbol}</span>
        <span className="dot" aria-hidden>·</span>
        <span>{col.onchainTraits ? "Fully on-chain art" : "Hosted metadata"}</span>
        <span className="dot" aria-hidden>·</span>
        <CopyAddress address={col.address} label="Copy contract address" />
        {col.official && (
          <>
            <span className="dot" aria-hidden>·</span>
            <a className="cp-treasury" href="#/treasury">
              Treasury
            </a>
          </>
        )}
      </div>
      {col.description && (
        <p ref={desc} className={`cp-desc ${more ? "" : "clamp"}`}>
          {col.description}{" "}
        </p>
      )}
      {(long || more) && (
        <button type="button" className="cp-more" aria-expanded={more} onClick={() => setMore(!more)}>
          {more ? "See less" : "See more"}
        </button>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ mint

function useMintInfo(col: Collection) {
  const { reader, chain, version } = useApp();
  const [info, setInfo] = useState<{ batch: bigint; mine: bigint | null } | null>(null);
  useEffect(() => {
    if (!reader) return;
    let live = true;
    const r = reader.publicClient;
    Promise.all([
      r.readContract({ address: col.address, abi: collectionAbi, functionName: "MAX_BATCH" }),
      // The limit counts mints sent by each wallet (mintedBy), not mints received by an account.
      chain ? r.readContract({ address: col.address, abi: collectionAbi, functionName: "mintedBy", args: [chain.account] }) : Promise.resolve(null),
    ]).then(
      ([batch, byWallet]) => live && setInfo({ batch, mine: byWallet }),
      () => live && setInfo(null),
    );
    return () => {
      live = false;
    };
  }, [reader, chain, col.address, version]);
  return info;
}

/** "Dec 8, 13:30 UTC": the same text for every visitor's time zone. */
const when = (t: bigint) => fmtUtc(Number(t));

function MintBody({ col, state, stages, onDone }: { col: Collection; state: "live" | "soon"; stages: GenesisStages | undefined; onDone?: () => void }) {
  const { chain, session, run, connectWallet, busy } = useApp();
  // While the GTD window is open, a listed wallet sees its guaranteed mint first.
  const freeFirst = freeMintOpen(col, useStageNow(col, stages));
  const info = useMintInfo(col);
  const [qty, setQty] = useState(1);
  const [pending, setPending] = useState(false);
  const [minted, setMinted] = useState<{
    n: number;
    at: number;
    capped: "wallet" | "supply" | null;
    first: bigint | null;
    /** Trait mode: whether the follow-up reveal was stored (false if it was skipped or failed). */
    revealed: boolean;
  } | null>(null);
  const left = publicLeft(col);
  const walletLeft = info?.mine != null ? col.maxPerWallet - info.mine : col.maxPerWallet;
  let cap = left < walletLeft ? left : walletLeft;
  if (info && info.batch < cap) cap = info.batch;
  const max = Math.max(0, Number(cap));
  const q = Math.max(1, Math.min(qty, max || 1));
  const total = col.price * BigInt(q);

  const doMint = async () => {
    if (!chain || !session) return;
    setPending(true);
    let first: bigint | null = null;
    let revealed = false;
    const ok = await run(`Mint ${q} × ${col.name}`, async (step) => {
      const receipt = await mint(chain, col.address, BigInt(q), session.accountId, total);
      const [ev] = parseEventLogs({ abi: vaultAbi, eventName: "NftMinted", logs: receipt.logs });
      first = ev?.args.firstTokenId ?? null;
      // Store the trait draw right away: if nothing in the collection does it within 256 L2
      // blocks, the items get the fallback traits. The mint stands even if this is declined.
      if (col.onchainTraits) {
        // Remembered until stored, so a reload mid-flow can still offer the reveal.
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
    // Caps as they stand after this mint (reads may refresh a block later).
    if (ok)
      setMinted({ n: q, at: Date.now(), first, revealed, capped: walletLeft - BigInt(q) <= 0n ? "wallet" : left - BigInt(q) <= 0n ? "supply" : null });
  };

  return (
    <>
      <div className="cp-mint-top">
        <StatusPill state={state} />
        <span className="faint">
          {state === "soon" ? "Mint schedule" : col.endTime !== 0n ? `Public mint · closes ${when(col.endTime)}` : "Public mint"}
        </span>
      </div>
      {freeFirst && <FreeClaim col={col} />}
      {(state === "soon" || (state === "live" && hasWindow(col))) && <MintStages col={col} stages={stages} big={state === "soon"} />}
      {isFeeMint(col) ? (
        <div className="cp-mint-price">
          <b>Free mint</b>
          <span>+ {ethExact(col.price)} ETH platform fee per NFT</span>
        </div>
      ) : (
        <div className="cp-mint-price">
          <b>{ethExact(col.price)}</b>
          <span>ETH each</span>
        </div>
      )}
      <Progress
        value={Number(col.totalMinted)}
        max={Number(col.maxSupply)}
        label="Minted"
        meta={[
          <>
            <b className="tx">{fmtInt(col.totalMinted)}</b> / {fmtInt(col.maxSupply)} minted
          </>,
          <b className="tx">{mintedPct(col.totalMinted, col.maxSupply)}</b>,
        ]}
      />
      <ReserveNote col={col} />
      {!freeFirst && <FreeClaim col={col} />}
      {state === "live" && minted && (
        <div className="cp-minted" role="status">
          <Celebrate key={minted.at} qelvin size={80} />
          <div className="cp-minted-t">
            <b>
              Minted {minted.n} {minted.n === 1 ? "item" : "items"}
            </b>
            <span>
              Sealed into your vault.
              {!col.onchainTraits
                ? " They join the grid as soon as the block is read."
                : minted.revealed
                  ? " Traits are drawn from the block after the mint and are now stored on chain."
                  : " The traits are not stored yet. Open an item and click Reveal now within about a minute, or the items get the fallback (most common) traits."}
            </span>
            {minted.first !== null && (
              <span className="cp-minted-art">
                {Array.from({ length: Math.min(minted.n, 10) }, (_, i) => minted.first! + BigInt(i)).map((id) => (
                  <Link key={String(id)} to={itemLink(col.address, id)} title={`${col.name} #${id}`}>
                    <TokenImg col={col} id={id} />
                  </Link>
                ))}
              </span>
            )}
            {minted.capped && (
              <span>
                {minted.capped === "supply"
                  ? "That was the last of the supply."
                  : `That is the max ${col.maxPerWallet.toString()} per wallet for this collection.`}
              </span>
            )}
            <div className="row tight">
              <ButtonLink to="/me" size="sm">
                Open vault
              </ButtonLink>
              {(onDone || !minted.capped) && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setMinted(null);
                    onDone?.();
                  }}
                >
                  {onDone ? "Done" : "Mint more"}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
      {state === "soon" && (
        <div className="cp-mint-act">
          <Button variant="primary" size="lg" className="grow" disabled disabledReason="The public mint has not opened yet">
            Mint opens in <Countdown to={Number(col.startTime)} />
          </Button>
        </div>
      )}
      {state === "live" && !minted && chain && session && info?.mine != null && walletLeft <= 0n && left > 0n ? (
        <WalletCapNote max={col.maxPerWallet} />
      ) : state === "live" && !minted && (
        <div className="cp-mint-act">
          <StepperQty value={q} max={max} onChange={setQty} disabled={max === 0} />
          {!chain ? (
            <Button variant="primary" size="lg" className="grow" onClick={() => void connectWallet()}>
              Connect wallet
            </Button>
          ) : !session ? (
            <ButtonLink to="/me" variant="primary" size="lg" className="grow" icon="key">
              {hasKeyFile(chain.chainId, chain.deployment.vault) ? "Unlock vault to mint" : "Create a vault to mint"}
            </ButtonLink>
          ) : (
            <Button
              variant="primary"
              size="lg"
              className="grow"
              loading={pending}
              disabled={max === 0 || (!!busy && !pending)}
              onClick={() => void doMint()}
            >
              Mint {q} · {ethExact(total)} ETH
            </Button>
          )}
        </div>
      )}
      {state === "live" && !minted && <LowBalanceHint />}
      <div className="hint cp-mint-note">
        {info?.mine != null && (
          <>
            You minted <b>{info.mine.toString()}</b> / {col.maxPerWallet.toString()}.{" "}
          </>
        )}
        {info?.mine == null && <>Max {col.maxPerWallet.toString()} per wallet. </>}
        Minted straight into your vault.
      </div>
    </>
  );
}

/** Quantity stepper sized to sit next to the 48px mint button. */
function StepperQty({ value, max, onChange, disabled }: { value: number; max: number; onChange: (v: number) => void; disabled?: boolean }) {
  return (
    <div className="stepper lg" role="group" aria-label="Quantity">
      <button type="button" aria-label="Decrease quantity" disabled={disabled || value <= 1} onClick={() => onChange(Math.max(1, value - 1))}>
        <Icon name="minus" size="sm" />
      </button>
      <output aria-live="polite">{value}</output>
      <button type="button" aria-label="Increase quantity" disabled={disabled || value >= max} onClick={() => onChange(Math.min(max, value + 1))}>
        <Icon name="plus" size="sm" />
      </button>
    </div>
  );
}

function MintBox({ col, state, stages }: { col: Collection; state: "live" | "soon"; stages: GenesisStages | undefined }) {
  return (
    <aside className={`cp-mint panel rise ${col.official ? "is-official" : ""}`} style={{ ["--i" as string]: 2 }} aria-label="Mint">
      {/* upcoming drops: the sleeping Qelvin lives on the banner plaque instead */}
      {state === "live" && <Qelvin pose="idle" size={80} className="cp-mint-q" />}
      <MintBody col={col} state={state} stages={stages} />
    </aside>
  );
}

/**
 * Phone mint: an inline row under the description, a sticky bar above the tab bar, and a sheet. Rendered outside .cp-head,
 * whose z-index would otherwise keep the fixed bar under the sticky toolbar.
 */
function MintMobile({
  col,
  state,
  stages,
  sheet,
  setSheet,
}: {
  col: Collection;
  state: "live" | "soon";
  stages: GenesisStages | undefined;
  sheet: boolean;
  setSheet: (v: boolean) => void;
}) {
  // While the tabs/toolbar bar scrolls through the bottom of the screen, the mint bar steps
  // aside, so the bottom never stacks three layers (toolbar, mint bar, tab bar).
  const [crowded, setCrowded] = useState(false);
  useEffect(() => {
    const bar = document.querySelector(".cp-bar");
    if (!bar || typeof IntersectionObserver === "undefined") return;
    let io: IntersectionObserver | null = null;
    const watch = () => {
      io?.disconnect();
      const band = 200; // px at the bottom of the viewport
      io = new IntersectionObserver(([e]) => setCrowded(!!e?.isIntersecting), { rootMargin: `-${Math.max(0, window.innerHeight - band)}px 0px 0px 0px` });
      io.observe(bar);
    };
    watch();
    window.addEventListener("resize", watch);
    return () => {
      io?.disconnect();
      window.removeEventListener("resize", watch);
    };
  }, []);
  return (
    <>
      <div className={`cp-mintbar show-m ${crowded ? "away" : ""}`} aria-hidden={crowded || undefined}>
        <Qelvin pose={state === "live" ? "idle" : "sleep"} size={40} />
        <div className="grow">
          <div className="cp-mintbar-p">{mintPriceText(col)}</div>
          <div className="hint">
            {state === "soon" ? (
              <NextStageCompact col={col} stages={stages} />
            ) : (
              <>
                {fmtInt(col.totalMinted)} / {fmtInt(col.maxSupply)} minted
              </>
            )}
          </div>
        </div>
        <Button variant="primary" onClick={() => setSheet(true)}>
          {state === "soon" ? "Schedule" : "Mint"}
        </Button>
      </div>
      <Sheet open={sheet} onClose={() => setSheet(false)} title={`Mint ${col.name}`}>
        <div className="cp-mint sheet-body">
          <MintBody col={col} state={state} stages={stages} onDone={() => setSheet(false)} />
        </div>
      </Sheet>
    </>
  );
}

// ------------------------------------------------------------------ sticky bar

function StickyBar({ col, tab, children }: { col: Collection; tab: "items" | "activity"; children?: ReactNode }) {
  return (
    <div className="cp-bar">
      <div className="page">
        <Tabs
          label="Collection sections"
          value={tab}
          items={[
            { id: "items", label: "Items", count: fmtInt(col.totalMinted), href: colLink(col.address) },
            { id: "activity", label: "Activity", href: `${colLink(col.address)}/activity` },
          ]}
        />
        {children}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ activity tab

type EvKind = "sale" | "list" | "transfer" | "mint";
const EV_CHIPS: { id: EvKind; label: string }[] = [
  { id: "sale", label: "Sales" },
  { id: "list", label: "Listings" },
  { id: "transfer", label: "Transfers" },
  { id: "mint", label: "Mints" },
];

function ActivityPanel({ col, acts }: { col: Collection; acts: Activity[] }) {
  const [kinds, setKinds] = useState<Set<EvKind>>(new Set());
  const shown = kinds.size ? acts.filter((a) => kinds.has((a.kind === "unvault" || a.kind === "burn" ? "transfer" : a.kind) as EvKind)) : acts;
  const toggle = (k: EvKind) => {
    const s = new Set(kinds);
    if (s.has(k)) s.delete(k);
    else s.add(k);
    setKinds(s);
  };
  return (
    <section className="cp-activity">
      <div className="row tight wrap-row cp-evchips" role="group" aria-label="Filter by event type">
        {EV_CHIPS.map((c) => (
          <Chip key={c.id} value={c.label} active={kinds.has(c.id)} onClick={() => toggle(c.id)} />
        ))}
        {kinds.size > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setKinds(new Set())}>
            Clear
          </Button>
        )}
        <span className="grow" />
        <span className="hint">{fmtInt(shown.length)} events</span>
      </div>
      <div className="panel cp-act-panel">
        <ActivityTable key={[...kinds].join()} acts={shown} cols={new Map([[lc(col.address), col]])} />
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ items tab

type Sort = "id" | "price-asc" | "price-desc" | "recent" | "rarity";
type Density = "grid" | "dense" | "list";

/** A price filter bound: a plain non-negative number ("0,0008" is read as 0.0008); null when empty or invalid. */
const parseEth = (s: string): bigint | null => parseEthInput(s);

function Items({ data }: { data: PageData }) {
  const { col, schema, acts, listings, owners } = data;
  const { session, chain, reader } = useApp();
  // Burned items (launch credits) no longer exist: leave them out of the grid.
  const ids = useMemo(() => {
    const burned = new Set(acts.filter((a) => a.kind === "burn").map((a) => a.tokenId));
    return Array.from({ length: Number(col.totalMinted) }, (_, i) => BigInt(i + 1)).filter((id) => !burned.has(id));
  }, [col.totalMinted, acts]);
  const reads = useTraitReads(reader, col.address, col.onchainTraits, ids);
  const traits = reads.traits;
  const traitsDone = schema.length > 0 && traits.size >= ids.length;

  const [filter, setFilter] = useState<Record<number, Set<number>>>({});
  const [buyNow, setBuyNow] = useState(false);
  const [minIn, setMinIn] = useState("");
  const [maxIn, setMaxIn] = useState("");
  const [range, setRange] = useState<{ min: bigint | null; max: bigint | null }>({ min: null, max: null });
  const [sort, setSort] = useState<Sort>("id");
  const [density, setDensity] = useState<Density>("grid");
  const [side, setSide] = useState(true);
  const [sheet, setSheet] = useState(false);
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [buying, setBuying] = useState<Listing | null>(null);

  const listingOf = useMemo(() => new Map(listings.map((l) => [l.tokenId, l])), [listings]);
  const lastSale = useMemo(() => {
    const m = new Map<bigint, bigint>();
    for (const a of acts) if (a.kind === "sale" && !m.has(a.tokenId)) m.set(a.tokenId, a.price); // list is newest to oldest
    return m;
  }, [acts]);

  const counts = useMemo(() => {
    const c = schema.map((cat) => cat.traits.map(() => 0));
    for (const t of traits.values()) t.forEach((v, ci) => c[ci] && c[ci]![v] !== undefined && c[ci]![v]!++);
    return c;
  }, [schema, traits]);

  // Rarity: sum of -log(chance) over the creator's trait weights; rank 1 = rarest.
  // Sorting uses the tokens read so far (unread ones go last); shown ranks wait for all of them.
  const rank = useMemo(() => {
    if (!schema.length || !traits.size) return null;
    const score = (t: number[]) => t.reduce((s, v, ci) => (schema[ci] ? s - Math.log(Math.max(1e-9, chance(schema[ci]!, v) / 100)) : s), 0);
    const sorted = [...traits.entries()].map(([id, t]) => [id, score(t)] as const).sort((a, b) => b[1] - a[1] || Number(a[0] - b[0]));
    return new Map(sorted.map(([id], i) => [id, i + 1]));
  }, [traits, schema]);
  // ranks stay hidden until every token is read and enough of the supply exists (sorting by rarity still works)
  const rankShown = traitsDone && rarityReady(data.col.totalMinted, data.col.maxSupply) ? rank : null;

  const active = Object.entries(filter).filter(([, s]) => s.size) as [string, Set<number>][];
  const priceOn = range.min !== null || range.max !== null;
  const q = search.replace(/[^\d]/g, "");

  const shown = useMemo(() => {
    const out = ids.filter((id) => {
      const l = listingOf.get(id);
      if ((buyNow || priceOn) && !l) return false;
      if (l && range.min !== null && l.price < range.min) return false;
      if (l && range.max !== null && l.price > range.max) return false;
      if (q && id.toString() !== q) return false;
      if (active.length) {
        const t = traits.get(id);
        if (!t || !active.every(([ci, s]) => s.has(t[Number(ci)]!))) return false;
      }
      return true;
    });
    const price = (id: bigint) => listingOf.get(id)?.price;
    return out.sort((a, b) => {
      if (sort === "rarity" && rank) return (rank.get(a) ?? 1e9) - (rank.get(b) ?? 1e9);
      if (sort === "recent") return Number((listingOf.get(b)?.id ?? -1n) - (listingOf.get(a)?.id ?? -1n)) || Number(a - b);
      if (sort === "price-asc" || sort === "price-desc") {
        const pa = price(a);
        const pb = price(b);
        if (pa === undefined && pb === undefined) return Number(a - b);
        if (pa === undefined) return 1;
        if (pb === undefined) return -1;
        return sort === "price-asc" ? (pa < pb ? -1 : pa > pb ? 1 : 0) : pa > pb ? -1 : pa < pb ? 1 : 0;
      }
      return Number(a - b);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, listingOf, buyNow, priceOn, range, q, filter, traits, sort, rank]);

  const toggle = (ci: number, ti: number) => {
    const s = new Set(filter[ci] ?? []);
    if (s.has(ti)) s.delete(ti);
    else s.add(ti);
    setFilter({ ...filter, [ci]: s });
    setLimit(PAGE);
  };
  const clearAll = () => {
    setFilter({});
    setBuyNow(false);
    setRange({ min: null, max: null });
    setMinIn("");
    setMaxIn("");
    setSearch("");
    setLimit(PAGE);
  };
  const applyPrice = () => {
    setRange({ min: parseEth(minIn), max: parseEth(maxIn) });
    setLimit(PAGE);
  };
  const priceCheck = priceRangeCheck(minIn, maxIn);
  const priceErr = priceCheck.error;
  const nFilters = active.reduce((n, [, s]) => n + s.size, 0) + (buyNow ? 1 : 0) + (priceOn ? 1 : 0);

  // Infinite scroll: grow the page when the sentinel nears the viewport.
  const sentinel = useRef<HTMLDivElement>(null);
  const more = shown.length > limit;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !more || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && setLimit((l) => l + PAGE), { rootMargin: "600px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [more, limit]);

  const sortOptions: { value: Sort; label: string }[] = [
    { value: "id", label: "Token ID" },
    { value: "price-asc", label: "Price: low to high" },
    { value: "price-desc", label: "Price: high to low" },
    { value: "recent", label: "Recently listed" },
    ...(schema.length ? [{ value: "rarity" as Sort, label: traitsDone ? "Rarity: rarest to common" : `Rarity (${fmtInt(traits.size)} of ${fmtInt(ids.length)} read)` }] : []),
  ];

  const filters = (
    <FilterPanel
      schema={schema}
      counts={counts}
      traitsRead={traits.size}
      traitsTotal={col.onchainTraits ? ids.length : 0}
      reading={reads.reading}
      failed={reads.failed}
      unrevealed={reads.unrevealed}
      filter={filter}
      toggle={toggle}
      buyNow={buyNow}
      setBuyNow={(v) => {
        setBuyNow(v);
        setLimit(PAGE);
      }}
      minIn={minIn}
      maxIn={maxIn}
      setMinIn={setMinIn}
      setMaxIn={setMaxIn}
      applyPrice={applyPrice}
      priceErr={priceErr}
      minBad={priceCheck.minBad}
      maxBad={priceCheck.maxBad}
    />
  );

  const myAccount = session?.accountId;
  const mine = (id: bigint) => myAccount !== undefined && owners?.get(id) === `a:${myAccount}`;
  /** Badge for items held in a wallet outside the vault (not buyable here). */
  const outsideBadge = (id: bigint) => {
    const o = owners?.get(id);
    if (!o?.startsWith("w:")) return undefined;
    const yours = !!chain && o === `w:${lc(chain.account)}`;
    return (
      <Badge tone="ice" icon="wallet" title={yours ? "In your wallet, outside the vault" : "Held in a wallet, outside the vault"}>
        {yours ? "In your wallet" : "In wallet"}
      </Badge>
    );
  };

  return (
    <>
      <StickyBar col={col} tab="items">
        <div className="cp-toolbar">
          <IconButton
            icon="sliders"
            label={side ? "Hide filters" : "Show filters"}
            active={side}
            className="hide-t"
            onClick={() => setSide(!side)}
          />
          <Button className="show-t cp-filters-btn" icon="filter" onClick={() => setSheet(true)}>
            Filters{nFilters ? <span className="cp-count">{nFilters}</span> : null}
          </Button>
          <span className="cp-results hide-m" aria-live="polite">
            <span className="pq-dot" aria-hidden />
            {fmtInt(shown.length)} {shown.length === 1 ? "result" : "results"}
          </span>
          <Input
            icon="search"
            className="cp-search"
            placeholder="Search by token ID"
            aria-label="Search by token ID"
            inputMode="numeric"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value.replace(/[^\d#]/g, ""));
              setLimit(PAGE);
            }}
          />
          <span className="grow hide-m" />
          <Select<Sort> value={sort} onChange={setSort} options={sortOptions} aria-label="Sort items" className="cp-sort" />
          <span className="hide-m">
            <Seg<Density>
              label="Layout"
              value={density}
              onChange={setDensity}
              options={[
                { value: "grid", icon: "grid", title: "Large grid" },
                { value: "dense", icon: "dense", title: "Dense grid" },
                { value: "list", icon: "list", title: "List" },
              ]}
            />
          </span>
        </div>
      </StickyBar>

      <div className="page">
        <div className={`cp-body ${side ? "" : "no-side"}`}>
          {side && (
            <aside className="cp-side hide-t" aria-label="Filters">
              {filters}
            </aside>
          )}
          <section className="cp-main" aria-label="Items">
            {(nFilters > 0 || q) && (
              <div className="cp-chips">
                {buyNow && <Chip value="Buy now" onRemove={() => setBuyNow(false)} />}
                {priceOn && (
                  <Chip
                    label="Price"
                    value={
                      range.min !== null && range.max !== null
                        ? `${ethExact(range.min)}–${ethExact(range.max)} ETH`
                        : range.min !== null
                          ? `≥ ${ethExact(range.min)} ETH`
                          : `≤ ${ethExact(range.max)} ETH`
                    }
                    onRemove={() => {
                      setRange({ min: null, max: null });
                      setMinIn("");
                      setMaxIn("");
                    }}
                  />
                )}
                {q && <Chip label="Token" value={`#${q}`} onRemove={() => setSearch("")} />}
                {active.flatMap(([ci, s]) =>
                  [...s].map((ti) => (
                    <Chip key={`${ci}-${ti}`} label={schema[Number(ci)]!.name} value={schema[Number(ci)]!.traits[ti]!.name} onRemove={() => toggle(Number(ci), ti)} />
                  )),
                )}
                <Button variant="ghost" size="sm" onClick={clearAll}>
                  Clear all
                </Button>
              </div>
            )}

            {ids.length === 0 ? (
              <EmptyState title="Nothing minted yet" pose="wave">
                Minted items show up here straight away.
              </EmptyState>
            ) : shown.length === 0 ? (
              <EmptyState
                title="No items match these filters"
                action={
                  <Button variant="primary" onClick={clearAll}>
                    Clear filters
                  </Button>
                }
              >
                Try fewer traits or a wider price range.
              </EmptyState>
            ) : density === "list" ? (
              <ItemList col={col} ids={shown.slice(0, limit)} listingOf={listingOf} lastSale={lastSale} rank={rankShown} owners={owners} onBuy={setBuying} mine={mine} />
            ) : (
              <div className={`grid-cards ${density === "dense" ? "dense" : side ? "" : "cols-6"}`}>
                {shown.slice(0, limit).map((id, i) => {
                  const l = listingOf.get(id);
                  const own = mine(id);
                  return (
                    <NftCard
                      key={id.toString()}
                      col={col}
                      tokenId={id}
                      price={l ? l.price : null}
                      lastSale={lastSale.get(id)}
                      rank={rankShown?.get(id)}
                      index={i < PAGE ? i : undefined}
                      action={
                        own ? (
                          <a href={`#${itemLink(col.address, id)}`} className="secondary">
                            {l ? "Manage listing" : "List"}
                          </a>
                        ) : undefined
                      }
                      onBuy={l && !own ? () => setBuying(l) : undefined}
                      corner={own ? <Badge tone="pq">Yours</Badge> : outsideBadge(id)}
                    />
                  );
                })}
                {more && Array.from({ length: density === "dense" ? 7 : 5 }, (_, i) => <NftCardSkeleton key={`sk${i}`} />)}
              </div>
            )}
            {more && (
              <div className="center cp-more-row" ref={sentinel}>
                <Button variant="secondary" onClick={() => setLimit(limit + PAGE)}>
                  Show more
                </Button>
              </div>
            )}
          </section>
        </div>
      </div>

      <Sheet
        open={sheet}
        onClose={() => setSheet(false)}
        title="Filters"
        footer={
          <>
            <Button onClick={clearAll}>Clear all</Button>
            <Button variant="primary" onClick={() => setSheet(false)}>
              Show {fmtInt(shown.length)} results
            </Button>
          </>
        }
      >
        {filters}
      </Sheet>

      {buying && (
        <BuyModal
          address={col.address}
          tokenId={buying.tokenId}
          listing={buying}
          onDone={() => setBuying(null)}
        />
      )}
    </>
  );
}

// ------------------------------------------------------------------ list layout

function ItemList({
  col,
  ids,
  listingOf,
  lastSale,
  rank,
  owners,
  onBuy,
  mine,
}: {
  col: Collection;
  ids: bigint[];
  listingOf: Map<bigint, Listing>;
  lastSale: Map<bigint, bigint>;
  rank: Map<bigint, number> | null;
  owners: Map<bigint, string> | null;
  onBuy: (l: Listing) => void;
  mine: (id: bigint) => boolean;
}) {
  return (
    <Table caption={`${col.name} items`}>
      <thead>
        <tr>
          <Th>Item</Th>
          {rank && <Th hideM>Rarity</Th>}
          <Th num>Price</Th>
          <Th num hideM>Last sale</Th>
          <Th hideM>Owner</Th>
          <Th num>
            <span className="sr-only">Action</span>
          </Th>
        </tr>
      </thead>
      <tbody>
        {ids.map((id) => {
          const l = listingOf.get(id);
          const o = owners?.get(id);
          return (
            <tr key={id.toString()}>
              <Td>
                <a className="ev-item" href={`#${itemLink(col.address, id)}`}>
                  <span className="thumb">
                    <TokenImg col={col} id={id} />
                  </span>
                  <span>
                    {col.name} #{id.toString()}
                  </span>
                </a>
              </Td>
              {rank && <Td hideM>{rank.get(id) ? <RankChip rank={rank.get(id)!} /> : "—"}</Td>}
              <Td num>{l ? `${ethExact(l.price)} ETH` : <span className="faint">Not listed</span>}</Td>
              <Td num hideM className="muted">
                {lastSale.has(id) ? `${eth(lastSale.get(id))} ETH` : "—"}
              </Td>
              <Td hideM>
                {o ? o.startsWith("a:") ? <AccountRef account={BigInt(o.slice(2))} /> : <AccountRef address={o.slice(2) as Address} /> : <span className="faint">—</span>}
              </Td>
              <Td num>
                {mine(id) ? (
                  <ButtonLink to={itemLink(col.address, id)} size="sm">
                    {l ? "Manage" : "List"}
                  </ButtonLink>
                ) : l ? (
                  <Button size="sm" variant="primary" onClick={() => onBuy(l)} aria-label={`Buy ${col.name} #${id} for ${ethExact(l.price)} ETH`}>
                    Buy now
                  </Button>
                ) : null}
              </Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}

// ------------------------------------------------------------------ filters

function FilterPanel(p: {
  schema: CategoryDef[];
  counts: number[][];
  traitsRead: number;
  traitsTotal: number;
  /** A read pass is running. */
  reading: boolean;
  /** Tokens whose read failed and will be retried. */
  failed: number;
  /** Every failed token is still revealing. */
  unrevealed: boolean;
  filter: Record<number, Set<number>>;
  toggle: (ci: number, ti: number) => void;
  buyNow: boolean;
  setBuyNow: (v: boolean) => void;
  minIn: string;
  maxIn: string;
  setMinIn: (v: string) => void;
  setMaxIn: (v: string) => void;
  applyPrice: () => void;
  priceErr: string | null;
  minBad: boolean;
  maxBad: boolean;
}) {
  return (
    <div className="cp-filters">
      <details className="fsec" open>
        <summary>
          Status <Icon name="down" size="sm" />
        </summary>
        <div className="cp-opts" role="radiogroup" aria-label="Status">
          <button type="button" role="radio" className="px-frame" aria-checked={!p.buyNow} onClick={() => p.setBuyNow(false)}>
            All items
          </button>
          <button type="button" role="radio" className="px-frame" aria-checked={p.buyNow} onClick={() => p.setBuyNow(true)}>
            Buy now
          </button>
        </div>
      </details>

      <details className="fsec" open>
        <summary>
          Price <Icon name="down" size="sm" />
        </summary>
        <form
          className="cp-price"
          onSubmit={(e) => {
            e.preventDefault();
            p.applyPrice();
          }}
        >
          <div className="row tight">
            <Input size="sm" placeholder="Min" aria-label="Minimum price in ETH" inputMode="decimal" value={p.minIn} onChange={(e) => p.setMinIn(e.target.value)} invalid={p.minBad} />
            <span className="faint">to</span>
            <Input size="sm" placeholder="Max" aria-label="Maximum price in ETH" inputMode="decimal" value={p.maxIn} onChange={(e) => p.setMaxIn(e.target.value)} invalid={p.maxBad} />
          </div>
          <div className="row between">
            <span className={`hint ${p.priceErr ? "err" : ""}`} role={p.priceErr ? "alert" : undefined}>
              {p.priceErr ?? "In ETH, listed items only"}
            </span>
            <Button size="sm" type="submit" disabled={!!p.priceErr}>
              Apply
            </Button>
          </div>
        </form>
      </details>

      {p.schema.length > 0 && (
        <div className="fsec traits">
          <div className="fsec-h">
            Traits
            {p.traitsRead < p.traitsTotal && p.reading && (
              <span className="hint cp-reading">
                <Qelvin pose="walk" size={40} />
                Reading {fmtInt(p.traitsRead)} / {fmtInt(p.traitsTotal)}
              </span>
            )}
          </div>
          {p.traitsRead < p.traitsTotal && p.reading && <Progress value={p.traitsRead} max={p.traitsTotal} variant="ice" label="Reading traits" />}
          {p.traitsRead < p.traitsTotal && !p.reading && p.failed > 0 && (
            <p className="hint" role="status">
              {p.unrevealed
                ? `${fmtInt(p.failed)} ${p.failed === 1 ? "token is" : "tokens are"} not revealed yet. Counts leave ${p.failed === 1 ? "it" : "them"} out for now; retrying.`
                : `Could not read ${fmtInt(p.failed)} ${p.failed === 1 ? "token" : "tokens"}. Counts leave ${p.failed === 1 ? "it" : "them"} out for now; retrying.`}
            </p>
          )}
          {p.schema.map((cat, ci) => (
            <TraitCategory key={cat.name + ci} cat={cat} ci={ci} counts={p.counts[ci] ?? []} sample={p.traitsRead} selected={p.filter[ci]} toggle={p.toggle} />
          ))}
        </div>
      )}
    </div>
  );
}

function TraitCategory({
  cat,
  ci,
  counts,
  sample,
  selected,
  toggle,
}: {
  cat: CategoryDef;
  ci: number;
  counts: number[];
  /** Tokens whose traits were read: the denominator of each share. */
  sample: number;
  selected?: Set<number>;
  toggle: (ci: number, ti: number) => void;
}) {
  const [q, setQ] = useState("");
  const rows = cat.traits
    .map((t, ti) => ({ t, ti, n: counts[ti] ?? 0 }))
    .filter((r) => !q || r.t.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => b.n - a.n || a.ti - b.ti);
  return (
    <details className="tcat" open={!!selected?.size || undefined}>
      <summary>
        <span>{cat.name}</span>
        <span className="tcat-c">
          {selected?.size ? <span className="cp-count">{selected.size}</span> : null}
          {cat.traits.length}
          <Icon name="down" size="sm" />
        </span>
      </summary>
      {cat.traits.length > 8 && (
        <Input size="sm" icon="search" className="tsearch" placeholder={`Search ${cat.name.toLowerCase()}`} aria-label={`Search ${cat.name}`} value={q} onChange={(e) => setQ(e.target.value)} />
      )}
      <div className="tlist">
        {rows.map(({ t, ti, n }) => (
          <label key={ti} className="trow check">
            <input type="checkbox" checked={!!selected?.has(ti)} onChange={() => toggle(ci, ti)} />
            <span className="n">{t.name}</span>
            <span className="c">{fmtInt(n)}</span>
            <span className="p">{sample ? fmtPct((n / sample) * 100) : "—"}</span>
          </label>
        ))}
        {!rows.length && <div className="hint">No match.</div>}
      </div>
    </details>
  );
}

// ------------------------------------------------------------------ skeleton

function CollectionSkeleton({ slow }: { slow?: boolean }) {
  return (
    <div className="cp" aria-busy="true" aria-label="Loading collection">
      <div className="cp-banner">
        <Skeleton h="100%" radius={0} />
        <div className="cp-banner-shade" />
        <div className="cp-banner-load">
          <Loading label={slow ? "The network is slow, still loading…" : "Loading collection"} />
        </div>
      </div>
      <div className="page">
        <section className="cp-head">
          <div className="cp-left">
            <div className="cp-ident">
              <div className="cp-avatar px-frame">
                <Skeleton h="100%" radius={0} />
              </div>
              <Skeleton w={320} h={36} />
              <Skeleton w={420} h={14} />
              <SkeletonText lines={2} widths={["90%", "60%"]} />
            </div>
            <div className="cp-stats">
              {Array.from({ length: 6 }, (_, i) => (
                <div className="stat" key={i}>
                  <Skeleton w={72} h={22} />
                  <Skeleton w={56} h={10} style={{ marginTop: 8 }} />
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
      <BodySkeleton />
    </div>
  );
}

/** Tabs, toolbar and item grid placeholders (also under a collection whose header is in). */
function BodySkeleton({ slow }: { slow?: boolean }) {
  return (
    <>
      {slow && (
        <div className="page">
          <p className="hint">The network is slow, still loading items…</p>
        </div>
      )}
      <div className="cp-bar">
        <div className="page">
          <div className="tabs">
            <span className="tab">Items</span>
            <span className="tab">Activity</span>
          </div>
          <div className="cp-toolbar">
            <Skeleton w={40} h={40} radius={0} />
            <Skeleton w={360} h={40} radius={0} />
          </div>
        </div>
      </div>
      <div className="page">
        <div className="cp-body">
          <aside className="cp-side hide-t">
            <SkeletonText lines={6} widths={["50%", "90%", "40%", "80%", "60%", "70%"]} />
          </aside>
          <div className="grid-cards">
            {Array.from({ length: 10 }, (_, i) => (
              <NftCardSkeleton key={i} index={i} />
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
