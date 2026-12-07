/**
 * Item page (#/c/<address>/<tokenId>): art, price panel with the viewer's actions,
 * traits with real rarity (from every minted token's on-chain traits), item activity
 * from vault events, details, and more items from the collection.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { Address } from "viem";
import { useApp } from "../state";
import { explorerAddress, type Reader } from "../lib/chain";
import {
  activeListings,
  activity,
  chance,
  fmtPct,
  pool,
  readCollection,
  tokenState,
  tokenTraits,
  tokenUsesFallback,
  isNotRevealed,
  traitSchema,
  type Activity,
  type CategoryDef,
  type Collection,
  type Listing,
  type TokenState,
} from "../lib/market";
import { finishReveal, readAccount } from "../lib/session";
import { readLaunchPass } from "../lib/gate";
import {
  ActivityTable,
} from "../components/ActivityTable";
import {
  Badge,
  Button,
  ButtonLink,
  Callout,
  CollectionAvatar,
  CollectionName,
  CopyAddress,
  EmptyState,
  Icon,
  IconButton,
  Kicker,
  type QelvinPose,
  Modal,
  NftCard,
  NftCardSkeleton,
  Qelvin,
  RankChip,
  SectionHead,
  Seg,
  Skeleton,
  SkeletonRows,
  TokenImg,
  colLink,
  eth,
  fmtInt,
  rarityReady,
  riseStyle,
  useLoad,
  revealRetryMs,
  type IconName,
} from "../components/ui";
import {
  BuyModal,
  CancelListingModal,
  ListModal,
  TransferModal,
  UnvaultModal,
  DepositNftModal,
  BurnModal,
  bpsPct,
  marketFeeBps,
  type MarketContext,
} from "../components/TradeModals";

const lc = (a: string) => a.toLowerCase();

interface ItemData {
  key: string;
  col: Collection;
  schema: CategoryDef[];
  traits: number[];
  /** Traits not revealed yet (they come from the block after the mint). */
  revealing: boolean;
  /** The mint's reveal window was missed, so the token has the fallback traits. */
  fallback: boolean;
  state: TokenState;
  acts: Activity[];
  listings: Listing[];
  feeBps: number | null;
  /** Cosigner wallet of the owning vault account (null outside the vault). */
  ownerCosigner: Address | null;
  /** The collection is the launch pass (Genesis): items can be burned for launch credits. */
  launchPass: boolean;
}

/** Error message loadItem throws for a minted token that no longer exists (burned for a launch credit). */
const BURNED = "burned";

async function loadItem(r: Reader, address: Address, tokenId: bigint): Promise<ItemData> {
  const col = await readCollection(r, address);
  if (tokenId < 1n || tokenId > col.totalMinted) throw new Error("not minted");
  try {
    return await loadMinted(r, col, address, tokenId);
  } catch (e) {
    // Minted but gone: the only way a Qwaddle token stops existing is a burn (OP_BURN_NFT).
    if (/ERC721NonexistentToken/.test(e instanceof Error ? e.message : String(e))) throw new Error(BURNED);
    throw e;
  }
}

async function loadMinted(r: Reader, col: Collection, address: Address, tokenId: bigint): Promise<ItemData> {
  const [schema, traits, state, all, feeBps] = await Promise.all([
    traitSchema(r, col),
    col.onchainTraits
      ? tokenTraits(r, address, tokenId).catch((e) => (isNotRevealed(e) ? null : Promise.reject(e)))
      : Promise.resolve([] as number[]),
    tokenState(r, address, tokenId),
    activity(r),
    marketFeeBps(r).catch(() => null),
  ]);
  const fallback = traits !== null && col.onchainTraits ? await tokenUsesFallback(r, address, tokenId).catch(() => false) : false;
  const [listings, ownerCosigner, pass] = await Promise.all([
    activeListings(r, all).then((ls) => ls.filter((l) => lc(l.collection) === lc(address))),
    state.ownerAccount !== 0n ? readAccount(r, state.ownerAccount).then((a) => a.cosigner, () => null) : Promise.resolve(null),
    // A failed read only hides the burn button; the dialog checks again before burning.
    readLaunchPass(r).catch(() => null),
  ]);
  const launchPass = !!pass?.collection && lc(pass.collection) === lc(address);
  const acts = all.filter(
    (a) => lc(a.collection) === lc(address) && (a.kind === "mint" ? tokenId >= a.first && tokenId < a.first + a.quantity : a.tokenId === tokenId),
  );
  return { key: `${lc(address)}:${tokenId}`, col, schema, traits: traits ?? [], revealing: traits === null, fallback, state, acts, listings, feeBps, ownerCosigner, launchPass };
}

