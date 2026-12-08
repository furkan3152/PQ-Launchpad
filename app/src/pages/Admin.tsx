/**
 * Admin launch control (#/admin). App renders it only for the factory admin or the
 * pending admin; anyone else gets the not-authorized state here as well.
 *
 * Every figure comes from contract reads or the vault / factory event logs:
 * Genesis progress (collection reads), revenue paid out (vault Payout events: the vault
 * holds no revenue, every fee, mint proceed and royalty is sent straight to a wallet),
 * the fee wallet and its timelocked changes (factory), the house account balance (vault
 * account 1, which earns nothing), sales (Sold events), allowlist and admin proposals
 * (factory events).
 */
import { lazy, Suspense, useState, type ReactNode } from "react";
import { getAddress, isAddress, parseEventLogs, zeroAddress, type Address } from "viem";
import { vaultAbi } from "../abi.generated";
import { useApp, useGate, useGateActions } from "../state";
import type { Reader } from "../lib/chain";
import { readLaunchPass, readProtocolPayout, type GateState, type LaunchPass, type ProtocolPayout } from "../lib/gate";
import { blockTime } from "../lib/home";
import { activity, listCollections, mintState, pool, publicLeft, vaultLogs, type Collection } from "../lib/market";
import { acceptTreasuryControl, finishReveal, pendingCosignerOf, readAccount, reserveMint } from "../lib/session";
import {
  Badge,
  Button,
  ButtonLink,
  Callout,
  Checkbox,
  CollectionAvatar,
  CollectionName,
  CopyAddress,
  EmptyState,
  Field,
  Icon,
  Input,
  KeyValues,
  Kicker,
  Modal,
  Progress,
  Qelvin,
  Skeleton,
  SkeletonRows,
  Stat,
  StatusPill,
  Table,
  Td,
  Th,
  Ticker,
  colLink,
  eth,
  ethExact,
  fmtInt,
  mintedPct,
  riseStyle,
  short,
  useLoad,
  useReducedMotion,
  type IconName,
} from "../components/ui";

const PebblesAdmin = lazy(() => import("./PebblesAdmin"));

const TREASURY_ACCOUNT = 1n;
/** QwaddleVault PAY_* kinds. */
const PAY_MINT = 1;
const PAY_PRIMARY_FEE = 2;
const PAY_MARKET_FEE = 3;
const PAY_ROYALTY = 4;
const PHRASE = "OPEN LAUNCHPAD";
const lc = (a: string) => a.toLowerCase();

// --------------------------------------------------------------- data

interface AdminData {
  genesis: Collection | null;
  partners: Collection[];
  /** Collections created per creator wallet (lowercase). */
  createdBy: Map<string, number>;
  sales: number;
  volume: bigint;
  /** All-time fees paid out to the fee wallet (primary + market). */
  fees: bigint;
  /** All-time Genesis mint proceeds and royalties paid out to its payout wallet. */
  genesisPaid: bigint;
  /** Balance of the house account (PQ #1). It earns no revenue. */
  treasury: bigint | null;
  payout: ProtocolPayout | null;
  /** Burn-to-launch settings (null on deployments without it). */
  launchPass: LaunchPass | null;
  /** Launch-pass items burned for credits, and launches that spent credits. */
  burns: number;
  paidLaunches: number;
}

async function loadAdmin(r: Reader): Promise<AdminData> {
  const [cols, acts, logs, treasury, payout, launchPass] = await Promise.all([
    listCollections(r),
    activity(r),
    vaultLogs(r),
    readAccount(r, TREASURY_ACCOUNT)
      .then((a) => a.balance)
      .catch(() => null),
    readProtocolPayout(r),
    readLaunchPass(r),
  ]);
  const paid = parseEventLogs({ abi: vaultAbi, logs, eventName: "Payout" });
  const fees = paid
    .filter((l) => l.args.kind === PAY_PRIMARY_FEE || l.args.kind === PAY_MARKET_FEE)
    .reduce((s, l) => s + l.args.amount, 0n);
  const genesisAddr = cols.find((c) => c.official)?.address;
  const genesisPaid = paid
    .filter((l) => genesisAddr && lc(l.args.collection) === lc(genesisAddr) && (l.args.kind === PAY_MINT || l.args.kind === PAY_ROYALTY))
    .reduce((s, l) => s + l.args.amount, 0n);
  const sales = acts.filter((a) => a.kind === "sale");
  const createdBy = new Map<string, number>();
  for (const c of cols) createdBy.set(lc(c.creator), (createdBy.get(lc(c.creator)) ?? 0) + 1);
  return {
    genesis: cols.find((c) => c.official) ?? null,
    partners: cols.filter((c) => !c.official),
    createdBy,
    sales: sales.length,
    volume: sales.reduce((s, a) => s + (a.kind === "sale" ? a.price : 0n), 0n),
    fees,
    genesisPaid,
    treasury,
    payout,
    launchPass,
    burns: parseEventLogs({ abi: vaultAbi, logs, eventName: "LaunchCreditEarned" }).length,
    paidLaunches: parseEventLogs({ abi: vaultAbi, logs, eventName: "LaunchCreditsUsed" }).filter((l) => l.args.cost > 0n).length,
  };
}

/** Unix times for a set of blocks (cached in lib/home). */
function useBlockTimes(blocks: bigint[]) {
  const { reader } = useApp();
  const key = blocks.map(String).join(",");
  const { data } = useLoad(
    () =>
      reader
        ? pool(blocks, 6, (b) => blockTime(reader, b).catch(() => 0)).then((ts) => new Map(blocks.map((b, i) => [String(b), ts[i]!])))
        : null,
    [reader, key],
  );
  return data ?? new Map<string, number>();
}

