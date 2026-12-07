/**
 * Vault (#/me, alias #/vault): the connected wallet's PQ account.
 *
 * Every figure is a chain read or derived from vault events: holdings (holdingsOf),
 * listings (Listed events checked with isListingValid), activity (vault logs),
 * balance (getAccount) and its history (Deposited / Credited / Withdrawn events).
 */
import { useMemo, useState, type ReactNode } from "react";
import { encodeAbiParameters, formatEther, getAddress, isAddress, parseEventLogs, type Address } from "viem";
import { vaultAbi } from "../abi.generated";
import { useApp, useGate } from "../state";
import { OpType } from "../lib/digest";
import { blockTime } from "../lib/home";
import {
  activeListings,
  activity,
  listCollections,
  mintState,
  pool,
  vaultLogs,
  walletItems,
  type Activity,
  type Collection,
  type Listing,
  type WalletItem,
} from "../lib/market";
import { depositETH, depositRoom, execute, holdings } from "../lib/session";
import { DEPOSIT_LIMIT_UNCHECKED, depositError, ethInputError } from "../lib/ethText";
import { AccountCard, VaultOnboarding, keyUsage, useOnchainAccount, useOnchainAccountState } from "../components/KeyPanel";
import { PendingCosignerNote, PendingRecoveryAlert, RecoverAccount, Security, usePendingCosigner, usePendingRecovery } from "../components/Security";
import { ActivityTable } from "../components/ActivityTable";
import { CancelListingModal, DepositNftModal, ListModal, parseEthInput, type MarketContext } from "../components/TradeModals";
import {
  Badge,
  Button,
  ButtonLink,
  Callout,
  Change,
  Chip,
  CollectionAvatar,
  CollectionName,
  CopyAddress,
  EmptyState,
  Field,
  Icon,
  Input,
  KeyValues,
  Kicker,
  NftCard,
  NftCardSkeleton,
  PriceInput,
  Progress,
  Qelvin,
  Seg,
  Select,
  Skeleton,
  SkeletonRows,
  Stat,
  StatusPill,
  Table,
  Tabs,
  Td,
  Th,
  Ticker,
  TokenImg,
  colLink,
  Link,
  eth,
  ethExact,
  ethN,
  fmtInt,
  itemLink,
  short,
  riseStyle,
  useLoad,
  useRefreshOnVisible,
} from "../components/ui";
import { loadDraft } from "../lib/studio";
import { readLaunchInfo } from "../lib/gate";

const TABS = ["collected", "in-wallet", "created", "listings", "activity", "wallet", "security"] as const;
type Tab = (typeof TABS)[number];
const lc = (a: string) => a.toLowerCase();
const ethNum = (wei: bigint) => Number(formatEther(wei));

// --------------------------------------------------------------- data

interface Market {
  acts: Activity[];
  listings: Listing[];
}

/** Collections, vault events, active listings and this account's holdings; reload after every tx. */
function useVaultData() {
  const { reader, chain, session, version } = useApp();
  // Sales, offers taken and transfers by others change this page too: re-read when the
  // tab comes back or every minute. Collections change rarely, so they follow `version` only.
  const fresh = useRefreshOnVisible();
  const colsLoad = useLoad(() => (reader ? listCollections(reader) : null), [reader, version]);
  const cols = colsLoad.data;
  const marketLoad = useLoad(
    () => (reader ? activity(reader).then(async (acts): Promise<Market> => ({ acts, listings: await activeListings(reader, acts) })) : null),
    [reader, version, fresh],
    // A full log scan: only a couple of quick retries (the minute refresh keeps trying).
    { maxRetries: 2 },
  );
  const market = marketLoad.data;
  const heldLoad = useLoad(() => (chain && session ? holdings(chain, session.accountId) : null), [chain, session?.accountId, version, fresh]);
  const held = heldLoad.data;
  // Failed loads retry by themselves (useLoad).
  const byAddr = useMemo(() => new Map((cols ?? []).map((c) => [lc(c.address), c])), [cols]);
  const inWallet = useWalletItems(cols, fresh);
  return { cols, byAddr, market, held, inWallet };
}

/** Qwaddle items the connected wallet itself holds, outside the vault (needs no PQ key). */
function useWalletItems(cols: Collection[] | undefined, fresh = 0) {
  const { chain, version } = useApp();
  const load = useLoad(() => (chain && cols ? walletItems(chain, chain.account, cols) : null), [chain, cols, version, fresh], { maxRetries: 2 });
  return load.data;
}
type VaultData = ReturnType<typeof useVaultData>;

/** Lowest active listing in a collection, optionally excluding one token. */
function floorOf(listings: Listing[], collection: Address, exclude?: bigint): bigint | null {
  let f: bigint | null = null;
  for (const l of listings) {
    if (lc(l.collection) !== lc(collection) || l.tokenId === exclude) continue;
    if (f === null || l.price < f) f = l.price;
  }
  return f;
}

function lastSaleOf(acts: Activity[], collection: Address, tokenId: bigint): bigint | null {
  const a = acts.find((x) => x.kind === "sale" && lc(x.collection) === lc(collection) && x.tokenId === tokenId);
  return a && a.kind === "sale" ? a.price : null;
}