/** Every minted token's trait indices (cached for good by the lib), filled in progressively. */
function useAllTraits(col: Collection | undefined) {
  const { reader } = useApp();
  const [map, setMap] = useState<Map<bigint, number[]>>(new Map());
  const [done, setDone] = useState(false);
  const total = col ? Number(col.totalMinted) : 0;
  useEffect(() => {
    setMap(new Map());
    setDone(false);
    if (!reader || !col || !col.onchainTraits || !total) return;
    let live = true;
    const ids = Array.from({ length: total }, (_, i) => BigInt(i + 1));
    const acc = new Map<bigint, number[]>();
    let n = 0;
    void pool(ids, 12, async (id) => {
      try {
        acc.set(id, await tokenTraits(reader, col.address, id));
      } catch {
        /* unreadable token: left out of the counts */
      }
      n++;
      if (live && (n % 64 === 0 || n === ids.length)) setMap(new Map(acc));
    }).then(() => live && setDone(true));
    return () => {
      live = false;
    };
  }, [reader, col?.address, col?.onchainTraits, total]); // eslint-disable-line react-hooks/exhaustive-deps
  return { map, done };
}

interface Rarity {
  /** Per category, holders of this item's trait. */
  counts: number[];
  /** Tokens whose traits were read (the denominator). */
  sample: number;
  rank: number | null;
  /** Per category, lowest listing among other items with the same trait. */
  traitFloor: (bigint | null)[];
  /** Index of this item's rarest trait. */
  top: number | null;
}

function useRarity(data: ItemData | undefined, all: Map<bigint, number[]>, done: boolean): Rarity | null {
  return useMemo(() => {
    if (!data || !data.schema.length || !data.traits.length || !all.size) return null;
    const { schema, traits: mine, listings } = data;
    const tokenId = BigInt(data.key.split(":")[1]!);
    // The full read may have run while this item was still revealing (it is left out then);
    // count it with the traits this page just read so its own traits never show "0 of N".
    const read = all.has(tokenId) ? all : new Map(all).set(tokenId, mine);
    const counts = schema.map(() => 0);
    for (const t of read.values()) t.forEach((v, ci) => v === mine[ci] && counts[ci]!++);
    // Same score as the collection page: sum of -log(creator weight chance); rank 1 = rarest.
    let rank: number | null = null;
    if (done) {
      const score = (t: number[]) => t.reduce((s, v, ci) => (schema[ci] ? s - Math.log(Math.max(1e-9, chance(schema[ci]!, v) / 100)) : s), 0);
      const me = score(mine);
      rank = 1;
      for (const [id, t] of read) {
        if (id === tokenId) continue;
        const s = score(t);
        if (s > me || (s === me && id < tokenId)) rank++;
      }
    }
    const traitFloor = schema.map((_, ci) => {
      let f: bigint | null = null;
      for (const l of listings) {
        if (l.tokenId === tokenId) continue;
        const t = read.get(l.tokenId);
        if (t && t[ci] === mine[ci] && (f === null || l.price < f)) f = l.price;
      }
      return f;
    });
    let top: number | null = null;
    counts.forEach((c, ci) => {
      if (top === null || c < counts[top]! || (c === counts[top]! && chance(schema[ci]!, mine[ci]!) < chance(schema[top]!, mine[top]!))) top = ci;
    });
    return { counts, sample: read.size, rank, traitFloor, top };
  }, [data, all, done]);
}

function chainName(id: number) {
  const env = import.meta.env.VITE_CHAIN_NAME as string | undefined;
  if (env) return env;
  if (id === 4663) return "Robinhood Chain";
  if (id === 46630) return "Robinhood Chain testnet";
  if (id === 31337) return "Local dev chain";
  return `Chain ID ${id}`;
}

type ModalState =
  | { kind: "buy"; listing: Listing; tokenId: bigint }
  | { kind: "list" }
  | { kind: "edit"; listing: Listing }
  | { kind: "cancel"; listing: Listing }
  | { kind: "send" }
  | { kind: "unvault" }
  | { kind: "deposit" }
  | { kind: "burn" }
  | { kind: "art" };

// ------------------------------------------------------------------ page

