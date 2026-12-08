/**
 * #/pebbles: Qwaddle's points. Season banner (testnet), my Pebbles, referral link, how to
 * earn (from GET /pebbles/config), the leaderboard and a fair-play note. Every block loads on
 * its own and shows a skeleton / retry when the Pebbles API cannot be reached.
 *
 * Wording: on the testnet the top 111 at the cutoff get a free Genesis claim on mainnet. On
 * mainnet Pebbles are only shown, with no promise of any kind.
 */
import { useEffect, useState, type ReactNode } from "react";
import { useApp } from "../state";
import {
  CLAIM_TOP,
  FALLBACK_RULES,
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
import { BigCountdown, useTick } from "../components/MintStages";
import { PebbleIcon } from "../components/Pebble";
import { openTestEth } from "../components/Testnet";
import { Badge, Button, Callout, Icon, Kicker, Qelvin, Skeleton, SkeletonRows, Table, Td, Th, Ticker, short, useLoad, useRefreshOnVisible, type IconName } from "../components/ui";

const PAGE = 100;

export function Pebbles() {
  const { data: config, error: configError } = useLoad(() => getConfig(), []);
  const rules = config?.rules ?? FALLBACK_RULES;
  const endTs = config?.seasons?.[SEASON]?.endTs ?? SEASON_END_FALLBACK;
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

      <SeasonBanner endTs={endTs} />

      <div className="pb-top">
        <MyPebbles rules={rules} />
        <ReferralCard rules={rules} />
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

      <Leaderboard />

      <div className="pb-fair">
        <Callout tone="feet" icon="shield">
          <b>Fair play.</b> Wash trading and sybil farms are excluded and can be banned.
          {IS_TESTNET ? " The team reviews the final list before any free claim is given." : ""} Trades with yourself or between your own wallets earn nothing.
        </Callout>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ season

function SeasonBanner({ endTs }: { endTs: number }) {
  const now = useTick(IS_TESTNET);
  if (!IS_TESTNET) {
    return (
      <div className="pb-season px-frame rise">
        <div className="pb-season-copy">
          <Badge tone="ice">Robinhood Chain</Badge>
          <h2 className="t-brand-md">Your Pebbles on mainnet</h2>
          <p className="muted small">Every vault, mint, listing, trade and launch on Qwaddle earns Pebbles. Your total and rank are below.</p>
        </div>
        <div className="pb-season-q" aria-hidden>
          <Qelvin pose="happy" size={80} />
        </div>
      </div>
    );
  }
  const over = now >= endTs;
  return (
    <div className={`pb-season px-frame is-testnet rise ${over ? "is-over" : ""}`}>
      <div className="pb-season-copy">
        <div className="row tight wrap-row">
          <Badge tone={over ? "neutral" : "live"}>{over ? "Season ended" : "Season live"}</Badge>
          <Badge tone="gold">Testnet season 1</Badge>
        </div>
        <h2 className="t-brand-md">{over ? "The testnet season is over" : `Top ${CLAIM_TOP} at the cutoff get a free Genesis mint on mainnet`}</h2>
        <p className="muted small">
          {over ? (
            <>The team is reviewing the final list. Wallets on it can claim one free Genesis on qwaddle.app from Fri Dec 11, 13:30 UTC.</>
          ) : (
            <>
              Cutoff {fmtUtc(endTs)}. Rank in the top {CLAIM_TOP} by then to claim one free Genesis on mainnet when the mint opens, Fri Dec 11, 13:30 UTC.
              Testnet ETH is free: <button type="button" className="link-btn" onClick={openTestEth}>get test ETH</button>.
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

function useMyWallet(): { data: WalletPebbles | undefined; error: string | null; retry: () => void; wallet: string | null } {
  const { chain } = useApp();
  const tick = useRefreshOnVisible(30_000, 60_000);
  const wallet = chain?.account ?? null;
  const { data, error, retry } = useLoad(() => (wallet ? getWallet(wallet, seasonParam) : null), [wallet, tick]);
  return { data: wallet && data?.wallet === wallet.toLowerCase() ? data : undefined, error, retry, wallet };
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

function MyPebbles({ rules }: { rules: PebblesRules }) {
  const { connectWallet, busy } = useApp();
  const { data, error, retry, wallet } = useMyWallet();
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
    const inZone = IS_TESTNET && data.rank !== null && data.rank <= CLAIM_TOP && !data.banned;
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
            <span className="faint small">{IS_TESTNET ? "Season rank" : "Rank"}</span>
            <b className="num">{data.rank ? `#${fmtPebbles(data.rank)}` : "—"}</b>
            <span className="faint small">{data.ranked ? `of ${fmtPebbles(data.ranked)}` : ""}</span>
          </div>
        </div>
        {inZone && (
          <div className="pb-zone">
            <Badge tone="gold">Genesis claim</Badge>
            <span className="small">You are in the top {CLAIM_TOP}. Hold your spot until the cutoff.</span>
          </div>
        )}
        {IS_TESTNET && !inZone && data.rank !== null && !data.banned && (
          <p className="small faint">Rank {CLAIM_TOP} or better at the cutoff to get a free Genesis claim.</p>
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

function ReferralCard({ rules }: { rules: PebblesRules }) {
  const { data, error, retry, wallet } = useMyWallet();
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

function Leaderboard() {
  const { chain } = useApp();
  const me = chain?.account.toLowerCase() ?? null;
  const [offset, setOffset] = useState(0);
  const tick = useRefreshOnVisible(30_000, 60_000);
  const { data, error, retry } = useLoad(() => getLeaderboard(offset, PAGE), [offset, tick]);
  const { data: mine } = useMyWallet();
  const myRank = mine?.rank ?? null;
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const page = Math.floor(offset / PAGE) + 1;
  const myPage = myRank ? Math.floor((myRank - 1) / PAGE) * PAGE : null;
  return (
    <section className="section pb-board" aria-labelledby="pb-board-h">
      <div className="section-head">
        <div className="ttl">
          <Kicker tone="gold">{IS_TESTNET ? "Testnet season 1" : "All time"}</Kicker>
          <h2 className="h-md" id="pb-board-h">
            Leaderboard
          </h2>
        </div>
        <div className="actions">
          {myPage !== null && myPage !== offset && (
            <Button size="sm" variant="ghost" icon="user" onClick={() => setOffset(myPage)}>
              Jump to my rank
            </Button>
          )}
        </div>
      </div>
      {IS_TESTNET && (
        <p className="small muted pb-board-note">
          <Badge tone="gold">Genesis claim</Badge> Top {CLAIM_TOP} at the cutoff get a free Genesis mint on mainnet.
        </p>
      )}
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
                  const zone = IS_TESTNET && r.rank <= CLAIM_TOP;
                  return (
                    <tr key={r.wallet} className={`${isMe ? "pb-me" : ""} ${zone ? "pb-zone-row" : ""} ${r.rank === CLAIM_TOP ? "pb-cut" : ""}`} aria-current={isMe ? "true" : undefined}>
                      <Td>
                        <span className={`pb-rank ${r.rank <= 3 ? `top top${r.rank}` : ""}`}>#{fmtPebbles(r.rank)}</span>
                      </Td>
                      <Td>
                        <span className="row tight wrap-row">
                          <span className="mono" title={r.wallet}>
                            {short(r.wallet)}
                          </span>
                          {isMe && <Badge tone="ice">You</Badge>}
                          {zone && (
                            <span className="hide-m">
                              <Badge tone="gold">Genesis claim</Badge>
                            </span>
                          )}
                          {zone && (
                            <span className="show-m pb-zone-dot" title="Genesis claim zone" aria-label="Genesis claim zone">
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
