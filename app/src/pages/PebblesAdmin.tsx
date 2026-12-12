/**
 * Admin > Pebbles (lazy chunk of #/admin). Talks to /pebbles/admin/* with a token from an
 * admin-wallet signature (kept in memory only: a reload signs in again).
 *
 * - wallets table: search, sort, breakdown, ban / unban, manual adjust (each with a reason)
 * - WL applications (components/WlAdmin.tsx): review the Genesis WL campaign, sync approved
 *   wallets to the claims list "wl"
 * - event winners list editor (label "event" by default)
 * - claim list builder: top N of season testnet1 (default: top 111 + the "wl" list) -> counts,
 *   root, the claims JSON for app/public/claims/<chainId>-<genesis>.json, and
 *   setClaims(root, 13:30 UTC, 14:30 UTC) on Genesis from the house account's cosigner (enabled
 *   for that wallet only, after a confirm). Older collections without a free-mint window
 *   (testnet v6) get setClaimRoot(root) instead.
 * - CSV export
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { getAddress, isAddress, type Address, type Hex } from "viem";
import { useApp } from "../state";
import {
  APP_CHAIN,
  CLAIM_TOP,
  KIND_LABEL,
  PebblesError,
  SEASON,
  TESTNET_CHAIN,
  adminApi,
  adminLogin,
  adminMessage,
  download,
  fmtPebbles,
  getConfig,
  type AdminWalletRow,
  type ClaimSnapshot,
  type PebbleKind,
} from "../lib/pebbles";
import { badProofs, readClaimRoot, ZERO_ROOT } from "../lib/claims";
import { readAccount, setClaimRootLegacy, setClaims } from "../lib/session";
import { MAINNET_FREE_MINT_AT, MAINNET_PUBLIC_AT } from "../lib/launch";
import { fmtUtc, fmtUtcRange, nowSec } from "../lib/stages";
import type { Collection } from "../lib/market";
import { PebbleIcon } from "../components/Pebble";
import WlAdmin from "../components/WlAdmin";
import type { WlStatus } from "../lib/wl";
import {
  Badge,
  Button,
  Callout,
  Checkbox,
  CopyAddress,
  Field,
  Input,
  KeyValues,
  Modal,
  Select,
  SkeletonRows,
  Table,
  Tabs,
  Td,
  Textarea,
  Th,
  fmtInt,
  short,
  useLoad,
} from "../components/ui";

const lc = (a: string) => a.toLowerCase();
const errText = (e: unknown) => (e instanceof PebblesError ? (e.status === 401 ? "Signed out: the admin token expired or is not valid. Sign in again." : e.message) : e instanceof Error ? e.message : String(e));

/** Genesis team reserve: the free-mint claims come out of it, the team mints whatever they leave. */
const GENESIS_RESERVE = 333;
/** Of the reserve: the event budget the Genesis WL is paid from (the other 111 + 111 are team and testnet winners). */
const EVENT_BUDGET = 111;

type AdminTab = "wallets" | "wl" | "lists";

interface Session {
  token: string;
  admin: string;
  expiresAt: number;
}