export function ItemPage({ address, tokenId }: { address: Address; tokenId: bigint }) {
  const { reader, version } = useApp();
  const [tick, setTick] = useState(0);
  const { data: loaded, error } = useLoad(() => (reader ? loadItem(reader, address, tokenId) : null), [reader, address, tokenId, version, tick]);
  const data = loaded && loaded.key === `${lc(address)}:${tokenId}` ? loaded : undefined;
  const { map: all, done } = useAllTraits(data?.col);
  const rarity = useRarity(data, all, done);
  const [modal, setModal] = useState<ModalState | null>(null);
  // While the traits are revealing, read the item again every few seconds.
  const [revealTries, setRevealTries] = useState(0);
  const revealing = !!data?.revealing;
  useEffect(() => {
    if (!revealing) return;
    const t = window.setTimeout(() => {
      setRevealTries((n) => n + 1);
      setTick((n) => n + 1);
    }, revealRetryMs(revealTries));
    return () => window.clearTimeout(t);
  }, [revealing, revealTries, data]);

  if (error === BURNED)
    return (
      <div className="page">
        <EmptyState
          title="This item was burned"
          pose="idle"
          action={
            <ButtonLink to={`/c/${address}`} variant="secondary" icon="left">
              Back to the collection
            </ButtonLink>
          }
        >
          It was burned from a PQ vault for a launch credit, so it no longer exists. Its id is never minted again.
        </EmptyState>
      </div>
    );
  if (error && !data)
    return (
      <div className="page">
        <EmptyState
          title="Item not found"
          pose="idle"
          action={
            <ButtonLink to="/" variant="secondary" icon="compass">
              Back to explore
            </ButtonLink>
          }
        >
          This token hasn't been minted, or the collection address is wrong.
        </EmptyState>
      </div>
    );
  if (!data) return <ItemSkeleton />;

  const close = (changed?: boolean) => {
    setModal(null);
    if (changed) setTick((t) => t + 1);
  };

  return (
    <div className="page ip">
      <Crumbs col={data.col} tokenId={tokenId} />
      <div className="split-item ip-layout">
        <div className="sticky-col ip-left">
          <ArtFrame data={data} tokenId={tokenId} rank={rarityReady(data.col.totalMinted, data.col.maxSupply) ? (rarity?.rank ?? null) : null} onFull={() => setModal({ kind: "art" })} />
          <Details data={data} tokenId={tokenId} />
        </div>
        <div className="ip-info">
          <Heading data={data} tokenId={tokenId} onRefresh={() => setTick((t) => t + 1)} />
          <PricePanel data={data} tokenId={tokenId} rarity={rarity} open={setModal} />
          {data.schema.length > 0 && <Traits data={data} rarity={rarity} done={done} />}
          <ItemActivity data={data} />
        </div>
      </div>
      <More data={data} tokenId={tokenId} onBuy={(l) => setModal({ kind: "buy", listing: l, tokenId: l.tokenId })} />
      <MobileBar data={data} open={setModal} />

      {modal?.kind === "buy" && <BuyModal address={address} tokenId={modal.tokenId} listing={modal.listing} onDone={(b) => close(b)} />}
      {(modal?.kind === "list" || modal?.kind === "edit") && (
        <ListModal
          col={data.col}
          tokenId={tokenId}
          listing={modal.kind === "edit" ? modal.listing : null}
          market={marketContext(data, rarity, tokenId)}
          onDone={close}
        />
      )}
      {modal?.kind === "cancel" && <CancelListingModal col={data.col} tokenId={tokenId} listing={modal.listing} onDone={close} />}
      {modal?.kind === "send" && <TransferModal col={data.col} tokenId={tokenId} listed={!!data.state.listing} onDone={close} />}
      {modal?.kind === "unvault" && <UnvaultModal col={data.col} tokenId={tokenId} listed={!!data.state.listing} onDone={close} />}
      {modal?.kind === "deposit" && <DepositNftModal col={data.col} tokenId={tokenId} onDone={close} />}
      {modal?.kind === "burn" && <BurnModal col={data.col} tokenId={tokenId} listed={!!data.state.listing} onDone={close} />}
      {modal?.kind === "art" && (
        <Modal open size="lg" onClose={() => setModal(null)} title={`${data.col.name} #${tokenId}`}>
          <div className="ip-full">
            <TokenImg col={data.col} id={tokenId} />
          </div>
        </Modal>
      )}
    </div>
  );
}

function marketContext(data: ItemData, rarity: Rarity | null, tokenId: bigint): MarketContext {
  const others = data.listings.filter((l) => l.tokenId !== tokenId);
  const floor = others.length ? others.reduce((m, l) => (l.price < m ? l.price : m), others[0]!.price) : null;
  const top = rarity?.top ?? null;
  const tf = top !== null ? rarity!.traitFloor[top] : null;
  return {
    floor,
    lastSale: lastSale(data.acts),
    topTrait: top !== null && tf ? { name: data.schema[top]!.traits[data.traits[top]!]!.name, floor: tf } : null,
  };
}

const lastSale = (acts: Activity[]) => {
  const s = acts.find((a) => a.kind === "sale");
  return s && s.kind === "sale" ? s.price : null;
};

const collectionFloor = (ls: Listing[]) => (ls.length ? ls.reduce((m, l) => (l.price < m ? l.price : m), ls[0]!.price) : null);

/**
 * Who is looking: the owner (vault unlocked), the owner's wallet with the vault locked, or anyone
 * else. Outside the vault: "wallet" when the connected wallet itself holds it, else "outside".
 */