function marketFor(m: Market, col: Collection, tokenId: bigint): MarketContext {
  return { floor: floorOf(m.listings, col.address, tokenId), lastSale: lastSaleOf(m.acts, col.address, tokenId), topTrait: null };
}

// --------------------------------------------------------------- page

export function Profile({ tab }: { tab: string }) {
  const { chain, session } = useApp();
  if (!chain) return <ConnectIntro />;
  if (!session) {
    return (
      <div className="page vault-page">
        <VaultOnboarding recover={<RecoverAccount />} />
        <WalletShelf />
      </div>
    );
  }
  const t: Tab = (TABS as readonly string[]).includes(tab) ? (tab as Tab) : "collected";
  return <Vault tab={t} />;
}

function ConnectIntro() {
  const { connectWallet, busy } = useApp();
  const steps: { icon: "wallet" | "key" | "vault"; t: string; d: string }[] = [
    { icon: "wallet", t: "Connect your wallet", d: "It becomes the cosigner of your vault account." },
    { icon: "key", t: "Create your PQ key", d: "An LMS key built and encrypted in this browser." },
    { icon: "vault", t: "Mint or buy into the vault", d: "Items land in your account. Moving them needs both signatures." },
  ];
  return (
    <div className="page vault-page">
      <section className="vi rise">
        <div className="vi-art" aria-hidden>
          <Qelvin pose="shield" size={120} bob />
          <span className="vo-floe" />
        </div>
        <Kicker tone="aurora">Vault</Kicker>
        <h1 className="t-brand-lg">Your vault</h1>
        <p className="body-lg muted">Connect a wallet to open or unlock your PQ vault.</p>
        <Button variant="primary" size="lg" icon="wallet" loading={busy === "Connect wallet"} onClick={() => void connectWallet()}>
          Connect wallet
        </Button>
        <ol className="vi-steps">
          {steps.map((s, i) => (
            <li key={s.t} className="panel lift rise" style={riseStyle(i + 1)}>
              <span className="vi-n" aria-hidden>
                {i + 1}
              </span>
              <Icon name={s.icon} />
              <b>{s.t}</b>
              <span className="small muted">{s.d}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function Vault({ tab }: { tab: Tab }) {
  const { session } = useApp();
  const s = session!;
  const data = useVaultData();
  const { held, market, cols, inWallet } = data;
  const mineListed = market?.listings.filter((l) => l.seller === s.accountId);
  const created = cols?.filter((c) => c.creatorAccountId === s.accountId);
  const count = (n: number | undefined) => (n === undefined ? undefined : fmtInt(n));
  const items = [
    { id: "collected" as const, label: "Collected", count: count(held?.length) },
    { id: "in-wallet" as const, label: "In your wallet", count: count(inWallet?.length) },
    { id: "created" as const, label: "Created", count: count(created?.length) },
    { id: "listings" as const, label: "Listings", count: count(mineListed?.length) },
    { id: "activity" as const, label: "Activity" },
    { id: "wallet" as const, label: "Wallet" },
    { id: "security" as const, label: "Security" },
  ].map((i) => ({ ...i, href: `/me/${i.id}` }));

  return (
    <div className="page vault-page">
      <VaultHeader data={data} listed={mineListed?.length} created={created?.length} />
      <PendingRecoveryAlert />
      <div className="vt-tabs">
        <Tabs items={items} value={tab} label="Vault sections" />
      </div>
      <div className="vt-panel" key={tab}>
        {tab === "collected" && <Collected data={data} />}
        {tab === "in-wallet" && <InWallet items={inWallet} byAddr={data.byAddr} />}
        {tab === "created" && <Created cols={created} />}
        {tab === "listings" && <Listings data={data} />}
        {tab === "activity" && <MyActivity data={data} />}
        {tab === "wallet" && <Wallet />}
        {tab === "security" && <Security listed={mineListed?.length} />}
      </div>
    </div>
  );
}

function VaultHeader({ data, listed, created }: { data: VaultData; listed?: number; created?: number }) {
  const { chain, session, reader, version } = useApp();
  const s = session!;
  const [retry, setRetry] = useState(0);
  const { data: launch, error: launchError } = useLoad(
    () => (reader ? readLaunchInfo(reader, s.accountId) : null),
    [reader, s.accountId, version, retry],
  );
  const acct = useOnchainAccount();
  const usage = acct ? keyUsage(s, acct) : null;
  const recovering = (usePendingRecovery()?.readyAt ?? 0n) > 0n;
  const cosignerPending = !!usePendingCosigner();
  const { held, byAddr } = data;
  // Avatar: an official (Genesis) item this account holds, else Qelvin.
  const avatar = held?.map((h) => ({ col: byAddr.get(lc(h.collection)), id: h.tokenId })).find((h) => h.col?.official);
  const num = (n: number | undefined) => (n === undefined ? <Skeleton w={36} h={22} /> : <Ticker value={n} />);
  return (
    <header className="vh">
      <div className="panel vh-main rise">
        <div className="vh-id">
          <span className={`vh-avatar px-frame ${avatar?.col ? "official" : ""}`}>
            {avatar?.col ? <TokenImg col={avatar.col} id={avatar.id} /> : <Qelvin pose="idle" size={80} />}
          </span>
          <div className="vh-ttl">
            <Kicker tone="aurora">Vault</Kicker>
            <h1 className="h-lg" aria-label={`PQ account ${s.accountId}`}>
              PQ <span className="vh-no">#{s.accountId.toString()}</span>
            </h1>
            <div className="vh-meta">
              <span className="vh-meta-k">
                <Icon name="wallet" size="sm" /> Cosigner
              </span>
              <CopyAddress address={acct?.cosigner ?? chain!.account} label="Copy cosigner address" />
              {recovering ? (
                <Badge tone="danger" icon="alert">Recovery pending</Badge>
              ) : (
                <>
                  {usage && !usage.low && <Badge tone="pq" icon="shield">PQ vault active</Badge>}
                  {usage?.low && <Badge tone="soon" icon="alert">Key running low</Badge>}
                </>
              )}
              {cosignerPending && <Badge tone="soon" icon="swap">Cosigner change pending</Badge>}
            </div>
            <PendingCosignerNote />
          </div>
        </div>
        <div className="vh-stats">
          <Stat
            label="Vault balance"
            value={acct ? <Ticker value={ethNum(acct.balance)} format={(n) => ethN(n)} /> : <Skeleton w={64} h={22} />}
            unit={acct ? "ETH" : undefined}
          />
          <Stat label="Items" value={num(held?.length)} />
          <Stat label="Listed" value={num(listed)} />
          <Stat label="Collections created" value={num(created)} />
          {launch?.pass && (
            <Stat
              label="Launch credits"
              value={launch.pass.cost > 0 ? `${launch.credits.total} / ${launch.pass.cost}` : String(launch.credits.total)}
              sub={launch.pass.collection ? <Link to={colLink(launch.pass.collection)}>Burn Genesis to earn</Link> : undefined}
            />
          )}
          {launchError && !launch && (
            <Stat
              label="Launch credits"
              value="—"
              sub={
                <button type="button" className="link" onClick={() => setRetry(retry + 1)} title={launchError}>
                  Could not load · Retry
                </button>
              }
            />
          )}
        </div>
      </div>
      <AccountCard />
    </header>
  );
}

// --------------------------------------------------------------- collected

function Collected({ data }: { data: VaultData }) {
  const { held, byAddr, market, inWallet } = data;
  const [filter, setFilter] = useState("all");
  const [listing, setListing] = useState<{ col: Collection; tokenId: bigint; listing: Listing | null } | null>(null);
  const listingOf = useMemo(() => {
    const m = new Map<string, Listing>();
    for (const l of market?.listings ?? []) m.set(`${lc(l.collection)}:${l.tokenId}`, l);
    return m;
  }, [market]);

  if (!held || !market) {
    return (
      <div className="grid-cards" aria-busy="true" aria-label="Loading items">
        {Array.from({ length: 10 }, (_, i) => (
          <NftCardSkeleton key={i} index={i} />
        ))}
      </div>
    );
  }
  if (!held.length) {
    const genesis = [...byAddr.values()].find((c) => c.official);
    return (
      <EmptyState
        title="Your vault is empty"
        pose="wave"
        action={
          genesis ? (
            <ButtonLink to={colLink(genesis.address)} variant="primary" icon="sparkle">
              Mint Genesis
            </ButtonLink>
          ) : (
            <ButtonLink to="/" variant="primary" icon="compass">
              Explore collections
            </ButtonLink>
          )
        }
      >
        Mint or buy an item and it lands here, guarded by your PQ key and your wallet.
        {!!inWallet?.length && (
          <>
            {" "}
            <a className="link" href="#/me/in-wallet">
              {fmtInt(inWallet.length)} item{inWallet.length === 1 ? " is" : "s are"} in your wallet
            </a>
            .
          </>
        )}
      </EmptyState>
    );
  }

  const groups = new Map<string, number>();
  for (const h of held) groups.set(lc(h.collection), (groups.get(lc(h.collection)) ?? 0) + 1);
  const options = [
    { value: "all", label: `All collections (${fmtInt(held.length)})` },
    ...[...groups].map(([a, n]) => ({ value: a, label: `${byAddr.get(a)?.name ?? `${a.slice(0, 8)}…`} (${fmtInt(n)})` })),
  ];
  const shown = filter === "all" ? held : held.filter((h) => lc(h.collection) === filter);
  const listedCount = shown.filter((h) => listingOf.has(`${lc(h.collection)}:${h.tokenId}`)).length;

  return (
    <>
      <div className="vt-toolbar">
        {groups.size > 1 && <Select size="sm" value={filter} onChange={setFilter} options={options} aria-label="Filter by collection" />}
        <span className="small muted" aria-live="polite">
          {fmtInt(shown.length)} item{shown.length === 1 ? "" : "s"} · {fmtInt(listedCount)} listed
        </span>
        {!!inWallet?.length && (
          <a className="link small" href="#/me/in-wallet">
            {fmtInt(inWallet.length)} more in your wallet
          </a>
        )}
      </div>
      <div className="grid-cards">
        {shown.map((h, i) => {
          const col = byAddr.get(lc(h.collection));
          if (!col) return <NftCardSkeleton key={`${h.collection}-${h.tokenId}`} />;
          const l = listingOf.get(`${lc(h.collection)}:${h.tokenId}`) ?? null;
          const name = `${col.name} #${h.tokenId}`;
          return (
            <NftCard
              key={`${h.collection}-${h.tokenId}`}
              col={col}
              tokenId={h.tokenId}
              price={l ? l.price : null}
              lastSale={lastSaleOf(market.acts, col.address, h.tokenId)}
              index={i}
              corner={l ? <Badge tone="ice" icon="tag">Listed</Badge> : undefined}
              action={
                <button type="button" className={l ? "secondary" : undefined} onClick={() => setListing({ col, tokenId: h.tokenId, listing: l })} aria-label={`${l ? "Edit price of" : "List"} ${name}`}>
                  {l ? "Edit price" : "List for sale"}
                </button>
              }
            />
          );
        })}
      </div>
      {listing && (
        <ListModal
          col={listing.col}
          tokenId={listing.tokenId}
          listing={listing.listing}
          market={marketFor(market, listing.col, listing.tokenId)}
          onDone={() => setListing(null)}
        />
      )}
    </>
  );
}

// --------------------------------------------------------------- in your wallet

/**
 * Items the connected wallet holds outside the vault (withdrawn earlier, or received
 * wallet to wallet). Never part of the vault list; each can be deposited back.
 */
function InWallet({ items, byAddr, heading }: { items: WalletItem[] | undefined; byAddr: Map<string, Collection>; heading?: boolean }) {
  const [deposit, setDeposit] = useState<{ col: Collection; tokenId: bigint } | null>(null);
  if (!items) {
    return (
      <div className="grid-cards" aria-busy="true" aria-label="Loading wallet items">
        {Array.from({ length: 5 }, (_, i) => (
          <NftCardSkeleton key={i} index={i} />
        ))}
      </div>
    );
  }
  if (!items.length) {
    return (
      <EmptyState
        title="Nothing in your wallet"
        pose="happy"
        action={
          <ButtonLink to="/me/collected" variant="secondary" icon="vault">
            Vault items
          </ButtonLink>
        }
      >
        Items you withdraw from the vault show up here. You can deposit them back any time.
      </EmptyState>
    );
  }
  return (
    <>
      <div className="vt-toolbar">
        {heading && <h2 className="h-sm">In your wallet</h2>}
        <span className="small muted" aria-live="polite">
          {fmtInt(items.length)} item{items.length === 1 ? "" : "s"} in this wallet, outside the vault. Deposit one to list or sell it here.
        </span>
      </div>
      <div className="grid-cards">
        {items.map((h, i) => {
          const col = byAddr.get(lc(h.collection));
          if (!col) return <NftCardSkeleton key={`${h.collection}-${h.tokenId}`} />;
          return (
            <NftCard
              key={`${h.collection}-${h.tokenId}`}
              col={col}
              tokenId={h.tokenId}
              index={i}
              corner={<Badge tone="ice" icon="wallet">In wallet</Badge>}
              action={
                <button type="button" onClick={() => setDeposit({ col, tokenId: h.tokenId })} aria-label={`Deposit ${col.name} #${h.tokenId} to vault`}>
                  Deposit to vault
                </button>
              }
            />
          );
        })}
      </div>
      {deposit && <DepositNftModal col={deposit.col} tokenId={deposit.tokenId} onDone={() => setDeposit(null)} />}
    </>
  );
}

/** Wallet-held items under the onboarding, when no vault key is unlocked; hidden when there are none. */
function WalletShelf() {
  const { reader, version } = useApp();
  const cols = useLoad(() => (reader ? listCollections(reader) : null), [reader, version]).data;
  const items = useWalletItems(cols);
  const byAddr = useMemo(() => new Map((cols ?? []).map((c) => [lc(c.address), c])), [cols]);
  if (!items?.length) return null;
  return (
    <section className="vt-panel vt-shelf" aria-label="In your wallet">
      <InWallet items={items} byAddr={byAddr} heading />
    </section>
  );
}

// --------------------------------------------------------------- created

function Created({ cols }: { cols: Collection[] | undefined }) {
  const { gate } = useGate();
  const draft = loadDraft();
  const hasDraft = !!draft && (!!draft.details.name || draft.categories.some((c) => c.traits.length > 0));
  if (!cols) {
    return (
      <div className="vt-drops">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="panel vt-drop">
            <Skeleton h={72} w={72} radius={14} />
            <div className="stack tight grow">
              <Skeleton w="50%" />
              <Skeleton w="30%" />
              <Skeleton h={4} />
            </div>
          </div>
        ))}
      </div>
    );
  }
  const canLaunch = !!gate?.canLaunch;
  return (
    <div className="stack loose">
      {hasDraft && (
        <Callout tone="ice" icon="pen">
          Draft in progress: <b>{draft!.details.name || "untitled"}</b>
          {draft!.collection ? " (created, upload not finished)" : ""} ·{" "}
          <a className="link" href="#/create">
            Open studio
          </a>
        </Callout>
      )}
      {!cols.length &&
        (canLaunch ? (
          <EmptyState
            title="No collections yet"
            pose="happy"
            action={
              <ButtonLink to="/create" variant="primary" icon="sparkle">
                Open Studio
              </ButtonLink>
            }
          >
            Your wallet can launch on Qwaddle. Draw or upload layers and set supply and price in Studio.
          </EmptyState>
        ) : (
          <section className="panel vt-closed">
            <span className="vt-closed-q" aria-hidden>
              <Qelvin pose="sleep" size={80} />
            </span>
            <div className="grow stack tight">
              <Badge tone="gold" icon="lock">
                Studio is invite-only
              </Badge>
              <h2 className="h-sm">Launching is open to listed creators for now</h2>
              <p className="small muted">
                Qwaddle opens creator launches step by step. Collections you create later show up here with their mint progress.
              </p>
            </div>
            <ButtonLink to="/create" variant="secondary" iconRight="right">
              See Studio
            </ButtonLink>
          </section>
        ))}
      {cols.length > 0 && (
        <div className="vt-drops">
          {cols.map((c, i) => (
            <a key={c.address} href={`#${colLink(c.address)}`} className="panel vt-drop lift rise" style={riseStyle(i)}>
              <CollectionAvatar col={c} size={72} />
              <div className="vt-drop-b">
                <div className="row between tight">
                  <CollectionName col={c} />
                  <StatusPill state={mintState(c)} />
                </div>
                <Progress
                  value={Number(c.totalMinted)}
                  max={Number(c.maxSupply)}
                  variant="thin"
                  label={`${c.name} minted`}
                  meta={[`${fmtInt(c.totalMinted)} / ${fmtInt(c.maxSupply)} minted`, `${ethExact(c.price)} ETH`]}
                />
              </div>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

// --------------------------------------------------------------- listings

function Listings({ data }: { data: VaultData }) {
  const { session, reader } = useApp();
  const { market, byAddr } = data;
  const [edit, setEdit] = useState<{ col: Collection; listing: Listing } | null>(null);
  const [cancel, setCancel] = useState<{ col: Collection; listing: Listing } | null>(null);
  const mine = market?.listings.filter((l) => l.seller === session!.accountId);
  const blocks = useMemo(() => {
    const m = new Map<bigint, bigint>();
    for (const a of market?.acts ?? []) if (a.kind === "list") m.set(a.listingId, a.block);
    return m;
  }, [market]);
  const key = mine?.map((l) => l.id).join(",") ?? "";
  const { data: times } = useLoad(
    () =>
      reader && mine
        ? pool(mine, 6, (l) => (blocks.has(l.id) ? blockTime(reader, blocks.get(l.id)!).catch(() => 0) : Promise.resolve(0))).then(
            (ts) => new Map(mine.map((l, i) => [l.id, ts[i]!])),
          )
        : null,
    [reader, key],
  );

  if (!market || !mine) return <SkeletonRows />;
  if (!mine.length) {
    return (
      <EmptyState
        title="No listings yet"
        pose="think"
        action={
          <ButtonLink to="/me/collected" variant="primary" icon="tag">
            List an item
          </ButtonLink>
        }
      >
        Pick an item in Collected and set a fixed price. Listings stay up until they sell, you cancel, or you rotate your key or
        change your cosigner wallet.
      </EmptyState>
    );
  }
  return (
    <>
      <Table caption="Your listings">
        <thead>
          <tr>
            <Th>Item</Th>
            <Th num>Price</Th>
            <Th num hideM>
              vs. floor
            </Th>
            <Th num hideM>
              Listed
            </Th>
            <Th num>
              <span className="sr-only">Actions</span>
            </Th>
          </tr>
        </thead>
        <tbody>
          {mine.map((l, i) => {
            const col = byAddr.get(lc(l.collection));
            const floor = floorOf(market.listings, l.collection, l.tokenId);
            const pct = floor ? (Number((l.price * 100_000n) / floor) / 100_000 - 1) * 100 : null;
            const t = times?.get(l.id);
            return (
              <tr key={l.id.toString()} className="rise" style={riseStyle(i)}>
                <Td>
                  <a className="coll-cell" href={`#${itemLink(l.collection, l.tokenId)}`}>
                    <span className="thumb">{col ? <TokenImg col={col} id={l.tokenId} /> : <Skeleton h="100%" />}</span>
                    <span className="stack tight vt-item">
                      <b className="truncate">
                        {col?.name ?? "…"} #{l.tokenId.toString()}
                      </b>
                      {col && (
                        <span className="small faint">
                          <CollectionName col={col} sealSize="sm" />
                        </span>
                      )}
                    </span>
                  </a>
                </Td>
                <Td num>
                  <b className="num">{ethExact(l.price)}</b> <small className="faint">ETH</small>
                </Td>
                <Td num hideM>
                  {floor === null ? (
                    <span className="faint" title="No other listings in this collection">
                      Only listing
                    </span>
                  ) : pct !== null && pct <= 0 ? (
                    <Badge tone="live">Floor</Badge>
                  ) : (
                    <Change pct={pct} />
                  )}
                </Td>
                <Td num hideM>
                  {t ? (
                    <time className="faint" dateTime={new Date(t * 1000).toISOString()}>
                      {new Date(t * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                    </time>
                  ) : (
                    <span className="faint">—</span>
                  )}
                </Td>
                <Td num>
                  <span className="row tight end vt-acts">
                    <Button size="sm" disabled={!col} onClick={() => col && setEdit({ col, listing: l })}>
                      Edit price
                    </Button>
                    <Button size="sm" variant="danger-ghost" disabled={!col} onClick={() => col && setCancel({ col, listing: l })}>
                      Cancel
                    </Button>
                  </span>
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      <p className="small faint vt-foot">Fixed price, no expiry. Editing a price cancels and relists, so it uses two signatures.</p>
      {edit && (
        <ListModal
          col={edit.col}
          tokenId={edit.listing.tokenId}
          listing={edit.listing}
          market={marketFor(market, edit.col, edit.listing.tokenId)}
          onDone={() => setEdit(null)}
        />
      )}
      {cancel && <CancelListingModal col={cancel.col} tokenId={cancel.listing.tokenId} listing={cancel.listing} onDone={() => setCancel(null)} />}
    </>
  );
}

// --------------------------------------------------------------- activity

type ActFilter = "all" | "mint" | "trade" | "list" | "move";

function MyActivity({ data }: { data: VaultData }) {
  const { session } = useApp();
  const { market, byAddr } = data;
  const [filter, setFilter] = useState<ActFilter>("all");
  if (!market) return <SkeletonRows />;
  const id = session!.accountId;
  const mine = market.acts.filter((a) => a.account === id || (a.kind === "sale" && a.seller === id) || (a.kind === "transfer" && a.from === id));
  const match = (a: Activity) =>
    filter === "all" ||
    (filter === "mint" && a.kind === "mint") ||
    (filter === "trade" && a.kind === "sale") ||
    (filter === "list" && a.kind === "list") ||
    (filter === "move" && (a.kind === "transfer" || a.kind === "unvault" || a.kind === "burn"));
  return (
    <>
      <div className="vt-toolbar">
        <Seg<ActFilter>
          size="sm"
          label="Filter activity"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All" },
            { value: "mint", label: "Mints" },
            { value: "trade", label: "Sales" },
            { value: "list", label: "Listings" },
            { value: "move", label: "Transfers" },
          ]}
        />
      </div>
      <ActivityTable acts={mine.filter(match)} cols={byAddr} />
    </>
  );
}

// --------------------------------------------------------------- wallet

/**
 * Credited reasons. Current vaults credit only 1 (sale) and 5 (a fee or royalty whose payout
 * wallet refused it, given to the seller instead); 2-4 appear on deployments from before
 * direct payouts, when revenue was credited inside the vault.
 */
const CREDIT: Record<number, string> = { 1: "Sale proceeds", 2: "Royalty", 3: "Market fee", 4: "Mint revenue", 5: "Sale proceeds (refused payout)" };

interface Flow {
  kind: "deposit" | "withdraw" | "credit";
  label: string;
  amount: bigint;
  block: bigint;
  tx: string;
  to?: Address;
}

/** Balance movements of one account from vault events, newest first, plus totals. */
async function balanceFlows(r: NonNullable<ReturnType<typeof useApp>["reader"]>, id: bigint) {
  const logs = parseEventLogs({ abi: vaultAbi, logs: await vaultLogs(r) });
  const flows: Flow[] = [];
  const totals = { sales: 0n, royalties: 0n, mints: 0n, fees: 0n, deposited: 0n, withdrawn: 0n };
  for (const l of logs) {
    const base = { block: l.blockNumber ?? 0n, tx: l.transactionHash ?? "" };
    if (l.eventName === "Deposited" && l.args.accountId === id) {
      flows.push({ kind: "deposit", label: "Deposit", amount: l.args.amount, ...base });
      totals.deposited += l.args.amount;
    } else if (l.eventName === "Withdrawn" && l.args.accountId === id) {
      flows.push({ kind: "withdraw", label: "Withdrawal", amount: l.args.amount, to: l.args.to, ...base });
      totals.withdrawn += l.args.amount;
    } else if (l.eventName === "Credited" && l.args.accountId === id) {
      const reason = Number(l.args.reason);
      flows.push({ kind: "credit", label: CREDIT[reason] ?? "Credit", amount: l.args.amount, ...base });
      if (reason === 1 || reason === 5) totals.sales += l.args.amount;
      else if (reason === 2) totals.royalties += l.args.amount;
      else if (reason === 3) totals.fees += l.args.amount;
      else if (reason === 4) totals.mints += l.args.amount;
    }
  }
  return { flows: flows.reverse(), totals };
}

/** Small inline "could not load" line with a Retry button, in place of a skeleton. */
function LoadFailed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div className="row tight" role="status">
      <span className="small muted">Could not load {what}.</span>
      <Button size="sm" variant="ghost" icon="refresh" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

function Wallet() {
  const { chain, session, reader, run, version, busy } = useApp();
  const c = chain!;
  const s = session!;
  const { acct, stale: acctStale, error: acctErr, retry: acctRetry } = useOnchainAccountState();
  const usage = acct ? keyUsage(s, acct) : null;
  const [deposit, setDeposit] = useState("");
  const [withdraw, setWithdraw] = useState("");
  const [to, setTo] = useState("");
  const walletLoad = useLoad(() => c.publicClient.getBalance({ address: c.account }), [c, version]);
  const flowsLoad = useLoad(() => (reader ? balanceFlows(reader, s.accountId) : null), [reader, s.accountId, version], { maxRetries: 2 });
  // Failed reads retry by themselves (useLoad); the panels below also offer a Retry button.
  // A failed reload leaves older figures: never check amounts against them, and say so.
  const walletBal = walletLoad.stale ? undefined : walletLoad.data;
  const flows = flowsLoad.data;
  const stale = acctStale || walletLoad.stale || flowsLoad.stale;
  const freshAcct = acctStale ? null : acct;
  // How much more this account can take before a beta deposit cap; undefined while loading
  // or when it could not be read (the deposit is still simulated before the wallet opens).
  const roomLoad = useLoad(() => (reader ? depositRoom(reader, s.accountId) : null), [reader, s.accountId, version]);
  const roomUnchecked = !!roomLoad.error;
  const room = roomUnchecked ? undefined : roomLoad.data;

  const dep = parseEthInput(deposit);
  const depErr = depositError(deposit, walletBal, room);
  const depHint = [
    walletBal !== undefined ? `Wallet balance: ${eth(walletBal)} ETH.` : walletLoad.error ? "Could not read your wallet balance. Retrying." : null,
    roomUnchecked ? DEPOSIT_LIMIT_UNCHECKED : null,
  ]
    .filter(Boolean)
    .join(" ");
  const wd = parseEthInput(withdraw);
  const wdErr = withdraw.trim() ? (ethInputError(withdraw) ?? (wd && freshAcct && wd > freshAcct.balance ? "More than the vault balance." : null)) : null;
  const toTrim = to.trim();
  const toErr = toTrim && !isAddress(toTrim) ? "Not a valid address." : null;
  const dest = (toTrim || c.account) as Address;

  return (
    <div className="vw">
      <div className="vw-col">
        <section className="panel vw-bal" aria-labelledby="vw-bal-h">
          <div className="panel-b">
            <div className="label" id="vw-bal-h">
              Vault balance
            </div>
            <div className="price-xl vw-bal-v">
              {acct ? (
                <>
                  <Ticker value={ethNum(acct.balance)} format={(n) => ethN(n, 6)} />
                  <small>ETH</small>
                </>
              ) : acctErr ? (
                <LoadFailed what="the vault balance" onRetry={acctRetry} />
              ) : (
                <Skeleton w={160} h={34} />
              )}
            </div>
            <p className="small muted">
              Held by the vault for PQ #{s.accountId.toString()}: your deposits and marketplace sale proceeds. Mint revenue and royalties of
              collections you launch are not kept here; they are sent straight to the collection's payout wallet.
            </p>
            {stale && (
              <Callout tone="feet" icon="alert">
                <p>Could not refresh these figures, so they may be out of date. Retrying…</p>
                <Button
                  size="sm"
                  variant="secondary"
                  icon="refresh"
                  onClick={() => {
                    acctRetry();
                    walletLoad.retry();
                    flowsLoad.retry();
                  }}
                >
                  Retry now
                </Button>
              </Callout>
            )}
          </div>
          <div className="panel-b vw-totals">
            {flows ? (
              <KeyValues
                rows={[
                  { k: "Sale proceeds", v: `${eth(flows.totals.sales, 6)} ETH` },
                  ...(flows.totals.royalties > 0n ? [{ k: "Royalties", v: `${eth(flows.totals.royalties, 6)} ETH` }] : []),
                  ...(flows.totals.mints > 0n ? [{ k: "Mint revenue", v: `${eth(flows.totals.mints, 6)} ETH` }] : []),
                  ...(flows.totals.fees > 0n ? [{ k: "Market fees", v: `${eth(flows.totals.fees, 6)} ETH` }] : []),
                  { k: "Deposited", v: `${eth(flows.totals.deposited, 6)} ETH` },
                  { k: "Withdrawn", v: `${flows.totals.withdrawn > 0n ? "−" : ""}${eth(flows.totals.withdrawn, 6)} ETH` },
                  (() => {
                    const t = flows.totals;
                    const net = t.sales + t.royalties + t.mints + t.fees + t.deposited - t.withdrawn;
                    // "Balance" only when the event sum matches the on-chain balance
                    const k = freshAcct && !flowsLoad.stale && net === freshAcct.balance ? "Balance" : "Net of these events";
                    return { k, v: `${eth(net, 6)} ETH`, total: true };
                  })(),
                ]}
              />
            ) : flowsLoad.error ? (
              <LoadFailed what="the totals" onRetry={flowsLoad.retry} />
            ) : (
              <SkeletonRows rows={3} />
            )}
          </div>
        </section>
        <section className="panel" aria-labelledby="vw-hist-h">
          <div className="panel-h">
            <Icon name="activity" className="vs-ic" />
            <h2 id="vw-hist-h">Balance history</h2>
          </div>
          {!flows ? (
            <div className="panel-b">{flowsLoad.error ? <LoadFailed what="the balance history" onRetry={flowsLoad.retry} /> : <SkeletonRows rows={3} />}</div>
          ) : !flows.flows.length ? (
            <EmptyState compact title="No movements yet" pose="sleep">
              Deposits, withdrawals and earnings show up here.
            </EmptyState>
          ) : (
            <FlowTable flows={flows.flows} />
          )}
        </section>
      </div>

      <div className="vw-col">
        <section className="panel" aria-labelledby="vw-dep-h">
          <div className="panel-h">
            <Icon name="download" className="vs-ic" />
            <h2 id="vw-dep-h">Deposit</h2>
          </div>
          <form
            className="panel-b stack"
            onSubmit={(e) => {
              e.preventDefault();
              if (dep && !depErr) void run("Deposit", () => depositETH(c, s.accountId, dep)).then((ok) => ok && setDeposit(""));
            }}
          >
            <Field label="Amount" error={depErr ?? undefined} hint={depHint || undefined}>
              {(id, d) => (
                <PriceInput id={id} aria-describedby={d} value={deposit} invalid={!!depErr} onChange={(e) => setDeposit(e.target.value)} />
              )}
            </Field>
            <Button type="submit" variant="primary" block icon="download" loading={busy === "Deposit"} disabled={!dep || !!depErr || !!busy}>
              {dep && !depErr ? `Deposit ${ethExact(dep)} ETH` : "Deposit ETH"}
            </Button>
            <p className="small faint">Paid from your connected wallet. No vault signature needed.</p>
          </form>
        </section>

        <section className="panel" aria-labelledby="vw-wd-h">
          <div className="panel-h">
            <Icon name="upload" className="vs-ic" />
            <h2 id="vw-wd-h">Withdraw</h2>
          </div>
          <div className="panel-b stack">
            <Field label="Amount (ETH)" error={wdErr ?? undefined}>
              {(id, d) => (
                <PriceInput id={id} aria-describedby={d} value={withdraw} invalid={!!wdErr} onChange={(e) => setWithdraw(e.target.value)} />
              )}
            </Field>
            {acct && acct.balance > 0n && (
              <div className="row tight">
                <Chip label="Max" value={`${eth(acct.balance, 6)} ETH`} onClick={() => setWithdraw(formatEther(acct.balance))} />
              </div>
            )}
            <Field label="To address (default: this wallet)" error={toErr ?? undefined}>
              {(id, d) => (
                <Input id={id} aria-describedby={d} mono icon="wallet" value={to} placeholder={c.account} invalid={!!toErr} onChange={(e) => setTo(e.target.value.trim())} />
              )}
            </Field>
            <div className={`vw-note ${usage?.low ? "low" : ""}`}>
              <Icon name="shield" size="sm" />
              <span>
                You approve this with a one-time signature from your vault key and your wallet.
                {usage && (
                  <>
                    {" "}
                    <b className="num">{fmtInt(usage.left)}</b> signatures left.
                  </>
                )}
              </span>
            </div>
            {wd && !wdErr && !toErr && isAddress(dest) && (
              <p className="small muted">
                Withdraw <b>{ethExact(wd)} ETH</b> to <span className="mono">{short(dest)}</span>
                {dest.toLowerCase() === c.account.toLowerCase() ? " (this wallet)" : ""}.
              </p>
            )}
            <Button
              variant="secondary"
              block
              icon="upload"
              loading={busy?.startsWith("Withdraw")}
              disabled={!wd || !!wdErr || !!toErr || !isAddress(dest) || !!busy}
              onClick={() =>
                void run("Withdraw", (step) =>
                  execute(c, s.key, s.accountId, OpType.WithdrawEth, encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [getAddress(dest), wd!]), step),
                ).then((ok) => {
                  // The sent amount is gone from the vault: clear it so the form does not
                  // turn red with "More than the vault balance" right after a success.
                  if (ok) setWithdraw("");
                })
              }
            >
              Withdraw (PQ signed)
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}

function FlowTable({ flows }: { flows: Flow[] }) {
  const { reader } = useApp();
  const [shown, setShown] = useState(20);
  const rows = flows.slice(0, shown);
  const key = rows.map((f) => f.block).join(",");
  const { data: times } = useLoad(
    () => (reader ? pool(rows, 6, (f) => blockTime(reader, f.block).catch(() => 0)).then((ts) => new Map(rows.map((f, i) => [f.block, ts[i]!]))) : null),
    [reader, key],
  );
  const icon: Record<Flow["kind"], ReactNode> = {
    deposit: <Icon name="download" size="sm" />,
    withdraw: <Icon name="upload" size="sm" />,
    credit: <Icon name="plus" size="sm" />,
  };
  return (
    <>
      <Table lined compact caption="Balance history">
        <thead>
          <tr>
            <Th>Event</Th>
            <Th num>Amount</Th>
            <Th num hideM>
              Time
            </Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((f, i) => {
            const t = times?.get(f.block);
            return (
              <tr key={`${f.tx}-${i}`}>
                <Td>
                  <span className={`ev vw-ev ${f.kind}`}>
                    {icon[f.kind]}
                    {f.label}
                    {f.to && <span className="faint mono small">→ {f.to.slice(0, 6)}…{f.to.slice(-4)}</span>}
                  </span>
                </Td>
                <Td num>
                  <span className={`num ${f.kind === "withdraw" ? "" : "up"}`}>
                    {f.kind === "withdraw" ? "−" : "+"}
                    {eth(f.amount, 6)}
                  </span>{" "}
                  <small className="faint">ETH</small>
                </Td>
                <Td num hideM>
                  {t ? (
                    <time className="faint" dateTime={new Date(t * 1000).toISOString()}>
                      {new Date(t * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                    </time>
                  ) : (
                    <span className="faint">#{f.block.toString()}</span>
                  )}
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      {flows.length > shown && (
        <div className="panel-f">
          <Button size="sm" variant="ghost" onClick={() => setShown(shown + 20)}>
            Show more
          </Button>
        </div>
      )}
    </>
  );
}