export default function PebblesAdmin({ genesis }: { genesis: Collection | null | undefined }) {
  const { chain } = useApp();
  const [sess, setSess] = useState<Session | null>(null);
  const [signing, setSigning] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { data: config } = useLoad(() => getConfig(), []);
  const seasonChain = config?.seasons?.[SEASON]?.chainId ?? TESTNET_CHAIN;
  const api = useMemo(() => (sess ? adminApi(sess.token) : null), [sess]);
  const [tab, setTab] = useState<AdminTab>("wallets");
  const [wlCounts, setWlCounts] = useState<Record<WlStatus, number> | null>(null);
  // Bumped after a WL sync so the list editor and claim builder read the lists again.
  const [listsNonce, setListsNonce] = useState(0);
  const signOut = useCallback(() => setSess(null), []);
  const bumpLists = useCallback(() => setListsNonce((n) => n + 1), []);

  // The token lives in memory only; drop it when it expires or the wallet changes.
  useEffect(() => {
    if (!sess) return;
    const t = window.setTimeout(() => setSess(null), Math.max(0, sess.expiresAt * 1000 - Date.now()));
    return () => window.clearTimeout(t);
  }, [sess]);
  useEffect(() => {
    if (sess && chain && lc(chain.account) !== lc(sess.admin)) setSess(null);
  }, [chain, sess]);

  const signIn = async () => {
    if (!chain) return;
    setSigning(true);
    setErr(null);
    try {
      const message = adminMessage();
      const signature = await chain.walletClient.signMessage({ account: chain.account, message });
      const r = await adminLogin(message, signature);
      setSess({ token: r.token, admin: r.admin, expiresAt: r.expiresAt });
    } catch (e) {
      const declined = (e as { code?: number }).code === 4001 || /reject|denied|declined/i.test(String((e as Error)?.message ?? ""));
      setErr(declined ? "You declined the signature." : e instanceof PebblesError && e.status === 401 ? `Sign-in refused: ${e.message}. Use a wallet listed in ADMIN_WALLETS and check your clock.` : errText(e));
    } finally {
      setSigning(false);
    }
  };

  return (
    <section id="ad-pebbles" tabIndex={-1} className="panel ad-panel ad-anchor pba" aria-labelledby="ad-h-pebbles">
      <div className="panel-h">
        <PebbleIcon size={20} className="ad-panel-ic" />
        <h2 id="ad-h-pebbles">Pebbles</h2>
        <div className="ad-panel-aside row tight">
          {sess ? (
            <>
              <Badge tone="pq">Signed in</Badge>
              <span className="mono small faint hide-m">{short(sess.admin)}</span>
              <Button size="sm" variant="ghost" icon="logout" onClick={() => setSess(null)}>
                Sign out
              </Button>
            </>
          ) : (
            <Badge>Signed out</Badge>
          )}
        </div>
      </div>
      {!sess || !api ? (
        <div className="panel-b stack">
          <p className="small muted">
            Sign a login message with an admin wallet (listed in the gateway's ADMIN_WALLETS). No transaction, no gas. The session token is kept in this tab's memory for 30 minutes and never stored.
          </p>
          {err && (
            <Callout tone="danger" icon="alert">
              {err}
            </Callout>
          )}
          <div>
            <Button variant="gold" icon="key" loading={signing} disabled={!chain} onClick={() => void signIn()}>
              Sign in with admin wallet
            </Button>
          </div>
        </div>
      ) : (
        <div className="panel-b stack loose">
          <Tabs
            items={[
              { id: "wallets", label: "Wallets" },
              { id: "wl", label: "WL applications", count: wlCounts ? `${fmtInt(wlCounts.pending)} pending` : undefined },
              { id: "lists", label: "Lists & claim list" },
            ]}
            value={tab}
            onChange={setTab}
            label="Pebbles admin sections"
            idPrefix="pba"
          />
          {/* Every section stays mounted (hidden) so a built snapshot or a half-done review survives a tab switch. */}
          <div id="pba-panel-wallets" role="tabpanel" aria-labelledby="pba-tab-wallets" hidden={tab !== "wallets"}>
            <WalletsTable api={api} chains={config?.chains ?? [{ chainId: APP_CHAIN, name: String(APP_CHAIN) }]} seasonChain={seasonChain} onAuthError={signOut} />
          </div>
          <div id="pba-panel-wl" role="tabpanel" aria-labelledby="pba-tab-wl" hidden={tab !== "wl"}>
            <WlAdmin token={sess.token} onAuthError={signOut} onSynced={bumpLists} onCounts={setWlCounts} />
          </div>
          <div id="pba-panel-lists" role="tabpanel" aria-labelledby="pba-tab-lists" hidden={tab !== "lists"} className="stack loose">
            <WinnersEditor api={api} chainId={seasonChain} nonce={listsNonce} />
            <hr />
            <ClaimBuilder api={api} genesis={genesis} seasonChain={seasonChain} nonce={listsNonce} />
          </div>
        </div>
      )}
    </section>
  );
}

type Api = ReturnType<typeof adminApi>;

// ------------------------------------------------------------------ wallets

function WalletsTable({ api, chains, seasonChain, onAuthError }: { api: Api; chains: { chainId: number; name: string }[]; seasonChain: number; onAuthError: () => void }) {
  const [chainId, setChainId] = useState(seasonChain);
  const [season, setSeason] = useState<string>(SEASON);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [banned, setBanned] = useState<"include" | "exclude" | "only">("include");
  const [sort, setSort] = useState<"desc" | "asc">("desc");
  const [offset, setOffset] = useState(0);
  const [nonce, setNonce] = useState(0);
  const [ban, setBan] = useState<AdminWalletRow | null>(null);
  const [adjust, setAdjust] = useState<AdminWalletRow | null>(null);
  const [exporting, setExporting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const limit = 50;
  const effSeason = chainId === seasonChain ? season : "";
  useEffect(() => setOffset(0), [chainId, effSeason, query, banned]);
  useEffect(() => {
    const t = window.setTimeout(() => setQuery(q.trim().toLowerCase()), 300);
    return () => window.clearTimeout(t);
  }, [q]);
  const badQuery = query !== "" && !/^(0x)?[0-9a-f]{1,40}$/.test(query);
  const { data, error, retry } = useLoad(
    () => (badQuery ? null : api.wallets({ chain: chainId, season: effSeason, q: query || undefined, banned, limit, offset })),
    [api, chainId, effSeason, query, banned, offset, nonce, badQuery],
    { maxRetries: 1 },
  );
  useEffect(() => {
    if (error && /admin token/i.test(error)) onAuthError();
  }, [error, onAuthError]);
  const rows = useMemo(() => {
    const r = [...(data?.rows ?? [])];
    return sort === "desc" ? r : r.reverse();
  }, [data, sort]);

  const unban = async (w: string) => {
    if (!window.confirm(`Unban ${w}?`)) return;
    try {
      await api.unban(w);
      setNote(`Unbanned ${short(w)}.`);
      setNonce((n) => n + 1);
    } catch (e) {
      setNote(errText(e));
    }
  };

  return (
    <div className="stack">
      <div className="row between wrap-row">
        <h3 className="h-sm">Wallets</h3>
        <Button
          size="sm"
          icon="download"
          loading={exporting}
          onClick={async () => {
            setExporting(true);
            try {
              download(`pebbles-${chainId}-${effSeason || "all"}.csv`, await api.exportCsv(chainId, effSeason), "text/csv");
            } catch (e) {
              setNote(errText(e));
            } finally {
              setExporting(false);
            }
          }}
        >
          Export CSV
        </Button>
      </div>
      <div className="pba-filters">
        <Input icon="search" mono placeholder="Search by (part of) address" value={q} onChange={(e) => setQ(e.target.value)} invalid={badQuery} aria-label="Search wallets" />
        <Select size="sm" aria-label="Chain" value={String(chainId)} onChange={(v) => setChainId(Number(v))} options={chains.map((c) => ({ value: String(c.chainId), label: `${c.name} (${c.chainId})` }))} />
        {chainId === seasonChain && (
          <Select size="sm" aria-label="Season" value={season} onChange={setSeason} options={[{ value: SEASON, label: "Season testnet1" }, { value: "", label: "All time" }]} />
        )}
        <Select size="sm" aria-label="Banned" value={banned} onChange={setBanned} options={[{ value: "include", label: "All wallets" }, { value: "exclude", label: "Not banned" }, { value: "only", label: "Banned only" }]} />
        <Select size="sm" aria-label="Sort" value={sort} onChange={setSort} options={[{ value: "desc", label: "Most Pebbles first" }, { value: "asc", label: "Fewest first (this page)" }]} />
      </div>
      {note && <p className="small muted" role="status">{note}</p>}
      {!data ? (
        error ? (
          <Callout tone="danger" icon="alert">
            {error}{" "}
            <Button size="sm" variant="ghost" icon="refresh" onClick={retry}>
              Retry
            </Button>
          </Callout>
        ) : (
          <SkeletonRows rows={5} />
        )
      ) : rows.length === 0 ? (
        <p className="small muted">No wallets match.</p>
      ) : (
        <>
          <Table compact caption="Pebbles wallets">
            <thead>
              <tr>
                <Th>Rank</Th>
                <Th>Wallet</Th>
                <Th num>Pebbles</Th>
                <Th hideM>Breakdown</Th>
                <Th num>Actions</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.wallet} className={r.banned ? "pba-banned" : ""}>
                  <Td>{r.rank ? `#${r.rank}` : "—"}</Td>
                  <Td>
                    <span className="row tight">
                      <CopyAddress address={r.wallet} />
                      {r.banned && <Badge tone="danger">Banned</Badge>}
                      {chainId === seasonChain && effSeason === SEASON && r.rank !== null && r.rank <= CLAIM_TOP && !r.banned && <Badge tone="gold">Top {CLAIM_TOP}</Badge>}
                    </span>
                  </Td>
                  <Td num>
                    <b className="num">{fmtPebbles(r.pebbles)}</b>
                  </Td>
                  <Td hideM>
                    <span className="pba-bd">
                      {(Object.entries(r.breakdown) as [PebbleKind, number][])
                        .filter(([, v]) => v)
                        .map(([k, v]) => (
                          <span key={k} className="pba-bd-i" title={KIND_LABEL[k]}>
                            {k} <b className="num">{v > 0 ? `+${v}` : v}</b>
                          </span>
                        ))}
                    </span>
                  </Td>
                  <Td num>
                    <span className="row tight end">
                      <Button size="sm" variant="ghost" onClick={() => setAdjust(r)}>
                        Adjust
                      </Button>
                      {r.banned ? (
                        <Button size="sm" variant="ghost" onClick={() => void unban(r.wallet)}>
                          Unban
                        </Button>
                      ) : (
                        <Button size="sm" variant="danger-ghost" onClick={() => setBan(r)}>
                          Ban
                        </Button>
                      )}
                    </span>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <div className="pb-pager">
            <span className="small faint">
              {fmtInt(offset + 1)}–{fmtInt(offset + rows.length)} of {fmtInt(data.total)}
            </span>
            <div className="row tight">
              <Button size="sm" variant="ghost" icon="left" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))}>
                Prev
              </Button>
              <Button size="sm" variant="ghost" iconRight="right" disabled={offset + limit >= data.total} onClick={() => setOffset(offset + limit)}>
                Next
              </Button>
            </div>
          </div>
        </>
      )}
      <BanModal row={ban} api={api} onClose={(changed) => { setBan(null); if (changed) setNonce((n) => n + 1); }} />
      <AdjustModal row={adjust} api={api} chainId={chainId} canSeason={chainId === seasonChain} onClose={(changed) => { setAdjust(null); if (changed) setNonce((n) => n + 1); }} />
    </div>
  );
}