function useRole(data: ItemData): "owner" | "owner-locked" | "visitor" | "outside" | "wallet" {
  const { chain, session } = useApp();
  if (data.state.ownerAccount === 0n) {
    return chain && data.state.ownerAddress && lc(data.state.ownerAddress) === lc(chain.account) ? "wallet" : "outside";
  }
  if (session && session.accountId === data.state.ownerAccount) return "owner";
  if (chain && data.ownerCosigner && lc(data.ownerCosigner) === lc(chain.account)) return "owner-locked";
  return "visitor";
}

// ------------------------------------------------------------------ left column

function Crumbs({ col, tokenId }: { col: Collection; tokenId: bigint }) {
  return (
    <nav className="ip-crumbs" aria-label="Breadcrumb">
      <a href="#/">Explore</a>
      <Icon name="right" size="sm" />
      <a href={`#${colLink(col.address)}`}>{col.name}</a>
      <Icon name="right" size="sm" />
      <span aria-current="page">#{tokenId.toString()}</span>
    </nav>
  );
}

/** The artwork in a pixel "museum" frame of ice: frosted band, dark mat with icicles, name plaque. */
function ArtFrame({ data, tokenId, rank, onFull }: { data: ItemData; tokenId: bigint; rank: number | null; onFull: () => void }) {
  return (
    <figure className="ip-frame rise">
      <div className="ip-mat">
        <div className="ip-art">
          <TokenImg col={data.col} id={tokenId} />
          <div className="glint" aria-hidden />
          <div className="ip-frame-tl">
            {rank !== null && <RankChip rank={rank} />}
            {data.state.ownerAccount !== 0n ? <Badge tone="pq">In vault</Badge> : <Badge tone="ice" icon="wallet">In wallet</Badge>}
          </div>
          <div className="ip-frame-tr">
            <IconButton icon="ext" label="View full size" size="sm" onClick={onFull} />
          </div>
        </div>
      </div>
      <figcaption className="ip-plaque px-frame">
        <span className="truncate">{data.col.name}</span>
        <b>#{tokenId.toString()}</b>
      </figcaption>
    </figure>
  );
}

