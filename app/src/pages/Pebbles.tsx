/**
 * #/pebbles: Qwaddle's points. Season banner (testnet), the leaderboard (right under it, with
 * a sticky "Your rank" bar and the top-111 cut line), my Pebbles, referral link, how to earn
 * (from GET /pebbles/config) and a fair-play note. Every block loads on
 * its own and shows a skeleton / retry when the Pebbles API cannot be reached.
 *
 * Wording: on the testnet the top 111 at the cutoff get a guaranteed (GTD) mint of 2 Genesis on mainnet. On
 * mainnet Pebbles are only shown, with no promise of any kind.
 *
 * The copy follows the launch phase (lib/launch): season 1 running, closed (cutoff until the
 * mainnet launch: final standings) and live (mainnet launched; the testnet keeps counting
 * all-time Pebbles, with no new season announced).
 */
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { useApp } from "../state";
import {
  CLAIM_TOP,
  FALLBACK_RULES,
  IS_MAINNET,
  IS_TESTNET,
  AWARD_LABEL,
  KIND_LABEL,
  SEASON,
  SEASON_END_FALLBACK,
  fmtPebbles,
  getConfig,
  getLeaderboard,
  getWallet,
  referralLink,
  seasonParam,
  type PebbleKind,
  type PebblesRules,
  type WalletPebbles,
} from "../lib/pebbles";
import { fmtUtc } from "../lib/stages";
import { MAINNET_URL, TESTNET_URL, useLaunchPhase, type LaunchPhase } from "../lib/launch";
import { BigCountdown, useTick } from "../components/MintStages";
import { PebbleIcon } from "../components/Pebble";
import { openTestEth } from "../components/Testnet";
import { Badge, Button, Callout, Icon, Kicker, Qelvin, Skeleton, SkeletonRows, Table, Td, Th, Ticker, short, useLoad, useRefreshOnVisible, type IconName } from "../components/ui";

/** Rows per leaderboard page: the whole top 111 and the cut line fit on the first page. */
const PAGE = 150;

/** Which board the testnet page shows: season 1 (default) or all time (offered after the mainnet launch). */
type View = "season" | "all";