function BanModal({ row, api, onClose }: { row: AdminWalletRow | null; api: Api; onClose: (changed: boolean) => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setReason("");
    setErr(null);
  }, [row]);
  const ok = reason.trim().length >= 1 && reason.trim().length <= 200;
  return (
    <Modal
      open={!!row}
      onClose={() => onClose(false)}
      title="Ban wallet"
      description={row ? `Bans apply on every chain: ${row.wallet} leaves the leaderboard, CSV and claim lists. Its ledger rows stay.` : undefined}
      footer={
        <>
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button
            variant="danger"
            loading={busy}
            disabled={!ok}
            onClick={async () => {
              if (!row) return;
              setBusy(true);
              try {
                await api.ban(row.wallet, reason.trim());
                onClose(true);
              } catch (e) {
                setErr(errText(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            Ban
          </Button>
        </>
      }
    >
      <Field label="Reason (shown in the audit log)" error={err}>
        {(id, d) => <Input id={id} aria-describedby={d} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Wash trading between own wallets" data-autofocus />}
      </Field>
    </Modal>
  );
}

function AdjustModal({ row, api, chainId, canSeason, onClose }: { row: AdminWalletRow | null; api: Api; chainId: number; canSeason: boolean; onClose: (changed: boolean) => void }) {
  const [raw, setRaw] = useState("");
  const [reason, setReason] = useState("");
  const [inSeason, setInSeason] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setRaw("");
    setReason("");
    setErr(null);
  }, [row]);
  const pts = /^[+-]?\d{1,7}$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
  const ptsErr = raw.trim() && (!Number.isSafeInteger(pts) || pts === 0 || Math.abs(pts) > 1_000_000) ? "A non-zero whole number up to ±1,000,000." : null;
  const ok = !ptsErr && raw.trim() !== "" && reason.trim().length >= 1;
  return (
    <Modal
      open={!!row}
      onClose={() => onClose(false)}
      title="Adjust Pebbles"
      description={row ? `${row.wallet} · ${fmtPebbles(row.pebbles)} Pebbles now` : undefined}
      footer={
        <>
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button
            variant="gold"
            loading={busy}
            disabled={!ok}
            onClick={async () => {
              if (!row) return;
              setBusy(true);
              try {
                await api.adjust(chainId, row.wallet, pts, reason.trim(), canSeason && inSeason);
                onClose(true);
              } catch (e) {
                setErr(errText(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            Apply {Number.isFinite(pts) && pts ? (pts > 0 ? `+${pts}` : pts) : ""}
          </Button>
        </>
      }
    >
      <div className="stack">
        <Field label="Points (negative to remove)" error={ptsErr}>
          {(id, d) => <Input id={id} aria-describedby={d} mono inputMode="numeric" value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="+50 or -20" data-autofocus invalid={!!ptsErr} />}
        </Field>
        <Field label="Reason" error={err}>
          {(id, d) => <Input id={id} aria-describedby={d} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Community event winner" />}
        </Field>
        {canSeason && (
          <Checkbox checked={inSeason} onChange={setInSeason}>
            Count it in season testnet1 (even after the cutoff)
          </Checkbox>
        )}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ event winners

/** Every 0x address in pasted text (one per line, commas, CSV...), checked and deduplicated. */
function parseAddresses(text: string): { ok: string[]; bad: string[]; dupes: number } {
  const tokens = text.split(/[\s,;]+/).map((t) => t.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
  const seen = new Set<string>();
  const ok: string[] = [];
  const bad: string[] = [];
  let dupes = 0;
  for (const t of tokens) {
    if (!/^0x/i.test(t)) continue;
    if (!isAddress(t, { strict: false })) {
      bad.push(t);
      continue;
    }
    const a = lc(t);
    if (seen.has(a)) dupes++;
    else {
      seen.add(a);
      ok.push(a);
    }
  }
  return { ok, bad, dupes };
}

function WinnersEditor({ api, chainId, nonce: outerNonce }: { api: Api; chainId: number; nonce: number }) {
  const [label, setLabel] = useState("event");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [nonce, setNonce] = useState(0);
  const { data: lists, error, retry } = useLoad(() => api.lists(chainId), [api, chainId, nonce, outerNonce], { maxRetries: 1 });
  const current = lists?.find((l) => l.label === label);
  const parsed = useMemo(() => parseAddresses(text), [text]);
  const labelOk = /^[A-Za-z0-9 _.:-]{1,64}$/.test(label);
  return (
    <div className="stack">
      <div className="row between wrap-row">
        <h3 className="h-sm">Event winners list</h3>
        <span className="small faint">
          Chain {chainId} · {lists ? `${lists.length} list${lists.length === 1 ? "" : "s"}: ${lists.map((l) => `${l.label} (${l.addresses.length})`).join(", ") || "none"}` : error ? "" : "loading…"}
        </span>
      </div>
      {error && !lists && (
        <Callout tone="danger" icon="alert">
          {error}{" "}
          <Button size="sm" variant="ghost" icon="refresh" onClick={retry}>
            Retry
          </Button>
        </Callout>
      )}
      <div className="pba-grid">
        <Field label="Label" hint="“wl” is written by the WL review (Sync approved); “event” is optional in the claim list.">
          {(id, d) => <Input id={id} aria-describedby={d} mono value={label} onChange={(e) => setLabel(e.target.value)} invalid={!labelOk} />}
        </Field>
        <div className="stack tight">
          <span className="label">Saved now</span>
          <span className="small">{current ? `${current.addresses.length} wallets` : "Not saved yet"}</span>
          {current && (
            <Button size="sm" variant="ghost" icon="download" onClick={() => setText(current.addresses.join("\n"))}>
              Load into editor
            </Button>
          )}
        </div>
      </div>
      <Field
        label="Addresses (paste one per line, or comma separated)"
        error={parsed.bad.length ? `${parsed.bad.length} not valid: ${parsed.bad.slice(0, 3).join(", ")}${parsed.bad.length > 3 ? "…" : ""}` : null}
        hint={`${parsed.ok.length} valid${parsed.dupes ? ` · ${parsed.dupes} duplicates dropped` : ""}. Saving replaces the whole list; an empty list deletes it.`}
      >
        {(id, d) => <Textarea id={id} aria-describedby={d} rows={6} className="mono" value={text} onChange={(e) => setText(e.target.value)} placeholder={"0x1234…\n0xabcd…"} spellCheck={false} />}
      </Field>
      {msg && <p className={`small ${msg.kind}`} role="status">{msg.text}</p>}
      <div>
        <Button
          variant="gold"
          icon="check"
          loading={busy}
          disabled={!labelOk || parsed.bad.length > 0 || parsed.ok.length > 5000}
          onClick={async () => {
            if (parsed.ok.length === 0 && !window.confirm(`Delete the list “${label}”?`)) return;
            setBusy(true);
            setMsg(null);
            try {
              const r = await api.setList(chainId, label, parsed.ok);
              setMsg({ kind: "ok", text: `Saved “${label}”: ${r.count} wallets.` });
              setNonce((n) => n + 1);
            } catch (e) {
              setMsg({ kind: "err", text: errText(e) });
            } finally {
              setBusy(false);
            }
          }}
        >
          Save list ({parsed.ok.length})
        </Button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ claim list

function ClaimBuilder({ api, genesis, seasonChain, nonce }: { api: Api; genesis: Collection | null | undefined; seasonChain: number; nonce: number }) {
  const { reader, chain, run, busy, version } = useApp();
  const [top, setTop] = useState(String(CLAIM_TOP));
  // The Genesis plan: the top 111 of the season + the approved WL wallets (list "wl"), no event
  // list (event NFTs come from the team's event budget, handed out later).
  const [withEvent, setWithEvent] = useState(false);
  /** null: not chosen yet, which means "include wl when it exists". */
  const [withWl, setWithWl] = useState<boolean | null>(null);
  const [building, setBuilding] = useState(false);
  const [snap, setSnap] = useState<ClaimSnapshot | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const topN = /^\d{1,5}$/.test(top.trim()) ? Number(top.trim()) : NaN;
  const { data: lists } = useLoad(() => api.lists(seasonChain), [api, seasonChain, nonce]);
  const hasEvent = !!lists?.some((l) => l.label === "event");
  const wlList = lists?.find((l) => l.label === "wl");
  const hasWl = !!wlList && wlList.addresses.length > 0;
  const wlOn = hasWl && (withWl ?? true);
  const { data: onchain } = useLoad(() => (genesis && reader ? readClaimRoot(reader, genesis.address) : null), [genesis, reader, version]);
  const { data: cosigner } = useLoad(
    () => (genesis && chain ? readAccount(chain, genesis.creatorAccountId).then((a) => a.cosigner as Address).catch(() => null) : null),
    [genesis, chain, version],
  );
  const isCosigner = !!chain && !!cosigner && lc(cosigner) === lc(chain.account);

  const build = async () => {
    setBuilding(true);
    setErr(null);
    try {
      setSnap(await api.claimlist({ season: SEASON, top: topN, labels: [...(wlOn ? ["wl"] : []), ...(withEvent && hasEvent ? ["event"] : [])] }));
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBuilding(false);
    }
  };

  const fileName = genesis && reader ? `${reader.chainId}-${lc(genesis.address)}.json` : "claims.json";
  const fileText = snap
    ? JSON.stringify({ root: snap.root, claims: Object.fromEntries(snap.addresses.map((a) => [getAddress(a), snap.proofs[lc(a)] ?? []])) }, null, 2) + "\n"
    : "";
  // Collections with a free-mint window (claimStart / claimEnd) take setClaims(root, start, end);
  // older ones (testnet v6) setClaimRoot(root).
  const windowed = !!genesis && genesis.claimStart !== null;
  const start = BigInt(MAINNET_FREE_MINT_AT);
  const end = BigInt(MAINNET_PUBLIC_AT);
  const sameWindow = !windowed || (genesis!.claimStart === start && genesis!.claimEnd === end);
  const sameRoot = !!snap && !!onchain && lc(onchain) === lc(snap.root) && sameWindow;
  // The window is final from its start on (also an earlier window already on chain).
  const locked = windowed && ((genesis!.claimStart !== 0n && BigInt(nowSec()) >= genesis!.claimStart!) || BigInt(nowSec()) >= start);
  // Every claim is one reserve token: the list may not hold more wallets than the reserve has left
  // (GENESIS_RESERVE while the collection is not read yet). The team mints whatever is unclaimed.
  const reserveLeft = genesis && genesis.reserve > 0n ? Number(genesis.reserve - genesis.reserveMinted) : GENESIS_RESERVE;
  const tooMany = !!snap && snap.count > reserveLeft;
  // Every proof is checked here exactly as claimReserve checks it, so a faulty list from the
  // gateway can never be downloaded or put on chain.
  const broken = useMemo(() => (snap ? badProofs(snap.root, snap.addresses.map((a) => [a, snap.proofs[lc(a)] ?? []] as [string, Hex[]])) : []), [snap]);
  const sound = !!snap && snap.addresses.length === snap.count && broken.length === 0;

  return (
    <div className="stack">
      <div className="row between wrap-row">
        <h3 className="h-sm">Claim list builder</h3>
        <span className="small faint">Season {SEASON} (chain {seasonChain})</span>
      </div>
      <p className="small muted">
        The best N unbanned wallets of the season plus the wallets of the lists you tick (Genesis plan: top {fmtInt(CLAIM_TOP)} + the “wl” list of approved WL applications, no event list), deduplicated, each allowed one free Genesis (claimReserve) in the free mint, Fri {fmtUtcRange(MAINNET_FREE_MINT_AT, MAINNET_PUBLIC_AT)}. Every claim uses one of the {fmtInt(GENESIS_RESERVE)} reserve tokens: the plan is at most {fmtInt(CLAIM_TOP + EVENT_BUDGET)} (top {fmtInt(CLAIM_TOP)} + the {fmtInt(EVENT_BUDGET)} event budget for WL), and the list can never hold more than the reserve left ({fmtInt(reserveLeft)} now); the team mints the rest. Building stores a draft snapshot on the gateway.
      </p>
      <div className="pba-grid">
        <Field label="Top N from the leaderboard" error={Number.isNaN(topN) ? "A whole number." : null}>
          {(id, d) => <Input id={id} aria-describedby={d} mono inputMode="numeric" value={top} onChange={(e) => setTop(e.target.value)} />}
        </Field>
        <div className="stack tight pba-check">
          <Checkbox checked={wlOn} disabled={!hasWl} onChange={setWithWl}>
            Include the “wl” list{lists ? (hasWl ? ` (${fmtInt(wlList!.addresses.length)} approved WL)` : " (none synced yet: WL applications > Sync approved)") : ""}
          </Checkbox>
          <Checkbox checked={withEvent && hasEvent} disabled={!hasEvent} onChange={setWithEvent}>
            Include the “event” list{lists ? (hasEvent ? ` (${lists.find((l) => l.label === "event")?.addresses.length ?? 0})` : " (none saved)") : ""}
          </Checkbox>
        </div>
      </div>
      <div>
        <Button variant="gold" icon="layers" loading={building} disabled={Number.isNaN(topN)} onClick={() => void build()}>
          Build claim list
        </Button>
      </div>
      {err && (
        <Callout tone="danger" icon="alert">
          {err}
        </Callout>
      )}
      {snap && (
        <div className="pba-snap px-frame stack">
          <div className="pba-counts">
            <div>
              <b className="num">{fmtInt(snap.count)}</b>
              <span className="faint small">wallets in total</span>
            </div>
            <div>
              <b className="num">{fmtInt(snap.params.fromBoard)}</b>
              <span className="faint small">from the leaderboard</span>
            </div>
            <div>
              <b className="num">{fmtInt(snap.params.winners)}</b>
              <span className="faint small">from lists ({snap.params.labels.join(" + ") || "none"}; the top N skips them and takes the next wallets)</span>
            </div>
            <div>
              <b className="num">{fmtInt(snap.params.excluded.length)}</b>
              <span className="faint small">left out (banned)</span>
            </div>
          </div>
          <KeyValues
            rows={[
              { k: "Merkle root", v: <code className="mono small break">{snap.root}</code> },
              { k: "Snapshot", v: `#${snap.id} · ${snap.name}${snap.finalized ? " · final" : " · draft"}` },
              { k: "On-chain claimRoot", v: onchain === undefined ? "…" : onchain === ZERO_ROOT ? "not set" : <code className="mono small break">{onchain}</code> },
              ...(genesis && windowed
                ? [{ k: "On-chain window", v: genesis.claimStart ? fmtUtcRange(Number(genesis.claimStart), Number(genesis.claimEnd ?? 0n)) : "not set" }]
                : genesis
                  ? [{ k: "On-chain window", v: "none (older contract: claims follow the public mint)" }]
                  : []),
              ...(genesis ? [{ k: "Genesis", v: <span className="mono small">{short(genesis.address)}</span> }] : []),
            ]}
          />
          {tooMany && (
            <Callout tone="danger" icon="alert">
              {fmtInt(snap.count)} claims but only {fmtInt(reserveLeft)} reserve tokens are left: the last claimers would get SoldOut. Approve fewer WL wallets (and sync again) or build with a smaller top N.
            </Callout>
          )}
          {!tooMany && snap.count > CLAIM_TOP + EVENT_BUDGET && (
            <Callout tone="feet" icon="alert">
              {fmtInt(snap.count)} claims is more than the top {fmtInt(CLAIM_TOP)} + the {fmtInt(EVENT_BUDGET)} event budget ({fmtInt(CLAIM_TOP + EVENT_BUDGET)}): the extra {fmtInt(snap.count - CLAIM_TOP - EVENT_BUDGET)} come out of the team&apos;s 111. Approve fewer WL wallets (and sync again) unless that is intended.
            </Callout>
          )}
          {!tooMany && snap.count > CLAIM_TOP && (
            <p className="small muted">
              {fmtInt(snap.count)} claims of {fmtInt(reserveLeft)} reserve tokens left: the team mints the other {fmtInt(reserveLeft - snap.count)} at 13:00 UTC. Claims not used by 14:30 UTC go to the public mint.
            </p>
          )}
          {windowed && genesis!.startTime !== end && (
            <Callout tone="feet" icon="alert">
              The public mint of this collection opens {fmtUtc(Number(genesis!.startTime))}, not at the end of the free mint ({fmtUtc(MAINNET_PUBLIC_AT)}). Check the times before sending.
            </Callout>
          )}
          {windowed && !locked && genesis!.claimStart !== 0n && !sameWindow && (
            <Callout tone="feet" icon="alert">
              The window on chain ({fmtUtcRange(Number(genesis!.claimStart), Number(genesis!.claimEnd ?? 0n))}) differs from the plan: sending moves it to {fmtUtcRange(MAINNET_FREE_MINT_AT, MAINNET_PUBLIC_AT)}.
            </Callout>
          )}
          {locked && (
            <Callout tone="danger" icon="alert">
              The free-mint window has started (or its start time has passed): the list can no longer change on chain.
            </Callout>
          )}
          {!sound && (
            <Callout tone="danger" icon="alert">
              The list does not check out: {broken.length ? `${fmtInt(broken.length)} proof${broken.length === 1 ? "" : "s"} do not lead to the root` : "the wallet count does not match"}. Do not publish it; rebuild it and report this.
            </Callout>
          )}
          <div className="row tight wrap-row">
            <Button icon="download" disabled={!sound} onClick={() => download(fileName, fileText, "application/json")}>
              Download {fileName}
            </Button>
            {!snap.finalized && (
              <Button
                variant="ghost"
                icon="lock"
                loading={finalizing}
                onClick={async () => {
                  if (!window.confirm("Finalize this snapshot? It can never change afterwards.")) return;
                  setFinalizing(true);
                  try {
                    await api.finalize(snap.id);
                    setSnap({ ...snap, finalized: true });
                  } catch (e) {
                    setErr(errText(e));
                  } finally {
                    setFinalizing(false);
                  }
                }}
              >
                Finalize snapshot
              </Button>
            )}
            <Button variant="gold" icon="send" disabled={!genesis || !isCosigner || sameRoot || !sound || tooMany || locked || !!busy} onClick={() => setConfirm(true)}>
              {sameRoot ? "List already on chain" : windowed ? "Send setClaims" : "Send setClaimRoot"}
            </Button>
          </div>
          <p className="hint">
            Put the file at app/public/claims/{fileName} and deploy the site before or right after the root goes on chain: the mint box only offers a claim when the file's root equals the on-chain claimRoot.
            {!isCosigner && (
              <>
                {" "}
                {windowed ? "setClaims" : "setClaimRoot"} is enabled only for the house account's cosigner{cosigner ? <> (<span className="mono">{short(cosigner)}</span>)</> : null}.
              </>
            )}
          </p>
        </div>
      )}
      <Modal
        open={confirm && !!snap && !!genesis}
        onClose={() => setConfirm(false)}
        title={windowed ? "Publish the free-mint list?" : "Publish the claim root?"}
        description={
          windowed
            ? `Every wallet on the list can mint one free Genesis from ${fmtUtc(MAINNET_FREE_MINT_AT)} until ${fmtUtc(MAINNET_PUBLIC_AT)}. It replaces any earlier list until the window starts; from then on it is final. Whatever of the reserve is unminted at ${fmtUtc(MAINNET_PUBLIC_AT)} goes to the public mint automatically.`
            : "This lets every wallet on the list claim one free reserve token from the public start. It replaces any earlier root; wallets that already claimed stay claimed."
        }
        footer={
          <>
            <Button onClick={() => setConfirm(false)}>Cancel</Button>
            <Button
              variant="gold"
              loading={busy === "Set free-mint list"}
              disabled={!!busy}
              onClick={async () => {
                if (!chain || !snap || !genesis || !sound || tooMany || locked) return;
                const ok = await run("Set free-mint list", () =>
                  windowed ? setClaims(chain, genesis.address, snap.root as Hex, start, end) : setClaimRootLegacy(chain, genesis.address, snap.root as Hex),
                );
                if (ok) setConfirm(false);
              }}
            >
              Send transaction
            </Button>
          </>
        }
      >
        {snap && genesis && (
          <KeyValues
            rows={[
              { k: "Collection", v: <span className="mono small break">{genesis.address}</span> },
              { k: "Root", v: <code className="mono small break">{snap.root}</code> },
              { k: "Wallets", v: `${fmtInt(snap.count)} of ${fmtInt(reserveLeft)} reserve left (${fmtInt(snap.params.fromBoard)} top${snap.params.winners ? ` + ${fmtInt(snap.params.winners)} more from ${snap.params.labels.join(" + ")}` : ""})` },
              ...(windowed
                ? [
                    { k: "Free mint opens", v: `${fmtUtc(MAINNET_FREE_MINT_AT)} (${MAINNET_FREE_MINT_AT})` },
                    { k: "Free mint ends", v: `${fmtUtc(MAINNET_PUBLIC_AT)} (${MAINNET_PUBLIC_AT}) · public mint opens` },
                    { k: "Call", v: <code className="mono small break">setClaims(root, {MAINNET_FREE_MINT_AT}, {MAINNET_PUBLIC_AT})</code> },
                  ]
                : []),
              { k: "Reserve left", v: fmtInt(genesis.reserve - genesis.reserveMinted) },
              { k: "From wallet", v: chain ? <span className="mono small">{short(chain.account)}</span> : "—" },
            ]}
          />
        )}
      </Modal>
    </div>
  );
}
