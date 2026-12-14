/**
 * Testnet Home: a compact "Top 10" Pebbles leaderboard card linking to #/pebbles. Re-read every
 * 60 s while the tab is visible. Hidden off the testnet; a friendly line when the board is empty,
 * and nothing at all when the Pebbles API cannot be reached (the Pebbles page shows the error).
 */
import { useApp } from "../state";
import { CLAIM_TOP, IS_TESTNET, fmtPebbles, getLeaderboard, seasonParam } from "../lib/pebbles";
import { useLaunchPhase } from "../lib/launch";
import { Badge, Kicker } from "./Badge";
import { ButtonLink } from "./Button";
import { short, useLoad, useRefreshOnVisible } from "./core";
import { PebbleIcon } from "./Pebble";

export function PebblesTop10() {
  if (!IS_TESTNET) return null;
  return <Top10 />;
}

function Top10() {
  const { chain } = useApp();
  const me = chain?.account.toLowerCase() ?? null;
  const phase = useLaunchPhase();
  const tick = useRefreshOnVisible(30_000, 60_000);
  const { data, error } = useLoad(() => getLeaderboard(0, 10, seasonParam), [tick]);
  if (error && !data) return null;
  return (
    <section className="section" aria-labelledby="hm-pb-top-h">
      <div className="pb-top10 px-frame">
        <div className="pb-top10-h">
          <div className="stack tight">
            <Kicker tone="gold">{phase === "season" ? "Testnet season 1" : "Testnet season 1 · final"}</Kicker>
            <h2 className="h-md" id="hm-pb-top-h">
              <PebbleIcon size={22} /> Pebbles · Top 10
            </h2>
          </div>
          <ButtonLink to="/pebbles" size="sm" variant="secondary" iconRight="right">
            Full leaderboard
          </ButtonLink>
        </div>
        {!data ? (
          <p className="small faint">Loading the leaderboard…</p>
        ) : data.rows.length === 0 ? (
          <p className="small muted">No Pebbles yet. Be the first: open a vault and mint.</p>
        ) : (
          <ol aria-label="Top 10 wallets by Pebbles">
            {data.rows.map((r) => (
              <li key={r.wallet} className={r.wallet === me ? "is-me" : undefined}>
                <span className={`pb-rank ${r.rank <= 3 ? `top top${r.rank}` : ""}`}>#{r.rank}</span>
                <span className="row tight">
                  <span className="mono truncate" title={r.wallet}>
                    {short(r.wallet)}
                  </span>
                  {r.wallet === me && <Badge tone="ice">You</Badge>}
                </span>
                <b className="num row tight">
                  {fmtPebbles(r.pebbles)} <PebbleIcon size={12} />
                </b>
              </li>
            ))}
          </ol>
        )}
        <div className="pb-top10-foot">
          <span className="small muted">
            <Badge tone="gold">GTD mint</Badge> {phase === "season" ? `Top ${CLAIM_TOP} at the cutoff get a guaranteed mint of 2 Genesis on mainnet.` : `The top ${CLAIM_TOP} get a guaranteed mint of 2 Genesis on mainnet, Fri Dec 18, 13:30–14:30 UTC.`}
          </span>
        </div>
      </div>
    </section>
  );
}