function Details({ data, tokenId }: { data: ItemData; tokenId: bigint }) {
  const { reader } = useApp();
  const { col, state, schema, feeBps } = data;
  const ex = explorerAddress(col.address);
  const rows: [string, ReactNode][] = [
    [
      "Contract",
      <span className="row tight">
        <CopyAddress address={col.address} label="Copy contract address" />
        {ex && (
          <a href={ex} target="_blank" rel="noreferrer" className="ip-ext" aria-label="View contract on the explorer">
            <Icon name="ext" size="sm" />
          </a>
        )}
      </span>,
    ],
    ["Token ID", <span className="num">{tokenId.toString()}</span>],
    ["Token standard", "ERC-721"],
    ["Chain", reader ? chainName(reader.chainId) : "—"],
    [
      "Metadata",
      col.onchainTraits ? (
        <span className="row tight">
          <Badge tone="ice">On-chain</Badge>
          32×32, {schema.length} layers
        </span>
      ) : (
        "Hosted by the creator"
      ),
    ],
    [
      "Custody",
      state.ownerAccount !== 0n ? (
        <span className="row tight">
          <Icon name="vault" size="sm" className="ip-aurora" />
          Qwaddle vault (LMS)
        </span>
      ) : (
        <span className="row tight">
          <Icon name="wallet" size="sm" />
          Wallet, outside the vault
        </span>
      ),
    ],
    ["Vault history", state.everLeft ? "Has been outside the vault" : "Never left the vault"],
    ["Vault contract", reader ? <CopyAddress address={reader.deployment.vault} label="Copy vault address" /> : "—"],
    ["Creator earnings", bpsPct(col.royaltyBps)],
    ["Market fee", feeBps !== null ? bpsPct(feeBps) : "—"],
  ];
  return (
    <section className="panel ip-dets rise" style={riseStyle(2)} aria-labelledby="ip-dets-h">
      <div className="panel-h">
        <Icon name="layers" className="faint" />
        <h2 id="ip-dets-h">Details</h2>
      </div>
      <dl className="panel-b">
        {rows.map(([k, v]) => (
          <div key={k} className="ip-dets-r">
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// ------------------------------------------------------------------ right column

function Heading({ data, tokenId, onRefresh }: { data: ItemData; tokenId: bigint; onRefresh: () => void }) {
  const { notify } = useApp();
  const role = useRole(data);
  const { col, state } = data;
  return (
    <header className="ip-head rise" style={riseStyle(1)}>
      <div className="row between">
        <a className="ip-coll" href={`#${colLink(col.address)}`}>
          <CollectionAvatar col={col} size={24} />
          <CollectionName col={col} />
        </a>
        <div className="row tight">
          <IconButton icon="refresh" label="Refresh item" size="sm" tooltip onClick={onRefresh} />
          <IconButton
            icon="copy"
            label="Copy link to this item"
            size="sm"
            onClick={() => void navigator.clipboard?.writeText(location.href).then(() => notify("ok", "Link copied"))}
          />
        </div>
      </div>
      <h1 className="h-lg">
        {col.name} <span className="ip-num">#{tokenId.toString()}</span>
      </h1>
      <div className="ip-owner">
        {state.ownerAccount !== 0n ? (
          <span className="row tight">
            <Icon name="vault" size="sm" className="ip-aurora" />
            Owned by
            <b>
              {role === "owner" || role === "owner-locked" ? "you · PQ" : "PQ"} <span className="mono">#{state.ownerAccount.toString()}</span>
            </b>
          </span>
        ) : (
          <span className="row tight">
            <Icon name="wallet" size="sm" />
            Held by
            {role === "wallet" && <b>you</b>}
            <b>{state.ownerAddress ? <CopyAddress address={state.ownerAddress} label="Copy owner address" /> : "—"}</b>
            <span className="faint">{role === "wallet" ? "in your wallet, outside the vault" : "outside the vault"}</span>
          </span>
        )}
      </div>
    </header>
  );
}

function PricePanel({ data, tokenId, rarity, open }: { data: ItemData; tokenId: bigint; rarity: Rarity | null; open: (m: ModalState) => void }) {
  const { busy } = useApp();
  const role = useRole(data);
  const { col, state, listings, schema, traits } = data;
  const l = state.listing;
  const mine = role === "owner" || role === "owner-locked";
  const floor = collectionFloor(listings);
  const ls = lastSale(data.acts);
  const pending = !!busy && busy.includes(`${col.name} #${tokenId}`);
  const top = rarity?.top ?? null;

  const out = role === "outside" || role === "wallet";
  const status = role === "wallet" ? "In your wallet" : role === "outside" ? "Outside the vault" : l ? (mine ? "Your listing · no expiry" : "Listed · no expiry") : "Not listed";
  // Qelvin keeps the price company: waddling while a transaction runs, guarding what you own,
  // waving at a listing, dozing when nothing is for sale, puzzled when it left the vault.
  const pose: QelvinPose = pending ? "walk" : mine ? "shield" : role === "wallet" ? "wave" : role === "outside" ? "think" : l ? "wave" : "sleep";

  let actions: ReactNode = null;
  if (role === "owner") {
    actions = l ? (
      <>
        <div className="ip-acts">
          <Button size="lg" icon="tag" onClick={() => open({ kind: "edit", listing: l })} loading={pending}>
            Edit price
          </Button>
          <Button size="lg" variant="danger-ghost" onClick={() => open({ kind: "cancel", listing: l })} disabled={pending}>
            Cancel listing
          </Button>
        </div>
        <OwnerExtras open={open} disabled={pending} />
        {data.launchPass && <BurnAction open={open} disabled={pending} revealing={data.revealing} />}
      </>
    ) : (
      <>
        <div className="ip-acts">
          <Button
            size="lg"
            variant="primary"
            icon="tag"
            onClick={() => open({ kind: "list" })}
            loading={pending}
            disabled={data.revealing}
            title={data.revealing ? "Wait until the traits are revealed" : undefined}
          >
            List for sale
          </Button>
          <Button size="lg" icon="send" onClick={() => open({ kind: "send" })} disabled={pending}>
            Send
          </Button>
        </div>
        <div className="ip-extra">
          <Button
            size="sm"
            variant="ghost"
            icon="logout"
            onClick={() => open({ kind: "unvault" })}
            disabled={pending || data.revealing}
            title={data.revealing ? "Wait until the traits are revealed" : undefined}
          >
            Withdraw to wallet
          </Button>
        </div>
        {data.launchPass && <BurnAction open={open} disabled={pending} revealing={data.revealing} />}
        {data.revealing && (
          <p className="small muted">{data.launchPass ? "Listing, withdrawing and burning open" : "Listing and withdrawing open"} once the traits are revealed.</p>
        )}
      </>
    );
  } else if (role === "owner-locked") {
    actions = (
      <div className="ip-acts">
        <ButtonLink size="lg" variant="primary" icon="key" to="/vault">
          Unlock vault to manage
        </ButtonLink>
      </div>
    );
  } else if (role === "wallet") {
    actions = (
      <div className="ip-acts">
        <Button size="lg" variant="primary" icon="vault" onClick={() => open({ kind: "deposit" })} loading={pending}>
          Deposit to vault
        </Button>
        {data.launchPass && <p className="small muted">Deposit to the vault to burn for a launch credit.</p>}
      </div>
    );
  } else if (role === "visitor" && l) {
    actions = (
      <div className="ip-acts">
        <Button size="lg" variant="primary" icon="cart" onClick={() => open({ kind: "buy", listing: l, tokenId })} loading={pending}>
          Buy now
        </Button>
      </div>
    );
  }

  return (
    <section className="panel ip-buy rise" style={riseStyle(2)} aria-label="Price" aria-busy={pending || undefined}>
      {pending && (
        <div className="ip-buy-progress">
          <div className="progress thin indeterminate" aria-label="Transaction pending">
            <i />
          </div>
        </div>
      )}
      <div className="panel-h ip-buy-h">
        <Icon name={out ? "wallet" : "clock"} className="faint" />
        <span className="muted">{status}</span>
        <span className="grow" />
        {l ? <Badge tone="ice">Fixed price</Badge> : mine ? <Badge tone="pq">In your vault</Badge> : role === "wallet" ? <Badge tone="ice" icon="wallet">In your wallet</Badge> : null}
      </div>
      <div className="panel-b ip-buy-b">
        {l || floor !== null ? (
          <div className="ip-price">
            <div className="ip-price-k">{l ? "Current price" : "Collection floor"}</div>
            <div className="ip-now">
              <b className="price-xl">{l ? eth(l.price) : eth(floor)}</b>
              <span>ETH</span>
            </div>
          </div>
        ) : (
          <p className="ip-nofloor">No active listings in this collection right now.</p>
        )}
        {/* Qelvin stands on a snow ledge left of the actions */}
        <div className="ip-act-row">
          <span className="ip-perch">
            <Qelvin key={pose} pose={pose} size={40} />
          </span>
          <div className="ip-act-col">
            {actions ?? (
              <p className="ip-note-plain">
                {role === "outside" ? "Held in a wallet outside the vault." : "The owner hasn't listed this item. Only fixed-price listings exist on Qwaddle."}
              </p>
            )}
          </div>
        </div>
        <div className="ip-sub">
          {l && (
            <span>
              Floor <b>{floor !== null ? `${eth(floor)} ETH` : "—"}</b>
            </span>
          )}
          <span>
            Last sale <b>{ls !== null ? `${eth(ls)} ETH` : "—"}</b>
          </span>
          {top !== null && schema[top] && (
            <span>
              Top trait <b>{schema[top]!.traits[traits[top]!]!.name}</b>
            </span>
          )}
        </div>
        {role === "wallet" ? (
          <Callout tone="ice" icon="wallet">
            This item is in your wallet, outside the vault. Deposit it to list or sell it here. Putting it in needs only your wallet; taking it out again needs your PQ key too.
          </Callout>
        ) : role === "outside" ? (
          <Callout tone="feet" icon="wallet">
            This item was withdrawn to a wallet, so it can't be listed or bought here until its owner puts it back in a vault.
          </Callout>
        ) : (
          <div className="ip-vault px-frame">
            <Icon name="shield" size="sm" />
            <span>
              {mine
                ? "Held in your vault. Listing, sending and withdrawing need your vault signature and your wallet."
                : "Bought items go straight into your vault. Only your wallet plus your vault key can move them."}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}

function OwnerExtras({ open, disabled }: { open: (m: ModalState) => void; disabled: boolean }) {
  return (
    <div className="ip-extra">
      <Button size="sm" variant="ghost" icon="send" onClick={() => open({ kind: "send" })} disabled={disabled}>
        Send
      </Button>
      <Button size="sm" variant="ghost" icon="logout" onClick={() => open({ kind: "unvault" })} disabled={disabled}>
        Withdraw to wallet
      </Button>
    </div>
  );
}

/** Burn-to-launch: a Genesis item in your vault can be burned for one launch credit. */
function BurnAction({ open, disabled, revealing }: { open: (m: ModalState) => void; disabled: boolean; revealing: boolean }) {
  return (
    <div className="ip-extra">
      <Button
        size="sm"
        variant="danger-ghost"
        icon="trash"
        onClick={() => open({ kind: "burn" })}
        disabled={disabled || revealing}
        title={revealing ? "Wait until the traits are revealed" : "Destroys the item for one launch credit"}
      >
        Burn for a launch credit
      </Button>
    </div>
  );
}

/** Traits panel while the token's traits wait for the next block. */
function RevealPanel({ col }: { col: ItemData["col"] }) {
  const { chain, run, busy } = useApp();
  const [since] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(t);
  }, []);
  // The reveal must be stored within 256 L2 blocks (about a minute when the chain is busy),
  // so the button shows at once; the hint below adds urgency after a while.
  const slow = now - since > 20_000;
  return (
    <section className="panel rise" style={riseStyle(3)} aria-labelledby="ip-traits-h">
      <div className="panel-h">
        <Icon name="tag" className="faint" />
        <h2 id="ip-traits-h">Traits</h2>
        <span className="grow" />
        <span className="faint small">Revealing</span>
      </div>
      <div className="panel-b reveal-note" role="status">
        <Qelvin pose="think" size={80} />
        <div className="stack tight">
          <p>
            Revealing traits. They are drawn from the hash of the block after the mint and show here once that result is
            stored on chain. After that they never change.
          </p>
          <p className="small muted">
            The next mint, transfer, listing or sale in this collection stores it, and so can anyone with one transaction. It
            has to happen within 256 blocks of the mint (about a minute when the chain is busy). If it does not, the item gets
            the fallback: the most common trait of each category. This page checks again by itself.
          </p>
          {chain && (
            <p className="small muted">
              {slow ? "Still waiting? Store it now so the drawn traits count." : "You can store it yourself now."}{" "}
              <Button
                size="sm"
                variant="secondary"
                disabled={!!busy}
                onClick={() =>
                  void run("Reveal now", async (step) => {
                    if (!(await finishReveal(chain, col.address, step))) throw new Error("The reveal is not stored yet. Wait a moment and try again.");
                  })
                }
              >
                Reveal now
              </Button>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function Traits({ data, rarity, done }: { data: ItemData; rarity: Rarity | null; done: boolean }) {
  const { schema, traits, col } = data;
  if (data.revealing) return <RevealPanel col={col} />;
  // early in a mint the shares cover only a handful of items: show counts, no ranks or "rare" tags
  const ready = rarityReady(col.totalMinted, col.maxSupply);
  return (
    <section className="panel rise" style={riseStyle(3)} aria-labelledby="ip-traits-h">
      <div className="panel-h">
        <Icon name="tag" className="faint" />
        <h2 id="ip-traits-h">Traits</h2>
        <span className="faint num">{schema.length}</span>
        <span className="grow" />
        {!ready ? (
          <span className="faint small">Rarity settles as more are minted</span>
        ) : rarity?.rank ? (
          <span className={`badge ip-rank ${rarity.rank <= Math.max(1, Math.ceil(rarity.sample / 10)) ? "gold" : ""}`}>
            Rarity rank <b>#{fmtInt(rarity.rank)}</b> of {fmtInt(rarity.sample)}
          </span>
        ) : (
          <Skeleton w={150} h={22} radius={0} />
        )}
      </div>
      <div className="panel-b">
        {data.fallback && (
          <p className="small muted">
            The reveal for this mint was not stored within 256 blocks, so this item has the fallback traits: the most common
            trait of each category. They never change.
          </p>
        )}
        <ul className="ip-traits">
          {schema.map((cat, ci) => {
            const t = traits[ci];
            if (t === undefined || !cat.traits[t]) return null;
            const count = rarity?.counts[ci];
            const pct = count !== undefined && rarity!.sample ? (count / rarity!.sample) * 100 : null;
            const rare = ready && pct !== null && pct < 9 && done;
            const tf = rarity?.traitFloor[ci] ?? null;
            return (
              <li key={cat.name} className={`ip-trait px-frame ${rare ? "rare" : ""}`}>
                <div className="k">
                  <span className="truncate">{cat.name}</span>
                  {rare && <span className="tag">Rare</span>}
                </div>
                <div className="v truncate" title={cat.traits[t]!.name}>
                  {cat.traits[t]!.name}
                </div>
                {pct !== null ? (
                  <>
                    <div className="p" title={`${count} of ${rarity!.sample} minted ${col.name} items`}>
                      <span>{ready ? `${fmtPct(pct)} have this` : `${fmtInt(count!)} of ${fmtInt(rarity!.sample)} minted`}</span>
                    </div>
                    <div className="meter" aria-hidden>
                      <i style={{ width: `${Math.max(4, pct)}%` }} />
                    </div>
                  </>
                ) : (
                  <>
                    <Skeleton w="70%" h={10} />
                    <Skeleton h={3} />
                  </>
                )}
                <div className="f">Floor {tf !== null ? <b>{eth(tf)} ETH</b> : <span>—</span>}</div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

type ActFilter = "all" | "sales" | "listings" | "transfers";
const FILTER: Record<ActFilter, (a: Activity) => boolean> = {
  all: () => true,
  sales: (a) => a.kind === "sale",
  listings: (a) => a.kind === "list" || a.kind === "cancel",
  transfers: (a) => a.kind === "transfer" || a.kind === "unvault" || a.kind === "deposit" || a.kind === "burn",
};

function ItemActivity({ data }: { data: ItemData }) {
  const [f, setF] = useState<ActFilter>("all");
  const cols = useMemo(() => new Map([[lc(data.col.address), data.col]]), [data.col]);
  const shown = data.acts.filter(FILTER[f]);
  return (
    <section className="panel rise" style={riseStyle(4)} aria-labelledby="ip-act-h">
      <div className="panel-h ip-act-h">
        <Icon name="activity" className="faint" />
        <h2 id="ip-act-h">Activity</h2>
        <span className="grow" />
        <Seg<ActFilter>
          label="Event type"
          size="sm"
          value={f}
          onChange={setF}
          options={[
            { value: "all", label: "All" },
            { value: "sales", label: "Sales" },
            { value: "listings", label: "Listings" },
            { value: "transfers", label: "Transfers" },
          ]}
        />
      </div>
      <div className="panel-b ip-act-b">
        <ActivityTable key={f} acts={shown} cols={cols} limit={10} showItem={false} />
      </div>
    </section>
  );
}

function More({ data, tokenId, onBuy }: { data: ItemData; tokenId: bigint; onBuy: (l: Listing) => void }) {
  const { col, listings } = data;
  const picks = useMemo(() => {
    const listed = listings.filter((l) => l.tokenId !== tokenId).sort((a, b) => (a.price < b.price ? -1 : a.price > b.price ? 1 : 0));
    const out: { id: bigint; listing: Listing | null }[] = listed.slice(0, 6).map((l) => ({ id: l.tokenId, listing: l }));
    const seen = new Set(out.map((o) => o.id).concat(tokenId));
    // Fill with the nearest token ids so the row is never empty when items exist.
    for (let d = 1n; out.length < 6 && d <= col.totalMinted; d++) {
      for (const id of [tokenId + d, tokenId - d]) {
        if (out.length < 6 && id >= 1n && id <= col.totalMinted && !seen.has(id)) {
          seen.add(id);
          out.push({ id, listing: null });
        }
      }
    }
    return out;
  }, [listings, tokenId, col.totalMinted]);
  if (!picks.length) return null;
  return (
    <section className="section ip-more" aria-labelledby="ip-more-h">
      <SectionHead
        id="ip-more-h"
        kicker={<Kicker tone="gold">{col.name}</Kicker>}
        title="More from this collection"
        actions={
          <ButtonLink to={colLink(col.address)} size="sm" iconRight="arrow">
            View collection
          </ButtonLink>
        }
      />
      <div className="grid-cards cols-6">
        {picks.map((p, i) => (
          <NftCard key={p.id.toString()} col={col} tokenId={p.id} price={p.listing?.price ?? null} index={i} onBuy={p.listing ? () => onBuy(p.listing!) : undefined} />
        ))}
      </div>
    </section>
  );
}

/** Mobile: sticky price + primary action above the tab bar. */
function MobileBar({ data, open }: { data: ItemData; open: (m: ModalState) => void }) {
  const role = useRole(data);
  const l = data.state.listing;
  let action: { label: string; icon: IconName; run: () => void; primary: boolean } | null = null;
  if (role === "visitor" && l) action = { label: "Buy now", icon: "cart", run: () => open({ kind: "buy", listing: l, tokenId: l.tokenId }), primary: true };
  else if (role === "wallet") action = { label: "Deposit to vault", icon: "vault", run: () => open({ kind: "deposit" }), primary: true };
  else if (role === "owner" && !l && !data.revealing) action = { label: "List for sale", icon: "tag", run: () => open({ kind: "list" }), primary: true };
  else if (role === "owner" && l) action = { label: "Edit price", icon: "tag", run: () => open({ kind: "edit", listing: l }), primary: false };
  if (!action) return null;
  return (
    <div className="ip-bar show-m">
      <div className="ip-bar-p">
        <span className="label">{l ? "Price" : "Not listed"}</span>
        <b className="num">{l ? `${eth(l.price)} ETH` : "—"}</b>
      </div>
      <Button variant={action.primary ? "primary" : "secondary"} icon={action.icon} onClick={action.run}>
        {action.label}
      </Button>
    </div>
  );
}

function ItemSkeleton() {
  return (
    <div className="page ip" aria-busy="true" aria-label="Loading item">
      <div className="ip-crumbs">
        <Skeleton w={220} h={14} />
      </div>
      <div className="split-item ip-layout">
        <div className="ip-left">
          <div className="ip-frame ip-frame-sk">
            <div className="ip-mat">
              <Skeleton className="ip-art" h="auto" radius={0} />
            </div>
          </div>
          <div className="panel ip-dets">
            <div className="panel-b">
              <SkeletonRows rows={6} />
            </div>
          </div>
        </div>
        <div className="ip-info">
          <div className="stack">
            <Skeleton w={160} h={16} />
            <Skeleton w="55%" h={36} />
            <Skeleton w={220} h={14} />
          </div>
          <div className="panel">
            <div className="panel-b stack">
              <Skeleton w={90} h={12} />
              <Skeleton w={160} h={34} />
              <Skeleton h={48} radius={0} />
            </div>
          </div>
          <div className="panel">
            <div className="panel-b ip-traits">
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} h={86} radius={0} />
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="section">
        <div className="grid-cards cols-6">
          {Array.from({ length: 6 }, (_, i) => (
            <NftCardSkeleton key={i} />
          ))}
        </div>
      </div>
    </div>
  );
}