export function Pebbles() {
  const { data: config, error: configError } = useLoad(() => getConfig(), []);
  const rules = config?.rules ?? FALLBACK_RULES;
  const endTs = config?.seasons?.[SEASON]?.endTs ?? SEASON_END_FALLBACK;
  const phase = useLaunchPhase();
  const [pick, setPick] = useState<View>("season");
  // All time is offered on the testnet only once season 1 is over and mainnet is live.
  const view: View = IS_TESTNET && phase === "live" ? pick : "season";
  const season = view === "all" ? "" : seasonParam;
  return (
    <div className="page pb-page">
      <header className="pb-head rise">
        <div className="stack tight">
          <Kicker tone="aurora">Points</Kicker>
          <h1 className="t-brand-lg pb-title">
            <PebbleIcon size={36} /> Pebbles
          </h1>
          <p className="muted body-lg">Penguins gift each other pebbles. On Qwaddle you collect them by opening a vault, minting, trading and launching.</p>
        </div>
      </header>

      <SeasonBanner endTs={endTs} phase={phase} />

      <Leaderboard phase={phase} view={view} setView={setPick} season={season} />

      <div className="pb-top">
        <MyPebbles rules={rules} phase={phase} season={season} />
        <ReferralCard rules={rules} season={season} />
      </div>

      <section className="section" aria-labelledby="pb-earn-h">
        <div className="section-head">
          <div className="ttl">
            <Kicker>Rules</Kicker>
            <h2 className="h-md" id="pb-earn-h">
              How to earn
            </h2>
          </div>
          {configError && !config && <span className="small faint">Showing the default rules: the live rules could not be loaded.</span>}
        </div>
        <EarnCards rules={rules} />
      </section>

      <div className="pb-fair">
        <Callout tone="feet" icon="shield">
          <b>Fair play.</b> Wash trading and sybil farms are excluded and can be banned.
          {IS_TESTNET ? " The team reviews the final list before any guaranteed mint is given." : ""} Trades with yourself or between your own wallets earn nothing.
        </Callout>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ season

function SeasonBanner({ endTs, phase }: { endTs: number; phase: LaunchPhase }) {
  const now = useTick(IS_TESTNET && phase === "season");
  if (!IS_TESTNET) {
    return (
      <div className="pb-season px-frame rise">
        <div className="pb-season-copy">
          <Badge tone="ice">Robinhood Chain</Badge>
          <h2 className="t-brand-md">Your Pebbles on mainnet</h2>
          <p className="muted small">Every vault, mint, listing, trade and launch on Qwaddle earns Pebbles. Your total and rank are below.</p>
          {IS_MAINNET && phase === "season" && (
            <p className="small pb-season-note">Testnet season 1 ends Thu Dec 17, 20:00 UTC; the top {CLAIM_TOP} get a guaranteed mint of 2 Genesis here on Fri 13:30–14:30 UTC (public mint from 14:30 UTC).</p>
          )}
          {IS_MAINNET && phase === "closed" && <p className="small pb-season-note">Testnet winners: your guaranteed mint (2 per wallet) appears in the Genesis mint box Fri 13:30–14:30 UTC. Public mint from 14:30 UTC.</p>}
          {IS_MAINNET && (
            <a className="small pb-season-link" href={TESTNET_URL} target="_blank" rel="noreferrer noopener">
              Practice on the testnet <Icon name="ext" size="sm" />
            </a>
          )}
        </div>
        <div className="pb-season-q" aria-hidden>
          <Qelvin pose="happy" size={80} />
        </div>
      </div>
    );
  }
  const over = phase !== "season" || now >= endTs;
  return (
    <div className={`pb-season px-frame is-testnet rise ${over ? "is-over" : ""}`}>
      <div className="pb-season-copy">
        <div className="row tight wrap-row">
          <Badge tone={over ? "neutral" : "live"}>{over ? "Season ended" : "Season live"}</Badge>
          <Badge tone="gold">Testnet season 1</Badge>
        </div>
        <h2 className="t-brand-md">{!over ? `Top ${CLAIM_TOP} at the cutoff get a guaranteed Genesis mint on mainnet` : phase === "live" ? "Season 1 is over" : "Season 1 is closed"}</h2>
        <p className="muted small">
          {!over ? (
            <>
              Cutoff {fmtUtc(endTs)}. Rank in the top {CLAIM_TOP} by then for a guaranteed mint of 2 Genesis on mainnet, Fri Dec 18, 13:30–14:30 UTC (free mint, 0.00048 ETH platform fee per NFT).
              Testnet ETH is free: <button type="button" className="link-btn" onClick={openTestEth}>get test ETH</button>.
            </>
          ) : phase === "live" ? (
            <>
              Season 1 is over; testnet Pebbles still count all-time, no new season announced. Winners mint their 2 guaranteed Genesis in the Genesis mint box on{" "}
              <a href={MAINNET_URL} target="_blank" rel="noreferrer noopener">
                qwaddle.app
              </a>
              .
            </>
          ) : (
            <>
              The leaderboard below shows the final standings. The team reviews the final list; wallets on it get a guaranteed mint of 2 Genesis on{" "}
              <a href={MAINNET_URL} target="_blank" rel="noreferrer noopener">
                qwaddle.app
              </a>{" "}
              Fri Dec 18, 13:30–14:30 UTC. The public mint opens at 14:30 UTC.
            </>
          )}
        </p>
      </div>
      {!over && (
        <div className="pb-season-clock">
          <BigCountdown label="Season ends" at={endTs} now={now} />
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ my pebbles

function useMyWallet(season: string): { data: WalletPebbles | undefined; error: string | null; retry: () => void; wallet: string | null } {
  const { chain } = useApp();
  const tick = useRefreshOnVisible(30_000, 60_000);
  const wallet = chain?.account ?? null;
  const { data, error, retry } = useLoad(() => (wallet ? getWallet(wallet, season) : null), [wallet, season, tick]);
  const want = season || "all";
  return { data: wallet && data?.wallet === wallet.toLowerCase() && (!data.season || data.season === want) ? data : undefined, error, retry, wallet };
}

const ago = (ts: number) => {
  const s = Math.max(0, Math.floor(Date.now() / 1000) - ts);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
};

function ApiDown({ error, retry }: { error: string; retry: () => void }) {
  return (
    <div className="pb-down">
      <Qelvin pose="sleep" size={80} />
      <p className="small muted">{error}</p>
      <Button size="sm" icon="refresh" onClick={retry}>
        Retry
      </Button>
    </div>
  );
}

function MyPebbles({ rules, phase, season }: { rules: PebblesRules; phase: LaunchPhase; season: string }) {
  const { connectWallet, busy } = useApp();
  const { data, error, retry, wallet } = useMyWallet(season);
  const seasonView = IS_TESTNET && season !== "";
  let body: ReactNode;
  if (!wallet) {
    body = (
      <div className="pb-empty">
        <Qelvin pose="wave" size={80} />
        <p className="muted small">Connect your wallet to see your Pebbles, your rank and your referral link.</p>
        <Button variant="primary" icon="wallet" loading={busy === "Connect wallet"} onClick={() => void connectWallet()}>
          Connect wallet
        </Button>
      </div>
    );
  } else if (!data) {
    body = error ? <ApiDown error={error} retry={retry} /> : <MySkeleton />;
  } else {
    const kinds = (Object.entries(data.breakdown) as [PebbleKind, number][]).filter(([, v]) => v !== 0).sort((a, b) => b[1] - a[1]);
    const max = Math.max(1, ...kinds.map(([, v]) => Math.abs(v)));
    const inZone = seasonView && data.rank !== null && data.rank <= CLAIM_TOP && !data.banned;
    body = (
      <>
        {data.banned && (
          <Callout tone="danger" icon="alert">
            This wallet is excluded from the leaderboard. If you think this is a mistake, contact the team.
          </Callout>
        )}
        <div className="pb-total">
          <div className="pb-total-v">
            <PebbleIcon size={32} />
            <span className="num">
              <Ticker value={data.pebbles} />
            </span>
            <small>Pebbles</small>
          </div>
          <div className="pb-total-r">
            <span className="faint small">{seasonView ? (phase === "season" ? "Season rank" : "Final season rank") : IS_TESTNET ? "All-time rank" : "Rank"}</span>
            <b className="num">{data.rank ? `#${fmtPebbles(data.rank)}` : "—"}</b>
            <span className="faint small">{data.ranked ? `of ${fmtPebbles(data.ranked)}` : ""}</span>
          </div>
        </div>
        {inZone && (
          <div className="pb-zone">
            <Badge tone="gold">GTD mint</Badge>
            <span className="small">
              {phase === "season"
                ? `You are in the top ${CLAIM_TOP}. Hold your spot until the cutoff.`
                : `You finished in the top ${CLAIM_TOP}. After the team's review, your guaranteed mint of 2 shows in the Genesis mint box on qwaddle.app, Fri 13:30–14:30 UTC.`}
            </span>
          </div>
        )}
        {seasonView && phase === "season" && !inZone && data.rank !== null && !data.banned && (
          <p className="small faint">Rank {CLAIM_TOP} or better at the cutoff to get a guaranteed Genesis mint on mainnet.</p>
        )}
        {kinds.length === 0 ? (
          <p className="small muted">
            No Pebbles yet. Open your vault (+{rules.accountOpen}) and mint (+{rules.mintPerItem} each) to get going.
          </p>
        ) : (
          <ul className="pb-break" aria-label="Pebbles by action">
            {kinds.map(([k, v]) => (
              <li key={k}>
                <span className="pb-break-k">{KIND_LABEL[k] ?? k}</span>
                <span className="pb-break-bar" aria-hidden>
                  <i style={{ width: `${Math.max(4, (Math.abs(v) / max) * 100)}%` }} className={v < 0 ? "neg" : ""} />
                </span>
                <b className="num">{v > 0 ? `+${fmtPebbles(v)}` : fmtPebbles(v)}</b>
              </li>
            ))}
          </ul>
        )}
        {data.recent.length > 0 && (
          <div className="pb-recent">
            <span className="kicker plain">Recent</span>
            <ul>
              {data.recent.slice(0, 6).map((a) => (
                <li key={a.ref + a.kind}>
                  <span className="pb-recent-k">{AWARD_LABEL[a.kind] ?? a.kind}</span>
                  <span className="faint small">{ago(a.ts)}</span>
                  <b className={`num ${a.points < 0 ? "err" : "ok"}`}>{a.points > 0 ? `+${a.points}` : a.points}</b>
                </li>
              ))}
            </ul>
          </div>
        )}
      </>
    );
  }
  return (
    <section className="panel pb-mine rise" aria-labelledby="pb-mine-h">
      <div className="panel-h">
        <PebbleIcon size={20} />
        <h2 id="pb-mine-h">My Pebbles</h2>
        {data && <span className="pb-mine-addr mono faint small">{short(data.wallet)}</span>}
      </div>
      <div className="panel-b stack">{body}</div>
    </section>
  );
}

function MySkeleton() {
  return (
    <div className="stack" aria-hidden>
      <Skeleton w="50%" h={40} />
      <Skeleton w="80%" />
      <Skeleton w="70%" />
      <Skeleton w="60%" />
    </div>
  );
}

// ------------------------------------------------------------------ referral

function ReferralCard({ rules, season }: { rules: PebblesRules; season: string }) {
  const { data, error, retry, wallet } = useMyWallet(season);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(t);
  }, [copied]);
  const link = data ? referralLink(data.referralCode) : null;
  const paid = data ? Math.round((data.breakdown.referral ?? 0) / Math.max(1, rules.referrer)) : 0;
  return (
    <section className="panel pb-ref-card rise" style={{ ["--i" as string]: 1 }} aria-labelledby="pb-ref-h">
      <div className="panel-h">
        <Icon name="users" />
        <h2 id="pb-ref-h">Bring friends</h2>
      </div>
      <div className="panel-b stack">
        <p className="small muted">
          Share your link. A friend who joins with it gets +{rules.referred}, and you get +{rules.referrer} once they open a vault and mint or trade (for your first{" "}
          {rules.referralsPaidPerReferrer} friends).
        </p>
        {!wallet ? (
          <p className="small faint">Connect your wallet to get your link.</p>
        ) : !data ? (
          error ? (
            <ApiDown error={error} retry={retry} />
          ) : (
            <Skeleton h={40} />
          )
        ) : (
          <>
            <div className="pb-link">
              <code className="mono small truncate grow" title={link ?? ""}>
                {link}
              </code>
              <Button
                size="sm"
                variant="primary"
                icon={copied ? "check" : "copy"}
                onClick={() => {
                  if (link) void navigator.clipboard?.writeText(link).then(() => setCopied(true), () => undefined);
                }}
              >
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            <div className="pb-ref-stats">
              <div>
                <b className="num">{fmtPebbles(paid)}</b>
                <span className="faint small">friends counted</span>
              </div>
              <div>
                <b className="num">{fmtPebbles(data.breakdown.referral ?? 0)}</b>
                <span className="faint small">Pebbles from friends</span>
              </div>
              <div>
                <b className="mono">{data.referralCode}</b>
                <span className="faint small">your code</span>
              </div>
            </div>
            {data.openedAt === null && <p className="small faint">Your code starts working once you open your vault on this network.</p>}
            <p className="hint">Friends link a referrer before opening their vault or within 24 h after. Friends who have not minted or traded yet are not counted.</p>
          </>
        )}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ how to earn

interface EarnCard {
  icon: IconName;
  title: string;
  pts: string;
  note: string;
}

function earnCards(r: PebblesRules): EarnCard[] {
  const minEth = Number(BigInt(r.tradeMinPriceWei)) / 1e18;
  return [
    { icon: "vault", title: "Open your vault", pts: `+${r.accountOpen}`, note: "Once per wallet, when your post-quantum vault account opens." },
    { icon: "sparkle", title: "Mint", pts: `+${r.mintPerItem} each`, note: `Any collection, any price. Up to ${r.mintItemsPerDay} items a day count.` },
    { icon: "tag", title: "List an item", pts: `+${r.listPerListing}`, note: `Up to ${r.listingsPerDay} listings a day count.` },
    {
      icon: "swap",
      title: "Buy or sell",
      pts: `+${r.buy} each side`,
      note: `Sales from ${minEth} ETH. ${r.tradesPerPairPerDay} earning trades per wallet pair a day, ${r.tradePebblesPerDay} trade Pebbles a day max. Trading with yourself earns nothing.`,
    },
    { icon: "layers", title: "Launch a collection", pts: `+${r.launch}`, note: `Your first ${r.launchesCounted} launches count.` },
    { icon: "users", title: "Your collection minted", pts: `+${r.creatorMintPerItem} each`, note: `When other wallets mint your collection, up to ${r.creatorMintMaxPerCollection} Pebbles per collection.` },
    { icon: "bolt", title: "Burn for a launch credit", pts: `+${r.burnForCredit}`, note: "Each Genesis you burn from your vault earns one launch credit; 10 credits launch a collection." },
    {
      icon: "send",
      title: "Bring friends",
      pts: `+${r.referrer} / +${r.referred}`,
      note: `You get +${r.referrer}, your friend +${r.referred}, once they open a vault and mint or trade. Paid for your first ${r.referralsPaidPerReferrer} friends.`,
    },
  ];
}

function EarnCards({ rules }: { rules: PebblesRules }) {
  return (
    <ul className="pb-earn">
      {earnCards(rules).map((c, i) => (
        <li key={c.title} className="pb-earn-card px-frame rise" style={{ ["--i" as string]: i }}>
          <span className="pb-earn-ic">
            <Icon name={c.icon} />
          </span>
          <div className="stack tight grow">
            <div className="row between top">
              <b className="pb-earn-t">{c.title}</b>
              <span className="pb-earn-p num">{c.pts}</span>
            </div>
            <span className="small muted">{c.note}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

// ------------------------------------------------------------------ leaderboard

/** Rank moves seen between two refreshes of the same page: wallet -> "up" | "down". */
type Moves = Map<string, "up" | "down">;

/**
 * Compares each refresh of a leaderboard page with the one before (same season and page) and
 * returns the wallets whose rank changed, for a short highlight. Cleared after 2.5 s.
 */
function useRankMoves(rows: { wallet: string; rank: number }[] | undefined, key: string): Moves {
  const prev = useRef<{ key: string; ranks: Map<string, number> } | null>(null);
  const [moves, setMoves] = useState<Moves>(new Map());
  useEffect(() => {
    if (!rows) return;
    const ranks = new Map(rows.map((r) => [r.wallet, r.rank]));
    const before = prev.current;
    prev.current = { key, ranks };
    if (!before || before.key !== key) return;
    const m: Moves = new Map();
    for (const [w, r] of ranks) {
      const old = before.ranks.get(w);
      if (old !== undefined && old !== r) m.set(w, r < old ? "up" : "down");
    }
    if (m.size === 0) return;
    setMoves(m);
    const t = window.setTimeout(() => setMoves(new Map()), 2500);
    return () => window.clearTimeout(t);
  }, [rows, key]);
  return moves;
}

/**
 * The connected wallet's standing, kept in view while the board scrolls:
 * "#37 · 1,240 Pebbles · in the top 111 ✓" or "#140 · 312 Pebbles · 58 to reach #111".
 */
function MyRankBar({ mine, seasonView, phase, cutPebbles, onJump }: { mine: WalletPebbles; seasonView: boolean; phase: LaunchPhase; cutPebbles: number | null; onJump: (() => void) | null }) {
  const rank = mine.rank;
  const inTop = seasonView && rank !== null && rank <= CLAIM_TOP && !mine.banned;
  let note: ReactNode = null;
  if (mine.banned) note = <span className="pb-myrank-note err">excluded from the leaderboard</span>;
  else if (rank === null) note = <span className="pb-myrank-note">not ranked yet: open a vault and mint to get on the board</span>;
  else if (inTop)
    note = (
      <span className="pb-myrank-note ok">
        {phase === "season" ? `in the top ${CLAIM_TOP}` : `finished in the top ${CLAIM_TOP}`} <span aria-hidden>✓</span>
      </span>
    );
  else if (seasonView && phase === "season" && cutPebbles !== null)
    note = (
      <span className="pb-myrank-note">
        <b className="num">{fmtPebbles(Math.max(1, cutPebbles - mine.pebbles + 1))}</b> to reach #{CLAIM_TOP}
      </span>
    );
  else if (seasonView) note = <span className="pb-myrank-note">outside the top {CLAIM_TOP}</span>;
  return (
    <div className={`pb-myrank px-frame ${inTop ? "is-in" : ""}`} role="status" aria-label="Your rank">
      <span className="pb-myrank-k">Your rank</span>
      <span className="pb-myrank-v">
        <b className="num">{rank !== null ? `#${fmtPebbles(rank)}` : "—"}</b>
        <span className="faint" aria-hidden>
          ·
        </span>
        <span className="row tight">
          <b className="num">{fmtPebbles(mine.pebbles)}</b> Pebbles
        </span>
        {note && (
          <>
            <span className="faint" aria-hidden>
              ·
            </span>
            {note}
          </>
        )}
      </span>
      {onJump && (
        <Button size="sm" variant="ghost" icon="user" onClick={onJump}>
          Show me
        </Button>
      )}
    </div>
  );
}

function Leaderboard({ phase, view, setView, season }: { phase: LaunchPhase; view: View; setView: (v: View) => void; season: string }) {
  const { chain } = useApp();
  const me = chain?.account.toLowerCase() ?? null;
  const [offset, setOffset] = useState(0);
  useEffect(() => setOffset(0), [season]);
  // Re-read every 60 s while the tab is visible (and on return after 30 s away).
  const tick = useRefreshOnVisible(30_000, 60_000);
  const { data, error, retry } = useLoad(() => getLeaderboard(offset, PAGE, season), [offset, season, tick]);
  const { data: mine } = useMyWallet(season);
  const seasonView = IS_TESTNET && season !== "";
  const myRank = mine?.rank ?? null;
  // Pebbles of rank #111, for "n to reach #111": from this page when it holds that row.
  const cutRow = data?.rows.find((r) => r.rank === CLAIM_TOP);
  const needCut = seasonView && phase === "season" && !!mine && myRank !== null && myRank > CLAIM_TOP && !cutRow;
  const { data: cutPage } = useLoad(() => (needCut ? getLeaderboard(CLAIM_TOP - 1, 1, season) : null), [needCut, season, tick]);
  const cutPebbles = cutRow?.pebbles ?? cutPage?.rows[0]?.pebbles ?? null;
  const moves = useRankMoves(data?.rows, `${season}:${offset}`);
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const page = Math.floor(offset / PAGE) + 1;
  const myPage = myRank ? Math.floor((myRank - 1) / PAGE) * PAGE : null;
  const [jumpTo, setJumpTo] = useState(false);
  useEffect(() => {
    if (!jumpTo || !data || myPage !== offset) return;
    setJumpTo(false);
    document.querySelector(".pb-board tr.pb-me")?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [jumpTo, data, myPage, offset]);
  const jump = myPage !== null ? () => (setOffset(myPage), setJumpTo(true)) : null;
  return (
    <section className="section pb-board" aria-labelledby="pb-board-h">
      <div className="section-head">
        <div className="ttl">
          <Kicker tone="gold">{!seasonView ? (IS_TESTNET ? "Testnet · all time" : "All time") : phase === "season" ? "Testnet season 1" : "Testnet season 1 · final"}</Kicker>
          <h2 className="h-md" id="pb-board-h">
            Leaderboard
          </h2>
        </div>
        <div className="actions">
          {IS_TESTNET && phase === "live" && (
            <div className="pb-view" role="group" aria-label="Leaderboard">
              <button type="button" className={`btn sm ${view === "season" ? "secondary" : "ghost"}`} aria-pressed={view === "season"} onClick={() => setView("season")}>
                Season 1 final
              </button>
              <button type="button" className={`btn sm ${view === "all" ? "secondary" : "ghost"}`} aria-pressed={view === "all"} onClick={() => setView("all")}>
                All time
              </button>
            </div>
          )}
        </div>
      </div>
      {seasonView && (
        <p className="small muted pb-board-note">
          <Badge tone="gold">GTD mint</Badge>{" "}
          {phase === "season"
            ? `Top ${CLAIM_TOP} at the cutoff get a guaranteed mint of 2 Genesis on mainnet (Fri Dec 18, 13:30–14:30 UTC).`
            : `Final standings at the cutoff. The top ${CLAIM_TOP}, after the team's review, get a guaranteed mint of 2 Genesis on mainnet (Fri Dec 18, 13:30–14:30 UTC).`}
        </p>
      )}
      {IS_TESTNET && !seasonView && <p className="small muted pb-board-note">All-time testnet Pebbles, including activity after the season 1 cutoff. No new season has been announced.</p>}
      {mine && <MyRankBar mine={mine} seasonView={seasonView} phase={phase} cutPebbles={cutPebbles} onJump={jump} />}
      <div className="panel pb-board-panel">
        {!data ? (
          error ? (
            <ApiDown error={error} retry={retry} />
          ) : (
            <div className="panel-b">
              <SkeletonRows rows={8} />
            </div>
          )
        ) : data.rows.length === 0 ? (
          <div className="pb-empty">
            <Qelvin pose="think" size={80} />
            <p className="muted small">No Pebbles yet. Be the first: open a vault and mint.</p>
          </div>
        ) : (
          <>
            <Table compact caption="Pebbles leaderboard">
              <thead>
                <tr>
                  <Th>Rank</Th>
                  <Th>Wallet</Th>
                  <Th num>Pebbles</Th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => {
                  const isMe = r.wallet === me;
                  const zone = seasonView && r.rank <= CLAIM_TOP;
                  const move = moves.get(r.wallet);
                  const cutAfter = seasonView && r.rank === CLAIM_TOP;
                  return (
                    <Fragment key={r.wallet}>
                      <tr className={`${isMe ? "pb-me" : ""} ${zone ? "pb-zone-row" : ""} ${move ? `pb-move pb-move-${move}` : ""}`} aria-current={isMe ? "true" : undefined}>
                        <Td>
                          <span className={`pb-rank ${r.rank <= 3 ? `top top${r.rank}` : ""}`}>#{fmtPebbles(r.rank)}</span>
                          {move && (
                            <span className={`pb-arrow ${move}`} aria-label={move === "up" ? "moved up" : "moved down"}>
                              {move === "up" ? "▲" : "▼"}
                            </span>
                          )}
                        </Td>
                        <Td>
                          <span className="row tight wrap-row">
                            <span className="mono" title={r.wallet}>
                              {short(r.wallet)}
                            </span>
                            {isMe && <Badge tone="ice">You</Badge>}
                            {zone && (
                              <span className="hide-m">
                                <Badge tone="gold">GTD mint</Badge>
                              </span>
                            )}
                            {zone && (
                              <span className="show-m pb-zone-dot" title="GTD mint" aria-label="GTD mint">
                                ★
                              </span>
                            )}
                          </span>
                        </Td>
                        <Td num>
                          <span className="row tight pb-pts">
                            <b className="num">{fmtPebbles(r.pebbles)}</b>
                            <PebbleIcon size={14} />
                          </span>
                        </Td>
                      </tr>
                      {cutAfter && (
                        <tr className="pb-cutline" aria-label={`Top ${CLAIM_TOP} line: ranks 1 to ${CLAIM_TOP} get the guaranteed mint`}>
                          <td colSpan={3}>
                            <span className="pb-cutline-l">
                              <span className="pb-cutline-t">Top {CLAIM_TOP} · GTD mint</span>
                            </span>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </Table>
            <div className="pb-pager">
              <span className="small faint">
                {fmtPebbles(offset + 1)}–{fmtPebbles(offset + data.rows.length)} of {fmtPebbles(total)} wallets
              </span>
              <div className="row tight">
                <Button size="sm" variant="ghost" icon="left" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
                  Prev
                </Button>
                <span className="small num">
                  {page} / {pages}
                </span>
                <Button size="sm" variant="ghost" iconRight="right" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