function fmtTime(ts: number | undefined) {
  if (!ts) return null;
  return new Date(ts * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function validateAddress(raw: string): { addr: Address | null; error: string | null; hint: string | null } {
  const v = raw.trim();
  if (!v) return { addr: null, error: null, hint: null };
  if (!/^0x[0-9a-fA-F]{40}$/.test(v)) return { addr: null, error: "Not a valid address: 0x followed by 40 hex characters.", hint: null };
  if (!isAddress(v)) return { addr: null, error: "The checksum does not match. Check the address for a typo.", hint: null };
  if (lc(v) === zeroAddress) return { addr: null, error: "The zero address cannot be used.", hint: null };
  const mixed = v !== lc(v) && v !== `0x${v.slice(2).toUpperCase()}`;
  return { addr: getAddress(v), error: null, hint: mixed ? "Checksummed address detected." : "Valid address (all lowercase, so there is no checksum to verify)." };
}

// --------------------------------------------------------------- page

export function Admin() {
  const { gate, error, refresh } = useGate();
  if (!gate) {
    if (error) {
      return (
        <div className="page">
          <EmptyState as="h1" title="Could not read the launch gate" pose="shield" action={<Button icon="refresh" onClick={refresh}>Try again</Button>}>
            {error}
          </EmptyState>
        </div>
      );
    }
    return (
      <div className="page admin-page">
        <SkeletonRows />
      </div>
    );
  }
  if (!gate.isAdmin && !gate.isPendingAdmin) return <NotAuthorized />;
  if (!gate.isAdmin) return <PendingAdminView gate={gate} />;
  return <Console gate={gate} />;
}

function NotAuthorized() {
  const { chain, connectWallet } = useApp();
  return (
    <div className="page">
      <EmptyState
        as="h1"
        title="Admin only"
        pose="shield"
        action={
          chain ? (
            <ButtonLink to="/" variant="primary">
              Back to Explore
            </ButtonLink>
          ) : (
            <Button variant="primary" icon="wallet" onClick={() => void connectWallet()}>
              Connect wallet
            </Button>
          )
        }
      >
        {chain ? "This wallet is not the launchpad admin." : "Connect the launchpad admin wallet to continue."}
      </EmptyState>
      <p className="small muted" style={{ textAlign: "center" }}>
        Preparing a deployment? <a className="link" href="#/admin/treasury-keys">Generate treasury keys</a> (no wallet needed).
      </p>
    </div>
  );
}

function PageHead({ gate, pending }: { gate: GateState; pending?: boolean }) {
  return (
    <div className="ad-head">
      <div className="ttl">
        <Kicker tone="gold">Admin</Kicker>
        <h1 className="h-lg">{pending ? "Admin handover" : "Launch control"}</h1>
        <p className="muted">Every action here is an on-chain transaction from the admin wallet.</p>
      </div>
      <div className="ad-who px-frame">
        <Icon name="shield" />
        <span>Admin</span>
        <CopyAddress address={gate.admin} label="Copy admin address" />
      </div>
    </div>
  );
}

function PendingAdminView({ gate }: { gate: GateState }) {
  return (
    <div className="page admin-page ad-narrow">
      <PageHead gate={gate} pending />
      <Callout tone="gold" icon="key">
        This wallet was proposed as the next launchpad admin. Accepting moves the admin role to it.
      </Callout>
      <TreasuryControl />
      <Handover gate={gate} />
    </div>
  );
}

type SectionId = "launch" | "genesis" | "creators" | "treasury" | "pebbles" | "role";

function Console({ gate }: { gate: GateState }) {
  const { reader, version } = useApp();
  const { data, error } = useLoad(() => (reader ? loadAdmin(reader) : null), [reader, version]);
  const reduce = useReducedMotion();
  const [active, setActive] = useState<SectionId>("launch");

  const jump = (id: SectionId) => {
    setActive(id);
    const el = document.getElementById(`ad-${id}`);
    el?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    el?.focus({ preventScroll: true });
  };

  const gateMode = gate.launchesOpen ? "open" : gate.allowlist.length ? "allowlist" : "closed";
  const nav: { id: SectionId; label: string; icon: IconName; count?: ReactNode }[] = [
    { id: "launch", label: "Launch control", icon: "gauge" },
    { id: "genesis", label: "Genesis mint", icon: "sparkle" },
    { id: "creators", label: "Creators", icon: "users", count: <Badge>{fmtInt(gate.allowlist.length)}</Badge> },
    { id: "treasury", label: "Fees & treasury", icon: "wallet" },
    { id: "pebbles", label: "Pebbles", icon: "star" },
    { id: "role", label: "Admin role", icon: "key", count: gate.pendingAdmin ? <Badge tone="soon">1</Badge> : undefined },
  ];

  return (
    <div className="page admin-page">
      <div className="split-admin">
        <nav className="ad-nav hide-t" aria-label="Admin sections">
          <span className="kicker plain ad-nav-k">Console</span>
          {nav.map((n) => (
            <button key={n.id} type="button" className="ad-nav-item" aria-current={active === n.id ? "true" : undefined} onClick={() => jump(n.id)}>
              <Icon name={n.icon} />
              <span className="grow">{n.label}</span>
              {n.count}
            </button>
          ))}
        </nav>

        <div className="ad-main">
          <section id="ad-launch" tabIndex={-1} className="ad-anchor" aria-label="Launch control">
            <PageHead gate={gate} />
            {error && (
              <Callout tone="danger" icon="alert">
                Could not load market data: {error}
              </Callout>
            )}
            <div className="ad-kpis">
              <KpiGenesis genesis={data?.genesis} />
              <div className="panel ad-kpi rise" style={riseStyle(1)}>
                <div className="ad-kpi-k">Genesis mint revenue</div>
                {data ? (
                  <Stat
                    label="Minted × price, before the primary fee"
                    value={data.genesis ? eth(data.genesis.totalMinted * data.genesis.price, 4) : "—"}
                    unit={data.genesis ? "ETH" : undefined}
                  />
                ) : (
                  <KpiSkeleton />
                )}
              </div>
              <div className="panel ad-kpi rise" style={riseStyle(2)}>
                <div className="ad-kpi-k">Fees paid out</div>
                {data ? (
                  <Stat label="Primary + market fees, sent straight to the fee wallet" value={eth(data.fees, 4)} unit="ETH" />
                ) : (
                  <KpiSkeleton />
                )}
              </div>
              <div className="panel ad-kpi rise" style={riseStyle(3)}>
                <div className="ad-kpi-k">Launch gate</div>
                <span className="ad-kpi-q">
                  <Qelvin pose={gateMode === "open" ? "wave" : "shield"} size={40} />
                </span>
                <div className={`ad-gate-v is-${gateMode}`}>
                  <Icon name={gateMode === "open" ? "unlock" : gateMode === "allowlist" ? "users" : "lock"} size="lg" />
                  {gateMode === "open" ? "Open" : gateMode === "allowlist" ? "Allowlist" : "Closed"}
                </div>
                <div className="ad-kpi-s">
                  {gateMode === "open"
                    ? "Any wallet can create"
                    : gateMode === "allowlist"
                      ? `${fmtInt(gate.allowlist.length)} ${gate.allowlist.length === 1 ? "creator" : "creators"} + admin can create`
                      : "Only the admin can create"}
                </div>
              </div>
            </div>
          </section>

          <div className="ad-cols">
            <div className="ad-col">
              <GenesisPanel data={data} />
              <GatePanel mode={gateMode} />
              <BurnPanel data={data} isAdmin={gate.isAdmin} />
              <CreatorsPanel gate={gate} data={data} />
              <TreasuryPanel data={data} />
            </div>
            <div className="ad-col ad-col-side">
              <TreasuryControl />
              <OpenPanel gate={gate} data={data} />
              <section id="ad-role" tabIndex={-1} className="ad-anchor ad-role">
                <Handover gate={gate} />
              </section>
            </div>
          </div>
          <Suspense fallback={<SkeletonRows rows={3} />}>
            <PebblesAdmin genesis={data?.genesis} />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

function KpiSkeleton() {
  return (
    <div className="stack tight" aria-hidden>
      <Skeleton w="60%" h={26} />
      <Skeleton w="80%" />
    </div>
  );
}

function KpiGenesis({ genesis }: { genesis: Collection | null | undefined }) {
  return (
    <div className="panel ad-kpi ad-kpi-wide rise">
      <div className="ad-kpi-k">
        Genesis minted
        {genesis && <StatusPill state={mintState(genesis)} />}
      </div>
      {genesis === undefined ? (
        <KpiSkeleton />
      ) : genesis === null ? (
        <div className="ad-kpi-v">—</div>
      ) : (
        <>
          <div className="ad-kpi-v num">
            <Ticker value={Number(genesis.totalMinted)} />
            <small> / {fmtInt(genesis.maxSupply)}</small>
          </div>
          <Progress value={Number(genesis.totalMinted)} max={Number(genesis.maxSupply)} label="Genesis minted" />
          <div className="ad-kpi-s">{pct(genesis.totalMinted, genesis.maxSupply)} minted</div>
        </>
      )}
    </div>
  );
}

const pct = (a: bigint, b: bigint) => mintedPct(a, b);

// --------------------------------------------------------------- panels

function Panel({
  id,
  icon,
  title,
  aside,
  tone,
  children,
  className,
}: {
  id?: SectionId;
  icon: IconName;
  title: string;
  aside?: ReactNode;
  tone?: "danger" | "gold";
  children: ReactNode;
  className?: string;
}) {
  const hid = `ad-h-${title.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <section id={id ? `ad-${id}` : undefined} tabIndex={id ? -1 : undefined} className={`panel ad-panel ad-anchor ${tone ?? ""} ${className ?? ""}`} aria-labelledby={hid}>
      <div className="panel-h">
        <Icon name={icon} className="ad-panel-ic" />
        <h2 id={hid}>{title}</h2>
        {aside && <div className="ad-panel-aside">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

function GenesisPanel({ data }: { data: AdminData | undefined }) {
  const g = data?.genesis;
  return (
    <Panel id="genesis" icon="sparkle" title="Genesis mint" aside={g ? <StatusPill state={mintState(g)} /> : undefined}>
      <div className="panel-b">
        {!data ? (
          <SkeletonRows rows={2} />
        ) : !g ? (
          <EmptyState title="No official collection yet" compact action={<ButtonLink to="/create" variant="gold" icon="plus">Create it in Studio</ButtonLink>}>
            Collections created from the admin wallet are marked Official.
          </EmptyState>
        ) : (
          <div className="stack loose">
            <div className="row">
              <CollectionAvatar col={g} size={56} />
              <div className="grow stack tight">
                <CollectionName col={g} link />
                <span className="faint small">
                  by <span className="mono">{short(g.creator)}</span> · PQ #{String(g.creatorAccountId)}
                </span>
              </div>
              <ButtonLink to={colLink(g.address)} size="sm" iconRight="right">
                Open
              </ButtonLink>
            </div>
            <Progress
              value={Number(g.totalMinted)}
              max={Number(g.maxSupply)}
              variant="pixel"
              label="Genesis minted"
              meta={[`${fmtInt(g.totalMinted)} / ${fmtInt(g.maxSupply)} minted`, pct(g.totalMinted, g.maxSupply)]}
            />
            <div className="ad-stats">
              <Stat label="Minted" value={fmtInt(g.totalMinted)} />
              <Stat label="Public remaining" value={fmtInt(publicLeft(g))} />
              <Stat label="Price" value={ethExact(g.price)} unit="ETH" />
              <Stat label="Max per wallet" value={fmtInt(g.maxPerWallet)} />
              {g.reserve > 0n && <Stat label="Team reserve left" value={fmtInt(g.reserve - g.reserveMinted)} unit={`/ ${fmtInt(g.reserve)}`} />}
            </div>
            {g.reserve > 0n && <ReserveMint col={g} />}
          </div>
        )}
      </div>
    </Panel>
  );
}

/**
 * Team reserve: free mints (collection.reserveMint) by the cosigner of the creator account
 * (PQ #1 for Genesis), out of maxSupply, always into PQ #1 itself. Giving reserve items to
 * anyone is then an LMS-signed transfer from PQ #1. Traits are drawn like any mint, from the
 * block after it, so the team cannot pick them; the reveal is stored right after, as for
 * public mints.
 */
function ReserveMint({ col }: { col: Collection }) {
  const { chain, run, busy, version } = useApp();
  const left = col.reserve - col.reserveMinted;
  const [qtyRaw, setQtyRaw] = useState("");
  const [sending, setSending] = useState(false);
  const { data: cosigner } = useLoad(
    () => (chain ? readAccount(chain, col.creatorAccountId).then((a) => a.cosigner).catch(() => null) : null),
    [chain, version, col.creatorAccountId],
  );
  const isCosigner = !!chain && !!cosigner && lc(cosigner) === lc(chain.account);
  const maxBatch = 20n;
  const qty = /^\d{1,4}$/.test(qtyRaw.trim()) ? BigInt(qtyRaw.trim()) : null;
  const cap = left < maxBatch ? left : maxBatch;
  const qtyError = qtyRaw.trim() === "" ? null : qty === null || qty < 1n || qty > cap ? `A whole number from 1 to ${cap}.` : null;

  const send = async () => {
    if (!chain || qty === null || qtyError) return;
    setSending(true);
    const ok = await run(`Mint ${qty} from the team reserve to PQ #${col.creatorAccountId}`, async (step) => {
      step("Minting");
      await reserveMint(chain, col.address, qty);
      if (col.onchainTraits) {
        try {
          await finishReveal(chain, col.address, step);
        } catch {
          // the mint stands; any later mint, transfer or "Reveal now" stores the traits
        }
      }
    });
    setSending(false);
    if (ok) setQtyRaw("");
  };

  return (
    <div className="stack tight">
      <KeyValues
        rows={[
          { k: "Team reserve", v: `${fmtInt(col.reserve)} (free, out of ${fmtInt(col.maxSupply)})` },
          { k: "Reserve minted", v: fmtInt(col.reserveMinted) },
          { k: "Reserve remaining", v: fmtInt(left) },
        ]}
      />
      {left === 0n ? (
        <p className="hint">The team reserve is fully minted.</p>
      ) : !isCosigner ? (
        <p className="hint">
          Only the cosigner of PQ #{String(col.creatorAccountId)}
          {cosigner ? (
            <>
              {" "}(<span className="mono">{short(cosigner)}</span>)
            </>
          ) : null}{" "}
          can mint from the team reserve. Connect that wallet to use this form.
        </p>
      ) : (
        <form
          className="ad-propose"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <Field label="Quantity" error={qtyError} hint={qtyError ? null : `1 to ${cap} per transaction. Free: no ETH is sent.`}>
            {(id, d) => (
              <Input id={id} aria-describedby={d} mono inputMode="numeric" value={qtyRaw} onChange={(e) => setQtyRaw(e.target.value)} placeholder={String(cap)} autoComplete="off" invalid={!!qtyError} />
            )}
          </Field>
          <Button type="submit" variant="gold" loading={sending} disabled={qty === null || !!qtyError || (!!busy && !sending)}>
            Mint from team reserve
          </Button>
        </form>
      )}
      <p className="hint">
        Reserve items always go to the house account PQ #{String(col.creatorAccountId)}. To give one to someone, send it from PQ #{String(col.creatorAccountId)}{" "}
        with an LMS-signed transfer, like any other item it holds.
      </p>
      <p className="hint">Reserve items get their traits from the block after the mint, like every public mint, so they cannot be picked.</p>
    </div>
  );
}

function GatePanel({ mode }: { mode: "closed" | "allowlist" | "open" }) {
  const order = ["closed", "allowlist", "open"] as const;
  const at = order.indexOf(mode);
  const steps: { id: (typeof order)[number]; title: string; desc: string; icon: IconName }[] = [
    { id: "closed", title: "Closed", desc: "Only the admin can create", icon: "lock" },
    { id: "allowlist", title: "Allowlist only", desc: "Admin + allowlisted creators", icon: "users" },
    { id: "open", title: "Open", desc: "Anyone can create. Final.", icon: "unlock" },
  ];
  const label = mode === "open" ? "Open" : mode === "allowlist" ? "Allowlist only" : "Closed";
  return (
    <Panel icon="flag" title="Launch gate" aside={<Badge tone={mode === "open" ? "live" : "ice"}>{label}</Badge>}>
      <div className="panel-b">
        <ol className="ad-gate" aria-label="Launch gate states">
          {steps.map((s, i) => (
            <li key={s.id} className={`ad-gs px-frame ${i < at ? "done" : i === at ? "cur" : ""}`} aria-current={i === at ? "step" : undefined}>
              <div className="ad-gs-t">
                <Icon name={i < at ? "check" : s.icon} size="sm" />
                {s.title}
              </div>
              <div className="ad-gs-d">{s.desc}</div>
            </li>
          ))}
        </ol>
        <p className="hint ad-gate-note">
          The contract has two modes: allowlist (closed) and open. "Closed" here means the allowlist is empty.
        </p>
      </div>
    </Panel>
  );
}

function CreatorsPanel({ gate, data }: { gate: GateState; data: AdminData | undefined }) {
  const actions = useGateActions();
  const { busy } = useApp();
  const [raw, setRaw] = useState("");
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Address | null>(null);
  const [confirm, setConfirm] = useState<Address | null>(null);
  const times = useBlockTimes(gate.allowlist.map((a) => a.block));
  const v = validateAddress(raw);
  const listed = !!v.addr && gate.allowlist.some((a) => lc(a.address) === lc(v.addr!));
  const isAdminAddr = !!v.addr && lc(v.addr) === lc(gate.admin);
  const error = v.error ?? (listed ? "This wallet is already on the allowlist." : null);
  const hint = isAdminAddr ? "This is the admin wallet. The admin can always create; adding it changes nothing." : v.hint;
  const closed = gate.launchesOpen;

  const add = async () => {
    if (!v.addr || error) return;
    setAdding(true);
    const ok = await actions.setCreatorAllowed(v.addr, true);
    setAdding(false);
    if (ok) setRaw("");
  };
  const remove = async (a: Address) => {
    setRemoving(a);
    await actions.setCreatorAllowed(a, false);
    setRemoving(null);
  };

  return (
    <Panel
      id="creators"
      icon="users"
      title="Allowlisted creators"
      aside={<span className="faint small num">{fmtInt(gate.allowlist.length)} {gate.allowlist.length === 1 ? "wallet" : "wallets"}</span>}
    >
      <div className="panel-b stack">
        {closed ? (
          <Callout icon="info">The launchpad is open, so the allowlist is no longer checked and cannot be edited.</Callout>
        ) : (
          <form
            className="ad-add"
            onSubmit={(e) => {
              e.preventDefault();
              void add();
            }}
          >
            <Field label="Creator wallet" error={raw.trim() ? error : null} hint={raw.trim() && !error ? hint : "Paste a wallet address. Adding it sends one transaction."}>
              {(id, d) => (
                <Input
                  id={id}
                  aria-describedby={d}
                  mono
                  value={raw}
                  onChange={(e) => setRaw(e.target.value)}
                  placeholder="0x…"
                  spellCheck={false}
                  autoComplete="off"
                  invalid={!!raw.trim() && !!error}
                />
              )}
            </Field>
            <Button type="submit" variant="primary" icon="plus" loading={adding} disabled={!v.addr || !!error || (!!busy && !adding)}>
              Add creator
            </Button>
          </form>
        )}

        {gate.allowlist.length === 0 ? (
          <EmptyState compact pose="idle">
            No creators yet. Only the admin can create collections.
          </EmptyState>
        ) : (
          <Table caption="Allowlisted creators" className="ad-tbl">
            <thead>
              <tr>
                <Th>Wallet</Th>
                <Th num>Collections</Th>
                <Th num hideM>
                  Added
                </Th>
                {!closed && (
                  <Th num>
                    <span className="sr-only">Actions</span>
                  </Th>
                )}
              </tr>
            </thead>
            <tbody>
              {gate.allowlist.map((a, i) => (
                <tr key={a.address} className="rise" style={riseStyle(i)}>
                  <Td>
                    <CopyAddress address={a.address} label="Copy creator address" />
                  </Td>
                  <Td num>{data ? fmtInt(data.createdBy.get(lc(a.address)) ?? 0) : <Skeleton w={20} />}</Td>
                  <Td num hideM className="muted">
                    {fmtTime(times.get(String(a.block))) ?? `Block ${fmtInt(a.block)}`}
                  </Td>
                  {!closed && (
                    <Td num>
                      <Button
                        size="sm"
                        variant="danger-ghost"
                        loading={removing === a.address}
                        disabled={!!busy && removing !== a.address}
                        onClick={() => setConfirm(a.address)}
                        aria-label={`Remove ${a.address}`}
                      >
                        Remove
                      </Button>
                    </Td>
                  )}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>

      <Modal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title="Remove creator?"
        size="sm"
        footer={
          <>
            <Button onClick={() => setConfirm(null)} data-autofocus>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                const a = confirm!;
                setConfirm(null);
                void remove(a);
              }}
            >
              Remove
            </Button>
          </>
        }
      >
        <p className="muted">
          <span className="mono">{confirm ? short(confirm) : ""}</span> will no longer be able to create collections. Collections it already created
          stay live.
        </p>
      </Modal>
    </Panel>
  );
}

function TreasuryPanel({ data }: { data: AdminData | undefined }) {
  const p = data?.payout;
  return (
    <Panel id="treasury" icon="wallet" title="Fees & treasury">
      <div className="panel-b stack">
        {!data ? (
          <SkeletonRows rows={3} />
        ) : (
          <>
            <Callout icon="shield">
              The vault keeps no revenue. Fees, Genesis mint proceeds and royalties leave in the same transaction, straight to the
              wallets below. Only sellers' proceeds stay in their own PQ accounts.
            </Callout>
            <KeyValues
              rows={[
                { k: "Fee wallet (primary + market fee)", v: p ? <CopyAddress address={p.address} /> : "not available on this deployment" },
                {
                  k: "Genesis payout wallet",
                  v: data.genesis?.payout ? <CopyAddress address={data.genesis.payout} /> : "—",
                },
                { k: "Fees paid out, all time", v: `${eth(data.fees, 4)} ETH` },
                { k: "Genesis proceeds + royalties paid out", v: `${eth(data.genesisPaid, 4)} ETH` },
                { k: "Marketplace sales", v: fmtInt(data.sales) },
                { k: "Sale volume", v: `${eth(data.volume, 4)} ETH` },
                { k: `House account PQ #${String(TREASURY_ACCOUNT)} (earns nothing)`, v: data.treasury === null ? "—" : `${eth(data.treasury, 4)} ETH`, total: true },
              ]}
            />
            {p && <FeeWallet payout={p} />}
            <div className="row between wrap-row">
              <span className="hint">The house account holds Genesis items bought from the floor. It signs with its PQ key, from the Vault page of the wallet that cosigns it.</span>
              <ButtonLink to="/vault" size="sm" icon="vault">
                Open Vault
              </ButtonLink>
            </div>
            <div className="row between wrap-row">
              <span className="hint">Setting up a new deployment? Generate the treasury keys in your own browser first.</span>
              <ButtonLink to="/admin/treasury-keys" size="sm" variant="ghost" icon="key">
                Treasury keys
              </ButtonLink>
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}

/** Timelocked change of the fee wallet: propose, wait PAYOUT_DELAY, execute; cancellable. */
function FeeWallet({ payout }: { payout: ProtocolPayout }) {
  const actions = useGateActions();
  const { gate } = useGate();
  const { busy } = useApp();
  const [raw, setRaw] = useState("");
  const [sending, setSending] = useState<"propose" | "cancel" | "execute" | null>(null);
  const v = validateAddress(raw);
  const same = !!v.addr && lc(v.addr) === lc(payout.address);
  const error = v.error ?? (same ? "That is the current fee wallet." : null);
  const isAdmin = !!gate?.isAdmin;
  const now = Math.floor(Date.now() / 1000);
  const ready = !!payout.pending && now >= payout.pending.readyAt;
  const hours = Math.round(payout.delay / 3600);

  const act = async (kind: "propose" | "cancel" | "execute") => {
    setSending(kind);
    const ok =
      kind === "propose"
        ? await actions.proposeProtocolPayout(v.addr!)
        : kind === "cancel"
          ? await actions.cancelProtocolPayout()
          : await actions.executeProtocolPayout();
    setSending(null);
    if (ok && kind === "propose") setRaw("");
  };

  return (
    <div className="stack tight">
      {payout.pending ? (
        <Callout tone={ready ? "aurora" : "danger"} icon="alert">
          Pending fee wallet change to <span className="mono">{short(payout.pending.address)}</span>, possible from{" "}
          {new Date(payout.pending.readyAt * 1000).toLocaleString()}. Anyone can see this. If you did not propose it, cancel it and
          secure the admin wallet.
          {isAdmin && (
            <div className="row wrap-row">
              <Button size="sm" variant="ghost" loading={sending === "cancel"} disabled={!!busy && sending !== "cancel"} onClick={() => void act("cancel")}>
                Cancel change
              </Button>
              <Button size="sm" variant="gold" loading={sending === "execute"} disabled={!ready || (!!busy && sending !== "execute")} onClick={() => void act("execute")}>
                Apply change
              </Button>
            </div>
          )}
        </Callout>
      ) : null}
      {isAdmin && (
        <form
          className="ad-propose"
          onSubmit={(e) => {
            e.preventDefault();
            if (v.addr && !error) void act("propose");
          }}
        >
          <Field
            label="New fee wallet"
            error={raw.trim() ? error : null}
            hint={raw.trim() && !error ? v.hint : `Takes effect only after a public ${hours} hour wait, and can be cancelled until then. Use a normal wallet, not a contract.`}
          >
            {(id, d) => (
              <Input id={id} aria-describedby={d} mono value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="0x…" spellCheck={false} autoComplete="off" invalid={!!raw.trim() && !!error} />
            )}
          </Field>
          <Button type="submit" variant="ghost" loading={sending === "propose"} disabled={!v.addr || !!error || (!!busy && sending !== "propose")}>
            Propose
          </Button>
        </form>
      )}
    </div>
  );
}

/** Burn-to-launch: creators burn Genesis for launch credits; the admin sets the cost. */
function BurnPanel({ data, isAdmin }: { data: AdminData | undefined; isAdmin: boolean }) {
  const actions = useGateActions();
  const { busy } = useApp();
  const pass = data?.launchPass ?? null;
  const [raw, setRaw] = useState("");
  const [sending, setSending] = useState<"cost" | "pass" | null>(null);
  const n = /^\d{1,3}$/.test(raw.trim()) ? Number(raw.trim()) : null;
  const max = pass?.maxCost ?? 100;
  const error = raw.trim() === "" ? null : n === null || n > max ? `A whole number from 0 to ${max}.` : pass && n === pass.cost ? "That is the current cost." : null;
  const genesis = data?.genesis ?? null;
  const passIsGenesis = !!pass?.collection && !!genesis && lc(pass.collection) === lc(genesis.address);

  const setCost = async () => {
    if (n === null || error) return;
    setSending("cost");
    const ok = await actions.setLaunchBurnCost(n);
    setSending(null);
    if (ok) setRaw("");
  };
  const usePass = async () => {
    if (!genesis) return;
    setSending("pass");
    await actions.setLaunchPass(genesis.address);
    setSending(null);
  };

  return (
    <Panel icon="layers" title="Burn to launch">
      <div className="panel-b stack">
        {!data ? (
          <SkeletonRows rows={3} />
        ) : !pass ? (
          <p className="muted small">This deployment has no burn-to-launch: launching needs no credits.</p>
        ) : (
          <>
            <KeyValues
              rows={[
                { k: "Launch pass", v: pass.collection ? (passIsGenesis ? `${genesis!.name}` : <span className="mono">{short(pass.collection)}</span>) : "Not set (burning is off)" },
                { k: "Burns per launch", v: pass.cost === 0 ? "0 (free launches)" : fmtInt(pass.cost) },
                { k: "Items burned", v: fmtInt(data.burns) },
                { k: "Launches paid with credits", v: fmtInt(data.paidLaunches) },
                { k: "Admin wallet", v: "Exempt" },
              ]}
            />
            <p className="hint">
              Creators burn launch-pass items from their PQ vault (one credit per burn) and spend the credits when they launch. Burned items are gone for good. The launch gate above still applies.
            </p>
            {isAdmin && !passIsGenesis && genesis && (
              <Button size="sm" variant="gold" loading={sending === "pass"} disabled={!!busy && sending !== "pass"} onClick={() => void usePass()}>
                Make {genesis.name} the launch pass
              </Button>
            )}
            {isAdmin && (
              <form
                className="ad-propose"
                onSubmit={(e) => {
                  e.preventDefault();
                  void setCost();
                }}
              >
                <Field label="Burns per launch" error={error} hint={error ? null : `0 to ${max}. Applies to the next launch; credits already earned stay.`}>
                  {(id, d) => (
                    <Input id={id} aria-describedby={d} mono inputMode="numeric" value={raw} onChange={(e) => setRaw(e.target.value)} placeholder={String(pass.cost)} autoComplete="off" invalid={!!error} />
                  )}
                </Field>
                <Button type="submit" variant="ghost" loading={sending === "cost"} disabled={n === null || !!error || (!!busy && sending !== "cost")}>
                  Set cost
                </Button>
              </form>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}

function OpenPanel({ gate, data }: { gate: GateState; data: AdminData | undefined }) {
  const actions = useGateActions();
  const { busy } = useApp();
  const [ack, setAck] = useState(false);
  const [phrase, setPhrase] = useState("");
  const [sending, setSending] = useState(false);
  const times = useBlockTimes(gate.openedAt !== null ? [gate.openedAt] : []);

  if (gate.launchesOpen) {
    const at = gate.openedAt !== null ? fmtTime(times.get(String(gate.openedAt))) : null;
    return (
      <Panel icon="unlock" title="Launchpad is open" className="ad-open-done">
        <div className="panel-b stack">
          <Callout tone="aurora" icon="check">
            Any wallet can create a collection. {gate.openedAt !== null ? <>Opened {at ? `on ${at}` : `at block ${fmtInt(gate.openedAt)}`}.</> : null}
          </Callout>
          <p className="hint">There is no function to close launches again. New collections from other wallets are not marked Official.</p>
        </div>
      </Panel>
    );
  }

  const g = data?.genesis;
  const partnersLive = data ? data.partners.filter((c) => c.sealed).length : 0;
  const checks: { ok: boolean | null; label: ReactNode }[] = [
    {
      // The public part: the team reserve is minted by the house whenever it chooses.
      ok: data ? !!g && g.sealed && publicLeft(g) === 0n : null,
      label: g ? (
        <>
          Genesis public mint sold out · <b className="num">{fmtInt(g.totalMinted - g.reserveMinted)} / {fmtInt(g.maxSupply - g.reserve)}</b>
        </>
      ) : (
        "Genesis public mint sold out"
      ),
    },
    {
      ok: data ? partnersLive > 0 : null,
      label: (
        <>
          Partner drops launched: <b className="num">{data ? fmtInt(partnersLive) : "—"}</b>
        </>
      ),
    },
    {
      ok: data ? data.sales > 0 : null,
      label: (
        <>
          Marketplace sales completed: <b className="num">{data ? fmtInt(data.sales) : "—"}</b>
        </>
      ),
    },
    { ok: !gate.pendingAdmin, label: gate.pendingAdmin ? "Admin handover pending" : "No admin handover pending" },
  ];
  const ready = phrase.trim() === PHRASE && ack;
  const allGood = checks.every((c) => c.ok);

  const open = async () => {
    setSending(true);
    const ok = await actions.openLaunches();
    setSending(false);
    if (ok) {
      setAck(false);
      setPhrase("");
    }
  };

  return (
    <Panel icon="alert" title="Open launchpad to everyone" tone="danger" className="ad-danger">
      <div className="ad-hazard" aria-hidden />
      <div className="panel-b stack loose">
        <div className="ad-warn px-frame" role="note">
          <Icon name="alert" />
          <div>
            <b>This cannot be undone.</b> Once open:
            <ul>
              <li>Any wallet can create a collection.</li>
              <li>The creator allowlist stops being checked and can no longer be edited.</li>
              <li>There is no function to close launches again.</li>
              <li>Only collections created from the admin wallet are marked Official.</li>
            </ul>
          </div>
        </div>

        <div>
          <div className="field-label ad-sub">Readiness</div>
          <ul className="ad-checks">
            {checks.map((c, i) => (
              <li key={i} className={c.ok === null ? "wait" : c.ok ? "ok" : "no"}>
                <span className="m" aria-hidden>
                  {c.ok === null ? <Skeleton w={10} h={10} circle /> : <Icon name={c.ok ? "check" : "clock"} size="sm" />}
                </span>
                <span className="sr-only">{c.ok === null ? "Checking: " : c.ok ? "Done: " : "Not yet: "}</span>
                <span>{c.label}</span>
              </li>
            ))}
          </ul>
          {data && !allGood && <p className="hint warn">Not every item is done. Opening is still possible; we recommend waiting until Genesis mints out.</p>}
        </div>

        <Checkbox checked={ack} onChange={setAck}>
          The Genesis mint is finished and I have reviewed the factory settings.
        </Checkbox>

        <Field label={<>Type <span className="mono ad-phrase">{PHRASE}</span> to confirm</>}>
          {(id, d) => (
            <Input
              id={id}
              aria-describedby={d}
              mono
              value={phrase}
              onChange={(e) => setPhrase(e.target.value)}
              placeholder={PHRASE}
              autoComplete="off"
              spellCheck={false}
            />
          )}
        </Field>

        <Button
          variant="danger"
          size="lg"
          block
          icon={ready ? "unlock" : "lock"}
          loading={sending}
          disabled={!ready || (!!busy && !sending)}
          disabledReason={!ready ? "Tick the box and type the phrase to continue" : undefined}
          onClick={() => void open()}
        >
          Open launchpad
        </Button>
      </div>
    </Panel>
  );
}

/**
 * The admin link for a connected wallet that is neither admin nor pending admin. The
 * treasury hand-off goes to the owner wallet whether or not it gets the admin role, so a
 * wallet that is the proposed (or current) cosigner of the treasury account sees the
 * treasury panel here. Any other wallet gets `fallback` (the app's not-found page).
 */
export function TreasuryOnly({ fallback }: { fallback: ReactNode }) {
  const { chain, version } = useApp();
  const { data, error } = useLoad(
    () =>
      chain
        ? Promise.all([pendingCosignerOf(chain, TREASURY_ACCOUNT), readAccount(chain, TREASURY_ACCOUNT).then((a) => a.cosigner)])
        : null,
    [chain, version],
  );
  if (!chain || error) return <>{fallback}</>;
  if (!data) {
    return (
      <div className="page admin-page ad-narrow">
        <SkeletonRows />
      </div>
    );
  }
  const me = lc(chain.account);
  if (!(data[0] && lc(data[0]) === me) && lc(data[1]) !== me) return <>{fallback}</>;
  return (
    <div className="page admin-page ad-narrow">
      <div className="ad-head">
        <div className="ttl">
          <Kicker tone="gold">Treasury</Kicker>
          <h1 className="h-lg">Treasury hand-off</h1>
          <p className="muted">This wallet was named by the deployment as the cosigner of the treasury account.</p>
        </div>
      </div>
      <TreasuryControl />
      {/* The house cosigner publishes the free-claim root (Pebbles > claim list builder). */}
      <Suspense fallback={<SkeletonRows rows={3} />}>
        <TreasuryPebbles />
      </Suspense>
    </div>
  );
}

function TreasuryPebbles() {
  const { reader, version } = useApp();
  const { data: genesis } = useLoad(() => (reader ? listCollections(reader).then((cols) => cols.find((c) => c.official) ?? null) : null), [reader, version]);
  return <PebblesAdmin genesis={genesis} />;
}

/**
 * Treasury hand-off, owner side: shown when the connected wallet was proposed as the
 * cosigner of the treasury account (the deploy script sends the owner's signed hand-off).
 * Accepting needs only the wallet, not the treasury key.
 */
function TreasuryControl() {
  const { chain, run, busy, version } = useApp();
  const [sending, setSending] = useState(false);
  const { data } = useLoad(
    () =>
      chain
        ? Promise.all([pendingCosignerOf(chain, TREASURY_ACCOUNT), readAccount(chain, TREASURY_ACCOUNT).then((a) => a.cosigner)]).catch(() => null)
        : null,
    [chain, version],
  );
  if (!chain || !data) return null;
  const [pending, cosigner] = data;
  const me = lc(chain.account);
  if (pending && lc(pending) === me) {
    return (
      <Panel icon="vault" title="Treasury control" tone="gold" aside={<Badge tone="soon">Waiting for you</Badge>}>
        <div className="panel-b stack">
          <p className="small">
            The deployment handed the treasury account (PQ #{String(TREASURY_ACCOUNT)}) to this wallet. Accept to become its cosigner. Until you
            do, the deployer wallet <span className="mono">{short(cosigner)}</span> is still the cosigner (it cannot sign for the treasury
            without the treasury key).
          </p>
          <Button
            variant="gold"
            icon="key"
            loading={sending}
            disabled={!!busy && !sending}
            onClick={async () => {
              setSending(true);
              await run("Accept treasury control", (step) => acceptTreasuryControl(chain, step));
              setSending(false);
            }}
          >
            Accept treasury control
          </Button>
          <p className="small muted">
            Accept right after the deployment. Until you do, a recovery of the treasury cannot be cancelled, so keep the recovery code
            offline. After this, import the treasury key file on the Vault page with this wallet to withdraw or sign for the treasury.
          </p>
        </div>
      </Panel>
    );
  }
  if (lc(cosigner) === me) {
    return (
      <Callout tone="aurora" icon="check">
        This wallet is the cosigner of the treasury account (PQ #{String(TREASURY_ACCOUNT)}).
      </Callout>
    );
  }
  return null;
}

function Handover({ gate }: { gate: GateState }) {
  const actions = useGateActions();
  const { busy } = useApp();
  const [raw, setRaw] = useState("");
  const [sending, setSending] = useState<"propose" | "cancel" | "accept" | null>(null);
  const times = useBlockTimes(gate.pendingSince !== null ? [gate.pendingSince] : []);
  const v = validateAddress(raw);
  const self = !!v.addr && lc(v.addr) === lc(gate.admin);
  const error = v.error ?? (self ? "That is the current admin." : null);
  const pending = gate.pendingAdmin;
  const since = gate.pendingSince !== null ? fmtTime(times.get(String(gate.pendingSince))) : null;

  const act = async (kind: "propose" | "cancel" | "accept") => {
    setSending(kind);
    const ok =
      kind === "propose" ? await actions.transferAdmin(v.addr!) : kind === "cancel" ? await actions.cancelAdminTransfer() : await actions.acceptAdmin();
    setSending(null);
    if (ok && kind === "propose") setRaw("");
  };

  return (
    <Panel icon="key" title="Admin handover" tone="gold" aside={pending ? <Badge tone="soon">Pending</Badge> : undefined}>
      <div className="panel-b">
        <ol className="ad-hand">
          <li className={`ad-hstep ${pending ? "done" : "cur"}`}>
            <span className="n" aria-hidden>
              {pending ? <Icon name="check" size="sm" /> : 1}
            </span>
            <div className="stack tight">
              <div className="t">Propose new admin</div>
              {pending ? (
                <div className="d">
                  Proposed <span className="mono">{short(pending)}</span>
                  {gate.pendingSince !== null && <> · {since ?? `block ${fmtInt(gate.pendingSince)}`}</>}
                </div>
              ) : gate.isAdmin ? (
                <form
                  className="ad-propose"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (v.addr && !error) void act("propose");
                  }}
                >
                  <Field label="New admin wallet" error={raw.trim() ? error : null} hint={raw.trim() && !error ? v.hint : "The new wallet has to accept before anything changes."}>
                    {(id, d) => (
                      <Input id={id} aria-describedby={d} mono value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="0x…" spellCheck={false} autoComplete="off" invalid={!!raw.trim() && !!error} />
                    )}
                  </Field>
                  <Button type="submit" variant="gold" loading={sending === "propose"} disabled={!v.addr || !!error || (!!busy && sending !== "propose")}>
                    Propose
                  </Button>
                </form>
              ) : null}
            </div>
          </li>
          <li className={`ad-hstep ${pending ? "wait" : ""}`}>
            <span className="n" aria-hidden>
              2
            </span>
            <div className="stack tight">
              <div className="t">New admin accepts</div>
              <div className="d">
                The proposed wallet connects here and accepts. {gate.isAdmin ? "Until then you stay admin." : "Until then the current admin stays in charge."}
              </div>
              {pending && (
                <div className="ad-pending px-frame">
                  <Icon name="clock" size="sm" />
                  <span className="grow">
                    Waiting for <span className="mono">{short(pending)}</span>
                  </span>
                  {gate.isAdmin && (
                    <Button size="sm" variant="ghost" loading={sending === "cancel"} disabled={!!busy && sending !== "cancel"} onClick={() => void act("cancel")}>
                      Cancel proposal
                    </Button>
                  )}
                </div>
              )}
              {gate.isPendingAdmin && (
                <Button variant="gold" icon="key" loading={sending === "accept"} disabled={!!busy && sending !== "accept"} onClick={() => void act("accept")}>
                  Accept admin role
                </Button>
              )}
            </div>
          </li>
        </ol>
      </div>
    </Panel>
  );
}
