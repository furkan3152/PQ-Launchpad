/**
 * Admin > Pebbles > WL applications (part of the lazy PebblesAdmin chunk). Reviews the Genesis WL
 * campaign's applications through /pebbles/admin/wl* with the Pebbles admin token (lib/wl.ts).
 *
 * - counts by status, status tabs, search by (part of) a wallet or X handle, paginated table
 * - per-row Approve / Reject / Reset to pending; multi-select with bulk Approve / Reject (+ note)
 * - sybil hints: testnet Pebbles, banned badge, ipHash with rows sharing one highlighted together,
 *   post links whose author is not the applicant's handle
 * - CSV export and "Sync approved to claim list" (replaces the claims list "wl")
 *
 * Applications are never deleted from here: a wrong decision is undone with Reset / Approve / Reject.
 */
import { useEffect, useMemo, useState } from "react";
import { PebblesError, download, fmtPebbles } from "../lib/pebbles";
import { parsePostUrl, wlAdminApi, type WlAdminRow, type WlStatus } from "../lib/wl";
import { Badge, Button, Callout, Checkbox, CopyAddress, Field, Icon, Input, KeyValues, Modal, SkeletonRows, Table, Tabs, Td, Th, fmtInt, short, useLoad } from "./ui";

type Filter = WlStatus | "all";
type Api = ReturnType<typeof wlAdminApi>;

const LIMIT = 50;
/** Genesis event budget the WL is paid from (admin-only number: applicants are never told). */
const WL_BUDGET = 111;
const lc = (a: string) => a.toLowerCase();
const isAuth = (e: unknown) => e instanceof PebblesError && e.status === 401;
const errText = (e: unknown) => (isAuth(e) ? "Signed out: the admin token expired or is not valid. Sign in again." : e instanceof Error ? e.message : String(e));
/** "Dec 14, 18:05 UTC" */
const fmtTs = (ts: number | null | undefined) => {
  if (!ts) return "—";
  const d = new Date(ts * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.toLocaleString("en-US", { month: "short", timeZone: "UTC" })} ${d.getUTCDate()}, ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
};
/** Colors that tell IP groups apart on one page (left edge of the row + the IP chip). */
const GROUP_COLORS = ["#f2b84b", "#5ec8f2", "#e86a9e", "#8bd17c", "#b18cf2", "#f28a5e", "#4fd1c5", "#f7e36b"];

const STATUS_BADGE: Record<WlStatus, { tone: "soon" | "ice" | "danger"; icon: "clock" | "check" | "x"; text: string }> = {
  pending: { tone: "soon", icon: "clock", text: "Pending" },
  approved: { tone: "ice", icon: "check", text: "Approved" },
  rejected: { tone: "danger", icon: "x", text: "Rejected" },
};

// Scoped layout rules (this component owns no stylesheet).
const CSS = `
.wla-counts { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--s-2); }
@media (max-width: 639px) { .wla-counts { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.wla-count { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: var(--s-2) var(--s-3); background: var(--night-1); border: 2px solid transparent; cursor: pointer; text-align: left; color: inherit; font: inherit; }
.wla-count[aria-pressed="true"] { border-color: var(--gold-edge, var(--gold)); }
.wla-count b { font-family: var(--font-brand); font-size: var(--fs-24); color: var(--gold); line-height: 1.1; }
.wla-count.pending b { color: var(--soon, var(--gold)); }
.wla-count.approved b { color: var(--ice, var(--gold)); }
.wla-count.rejected b { color: var(--danger, var(--gold)); }
.wla-bar { display: flex; flex-wrap: wrap; gap: var(--s-2); align-items: center; }
.wla-bar > .input, .wla-bar > .wla-grow { flex: 1 1 240px; min-width: 0; }
.wla-bulk { display: flex; flex-wrap: wrap; gap: var(--s-2); align-items: center; padding: var(--s-2) var(--s-3); background: var(--night-1); position: sticky; top: 0; z-index: 2; }
.wla-bulk .wla-grow { flex: 1 1 200px; }
.wla-links { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.wla-links a { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.wla-ip { display: inline-flex; align-items: center; gap: 6px; font-family: var(--font-mono); font-size: 11px; }
.wla-ip i { width: 10px; height: 10px; display: inline-block; flex: none; }
.wla-note { max-width: 220px; white-space: normal; overflow-wrap: anywhere; }
.wla-row-busy td { opacity: 0.55; }
.wla-sel td { background: color-mix(in srgb, var(--gold) 8%, transparent); }
.wla-acts { display: flex; flex-wrap: wrap; gap: 4px; justify-content: flex-end; }
.wla-cell-stack { display: flex; flex-direction: column; gap: 4px; align-items: flex-start; }
.wla-tbl .copy-addr { white-space: nowrap; }
/* Phones: every application becomes a card (checkbox | wallet, X | applied, IP | status | actions). */
@media (max-width: 719px) {
  .wla-tbl, .wla-tbl tbody, .wla-tbl thead, .wla-tbl thead tr { display: block; }
  .wla-tbl thead th { display: none; }
  .wla-tbl thead th:first-child { display: block; border: 0; }
  .wla-tbl tbody tr { display: grid; grid-template-columns: 32px minmax(0, 1fr) minmax(0, 1fr); gap: 8px 12px; padding: 12px 8px; border-top: 2px solid var(--line); }
  .wla-tbl tbody td { display: block; padding: 0; border: 0; white-space: normal; min-width: 0; }
  .wla-tbl tbody td:nth-child(1) { grid-row: 1 / span 4; padding-left: 6px; }
  .wla-tbl tbody td:nth-child(6), .wla-tbl tbody td:nth-child(7) { grid-column: 2 / -1; }
  .wla-tbl .wla-acts { justify-content: flex-start; }
}
`;

export default function WlAdmin({ token, onAuthError, onSynced, onCounts }: { token: string; onAuthError: () => void; onSynced?: () => void; onCounts?: (c: Record<WlStatus, number>) => void }) {
  const api = useMemo(() => wlAdminApi(token), [token]);
  const [status, setStatus] = useState<Filter>("pending");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [nonce, setNonce] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** Status shown for a wallet while its review request runs and until the next read lands. */
  const [pending, setPending] = useState<Map<string, WlStatus>>(new Map());
  const [busyRows, setBusyRows] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [bulk, setBulk] = useState<WlStatus | null>(null);
  const [syncOpen, setSyncOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setQuery(q.trim().toLowerCase().replace(/^@/, "")), 300);
    return () => window.clearTimeout(t);
  }, [q]);
  const badQuery = query !== "" && !/^[0-9a-z_]{1,42}$/.test(query);
  // A new question: back to page 1, and drop a selection the admin can no longer see.
  useEffect(() => {
    setOffset(0);
    setSelected(new Set());
  }, [status, query]);
  useEffect(() => setSelected(new Set()), [offset]);

  const { data, error, retry } = useLoad(() => (badQuery ? null : api.list({ status, q: query || undefined, limit: LIMIT, offset })), [api, status, query, offset, nonce, badQuery], {
    maxRetries: 1,
  });
  // Fresh rows from the server replace every local guess.
  useEffect(() => {
    if (!data) return;
    setPending(new Map());
    // A selected wallet that left this view (e.g. reviewed on its own row in the Pending tab) is
    // dropped, so a later bulk action never touches applications the admin can no longer see.
    const visible = new Set(data.rows.map((r) => r.wallet));
    setSelected((s) => {
      const n = new Set([...s].filter((w) => visible.has(w)));
      return n.size === s.size ? s : n;
    });
  }, [data]);
  useEffect(() => {
    if (data) onCounts?.(data.counts);
  }, [data, onCounts]);
  useEffect(() => {
    if (error && /admin token|HTTP 401/i.test(error)) onAuthError();
  }, [error, onAuthError]);

  const rows = useMemo(() => (data?.rows ?? []).map((r) => (pending.has(r.wallet) ? { ...r, status: pending.get(r.wallet)! } : r)), [data, pending]);
  // IP groups on this page: rows sharing an ipHash (sameIp > 1) get the same color.
  const groups = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of rows) if (r.ipHash && r.sameIp > 1 && !m.has(r.ipHash)) m.set(r.ipHash, GROUP_COLORS[m.size % GROUP_COLORS.length]!);
    return m;
  }, [rows]);

  const counts = data?.counts ?? { pending: 0, approved: 0, rejected: 0 };
  const total = counts.pending + counts.approved + counts.rejected;
  const allOnPage = rows.length > 0 && rows.every((r) => selected.has(r.wallet));

  /** Sends one review; shows the new status at once, then reads the page again (also on failure). */
  const review = async (wallets: string[], to: WlStatus, note?: string): Promise<boolean> => {
    setMsg(null);
    setBusyRows((s) => new Set([...s, ...wallets]));
    setPending((m) => {
      const n = new Map(m);
      wallets.forEach((w) => n.set(w, to));
      return n;
    });
    try {
      const r = await api.review(wallets, to, note);
      setMsg({ kind: "ok", text: `${STATUS_BADGE[to].text}: ${fmtInt(r.updated)} application${r.updated === 1 ? "" : "s"}${wallets.length === 1 ? ` (${short(wallets[0]!)})` : ""}.` });
      return true;
    } catch (e) {
      setPending((m) => {
        const n = new Map(m);
        wallets.forEach((w) => n.delete(w));
        return n;
      });
      setMsg({ kind: "err", text: errText(e) });
      if (isAuth(e)) onAuthError();
      return false;
    } finally {
      setBusyRows((s) => {
        const n = new Set(s);
        wallets.forEach((w) => n.delete(w));
        return n;
      });
      setNonce((x) => x + 1);
    }
  };

  const toggle = (w: string, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(w);
      else n.delete(w);
      return n;
    });

  const exportCsv = async () => {
    setExporting(true);
    try {
      download(`wl-applications-${new Date().toISOString().slice(0, 10)}.csv`, await api.exportCsv(), "text/csv");
    } catch (e) {
      setMsg({ kind: "err", text: errText(e) });
      if (isAuth(e)) onAuthError();
    } finally {
      setExporting(false);
    }
  };

  const tabItems = (["pending", "approved", "rejected", "all"] as Filter[]).map((id) => ({
    id,
    label: id === "all" ? "All" : STATUS_BADGE[id].text,
    count: data ? fmtInt(id === "all" ? total : counts[id]) : undefined,
  }));

  return (
    <div className="stack">
      <style>{CSS}</style>
      <div className="row between wrap-row">
        <h3 className="h-sm">WL applications</h3>
        <div className="row tight wrap-row">
          <Button size="sm" icon="refresh" variant="ghost" onClick={() => setNonce((x) => x + 1)}>
            Refresh
          </Button>
          <Button size="sm" icon="download" loading={exporting} onClick={() => void exportCsv()}>
            Export CSV
          </Button>
          <Button size="sm" variant="gold" icon="layers" disabled={!data} onClick={() => setSyncOpen(true)}>
            Sync approved to claim list
          </Button>
        </div>
      </div>
      <Callout icon="info">
        The Genesis free-mint list = the top 111 testnet Pebbles wallets + the “wl” claims list. WL is paid from the {fmtInt(WL_BUDGET)} event budget of the 333 reserve: every approved wallet takes one
        of them, even one already in the top 111 (the builder then takes the next leaderboard wallet). Review here, press <b>Sync approved to claim list</b> (it writes every approved wallet to “wl”),
        then build the list under <b>Lists &amp; claim list</b> with “wl” included and publish it before the free mint. The team mints the event items the WL does not use. Applicants are never told
        how many get WL.
      </Callout>
      {data && counts.approved > WL_BUDGET && (
        <Callout tone="danger" icon="alert">
          {fmtInt(counts.approved)} approved, more than the {fmtInt(WL_BUDGET)} event budget: the extra claims would come out of the team&apos;s 111. Move some back to pending or reject them before syncing.
        </Callout>
      )}

      <div className="wla-counts">
        {(["pending", "approved", "rejected"] as WlStatus[]).map((s) => (
          <button key={s} type="button" className={`wla-count ${s}`} aria-pressed={status === s} onClick={() => setStatus(s)}>
            <b className="num">{data ? fmtInt(counts[s]) : "…"}</b>
            <span className="faint small">
              {STATUS_BADGE[s].text.toLowerCase()}
              {s === "approved" ? ` of ${fmtInt(WL_BUDGET)} budget` : ""}
            </span>
          </button>
        ))}
        <button type="button" className="wla-count" aria-pressed={status === "all"} onClick={() => setStatus("all")}>
          <b className="num">{data ? fmtInt(total) : "…"}</b>
          <span className="faint small">applications in total</span>
        </button>
      </div>

      <Tabs items={tabItems} value={status} onChange={setStatus} label="Filter WL applications by status" idPrefix="wla" />

      <div className="wla-bar">
        <Input icon="search" mono placeholder="Search wallet or X handle" value={q} onChange={(e) => setQ(e.target.value)} invalid={badQuery} aria-label="Search WL applications" />
        {badQuery && <span className="small err">Letters, digits and _ only (a wallet or a handle).</span>}
      </div>

      {selected.size > 0 && (
        <div className="wla-bulk px-frame" role="region" aria-label="Bulk review">
          <b className="small wla-grow">
            {fmtInt(selected.size)} selected
          </b>
          <Button size="sm" variant="gold" icon="check" onClick={() => setBulk("approved")}>
            Approve
          </Button>
          <Button size="sm" variant="danger-ghost" icon="x" onClick={() => setBulk("rejected")}>
            Reject
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
        </div>
      )}

      {msg && (
        <p className={`small ${msg.kind}`} role="status">
          {msg.text}
        </p>
      )}

      <div id={`wla-panel-${status}`} role="tabpanel" aria-labelledby={`wla-tab-${status}`}>
        {!data ? (
          error ? (
            <Callout tone="danger" icon="alert">
              {error}{" "}
              <Button size="sm" variant="ghost" icon="refresh" onClick={retry}>
                Retry
              </Button>
            </Callout>
          ) : badQuery ? null : (
            <SkeletonRows rows={5} />
          )
        ) : rows.length === 0 ? (
          <p className="small muted">{query ? "No applications match." : status === "all" ? "No applications yet." : `No ${status} applications.`}</p>
        ) : (
          <div className="stack">
            {error && (
              <Callout tone="feet" icon="alert">
                Showing the last good read: {error}
              </Callout>
            )}
            <Table compact caption="WL applications" className="wla-tbl">
              <thead>
                <tr>
                  <Th>
                    <Checkbox checked={allOnPage} onChange={(on) => setSelected(on ? new Set(rows.map((r) => r.wallet)) : new Set())}>
                      <span className="sr-only">Select all on this page</span>
                    </Checkbox>
                  </Th>
                  <Th>Wallet</Th>
                  <Th>X</Th>
                  <Th>Applied</Th>
                  <Th>IP</Th>
                  <Th>Status</Th>
                  <Th num>Actions</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <Row
                    key={r.wallet}
                    r={r}
                    color={r.ipHash ? groups.get(r.ipHash) : undefined}
                    checked={selected.has(r.wallet)}
                    busy={busyRows.has(r.wallet)}
                    onCheck={(on) => toggle(r.wallet, on)}
                    onReview={(to) => void review([r.wallet], to)}
                  />
                ))}
              </tbody>
            </Table>
            <div className="pb-pager">
              <span className="small faint">
                {fmtInt(offset + 1)}–{fmtInt(offset + rows.length)} of {fmtInt(data.total)}
              </span>
              <div className="row tight">
                <Button size="sm" variant="ghost" icon="left" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - LIMIT))}>
                  Prev
                </Button>
                <Button size="sm" variant="ghost" iconRight="right" disabled={offset + LIMIT >= data.total} onClick={() => setOffset(offset + LIMIT)}>
                  Next
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      <BulkModal
        to={bulk}
        wallets={[...selected]}
        onClose={() => setBulk(null)}
        onSend={async (note) => {
          if (!bulk) return;
          const ok = await review([...selected], bulk, note);
          if (ok) {
            setSelected(new Set());
            setBulk(null);
          }
        }}
      />
      <SyncModal
        open={syncOpen}
        api={api}
        approved={counts.approved}
        onClose={() => setSyncOpen(false)}
        onDone={(text) => {
          setSyncOpen(false);
          setMsg({ kind: "ok", text });
          onSynced?.();
        }}
        onAuthError={onAuthError}
      />
    </div>
  );
}

function Row({ r, color, checked, busy, onCheck, onReview }: { r: WlAdminRow; color?: string; checked: boolean; busy: boolean; onCheck: (on: boolean) => void; onReview: (to: WlStatus) => void }) {
  const share = parsePostUrl(r.shareUrl);
  const reply = parsePostUrl(r.replyUrl);
  const shareOff = !share || lc(share.handle) !== lc(r.xHandle);
  const replyOff = !reply || lc(reply.handle) !== lc(r.xHandle);
  const st = STATUS_BADGE[r.status];
  const cls = [busy ? "wla-row-busy" : "", checked ? "wla-sel" : "", r.banned ? "pba-banned" : ""].filter(Boolean).join(" ");
  return (
    <tr className={cls || undefined} aria-busy={busy || undefined}>
      <Td style={color ? { boxShadow: `inset 4px 0 0 ${color}` } : undefined}>
        <Checkbox checked={checked} onChange={onCheck}>
          <span className="sr-only">Select {r.wallet}</span>
        </Checkbox>
      </Td>
      <Td>
        <div className="wla-cell-stack">
          <CopyAddress address={r.wallet} />
          <span className="row tight">
            {r.banned && <Badge tone="danger">Banned</Badge>}
            <span className="small faint" title="Testnet season Pebbles">
              {r.pebbles === null ? "no Pebbles" : `${fmtPebbles(r.pebbles)} Pebbles`}
            </span>
          </span>
        </div>
      </Td>
      <Td>
        <div className="wla-links">
          <a href={`https://x.com/${encodeURIComponent(r.xHandle)}`} target="_blank" rel="noopener noreferrer" className="mono small">
            @{r.xHandle} <Icon name="ext" size="sm" />
          </a>
          <a href={r.shareUrl} target="_blank" rel="noopener noreferrer" className="small" title={r.shareUrl}>
            Card post <Icon name="ext" size="sm" />
            {shareOff && <Badge tone="soon" title={`Posted by @${share?.handle ?? "?"}, not @${r.xHandle}`}>Other author</Badge>}
          </a>
          <a href={r.replyUrl} target="_blank" rel="noopener noreferrer" className="small" title={r.replyUrl}>
            Reply <Icon name="ext" size="sm" />
            {replyOff && <Badge tone="soon" title={`Posted by @${reply?.handle ?? "?"}, not @${r.xHandle}`}>Other author</Badge>}
          </a>
        </div>
      </Td>
      <Td>
        <div className="wla-cell-stack small">
          <span title="Applied">{fmtTs(r.createdAt)}</span>
          {r.updatedAt !== r.createdAt && <span className="faint" title="Last change">upd. {fmtTs(r.updatedAt)}</span>}
        </div>
      </Td>
      <Td>
        {r.ipHash ? (
          <div className="wla-cell-stack">
            <span className="wla-ip" title="Salted hash of the applicant's IP">
              {color && <i style={{ background: color }} aria-hidden />}
              {r.ipHash}
            </span>
            {r.sameIp > 1 && (
              <Badge tone="soon" icon="alert" title={`${r.sameIp} applications came from this IP`}>
                Same IP ×{r.sameIp}
              </Badge>
            )}
          </div>
        ) : (
          <span className="faint small">—</span>
        )}
      </Td>
      <Td>
        <div className="wla-cell-stack">
          <Badge tone={st.tone} icon={st.icon}>
            {st.text}
          </Badge>
          {r.note && <span className="small muted wla-note">“{r.note}”</span>}
          {r.reviewedBy && (
            <span className="small faint" title={r.reviewedBy}>
              by {short(r.reviewedBy)}
              {r.reviewedAt ? ` · ${fmtTs(r.reviewedAt)}` : ""}
            </span>
          )}
        </div>
      </Td>
      <Td num>
        <div className="wla-acts">
          {r.status !== "approved" && (
            <Button size="sm" variant="ghost" icon="check" disabled={busy} onClick={() => onReview("approved")}>
              Approve
            </Button>
          )}
          {r.status !== "rejected" && (
            <Button size="sm" variant="danger-ghost" icon="x" disabled={busy} onClick={() => onReview("rejected")}>
              Reject
            </Button>
          )}
          {r.status !== "pending" && (
            <Button size="sm" variant="ghost" icon="refresh" disabled={busy} onClick={() => onReview("pending")}>
              Reset
            </Button>
          )}
        </div>
      </Td>
    </tr>
  );
}

function BulkModal({ to, wallets, onClose, onSend }: { to: WlStatus | null; wallets: string[]; onClose: () => void; onSend: (note?: string) => Promise<void> }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setNote("");
    setBusy(false);
  }, [to]);
  const verb = to === "approved" ? "Approve" : to === "rejected" ? "Reject" : "Reset";
  const noteErr = note.trim().length > 200 ? "At most 200 characters." : null;
  return (
    <Modal
      open={!!to}
      onClose={() => !busy && onClose()}
      dismissible={!busy}
      title={`${verb} ${fmtInt(wallets.length)} application${wallets.length === 1 ? "" : "s"}?`}
      description={
        to === "approved"
          ? "Approved wallets go into the “wl” claims list at the next sync and can free mint Genesis with the same wallet."
          : to === "rejected"
            ? "Rejected wallets stay in the records (applications are never deleted) and can be approved later."
            : undefined
      }
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant={to === "rejected" ? "danger" : "gold"}
            loading={busy}
            disabled={!!noteErr}
            onClick={async () => {
              setBusy(true);
              try {
                await onSend(note.trim() || undefined);
              } finally {
                setBusy(false);
              }
            }}
          >
            {verb} {fmtInt(wallets.length)}
          </Button>
        </>
      }
    >
      <div className="stack">
        <p className="small muted mono break">
          {wallets.slice(0, 6).map(short).join(", ")}
          {wallets.length > 6 ? ` and ${fmtInt(wallets.length - 6)} more` : ""}
        </p>
        <Field label="Note (optional, internal)" error={noteErr} hint="Stored with each application and in the audit log.">
          {(id, d) => <Input id={id} aria-describedby={d} value={note} maxLength={220} onChange={(e) => setNote(e.target.value)} placeholder={to === "rejected" ? "Same IP as 4 other wallets" : "Tasks checked"} data-autofocus />}
        </Field>
      </div>
    </Modal>
  );
}

function SyncModal({ open, api, approved, onClose, onDone, onAuthError }: { open: boolean; api: Api; approved: number; onClose: () => void; onDone: (text: string) => void; onAuthError: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (open) setErr(null);
  }, [open]);
  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      dismissible={!busy}
      title="Sync approved wallets to the claim list?"
      description="This replaces the claims list “wl” (testnet season chain) with every wallet that is approved right now. Wallets approved earlier but no longer approved leave the list. Nothing goes on chain: build and publish the free-mint list afterwards."
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="gold"
            icon="layers"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                const r = await api.syncList();
                onDone(`Synced: the “${r.label}” list on chain ${r.chainId} now holds ${fmtInt(r.count)} wallet${r.count === 1 ? "" : "s"}. Build the claim list again to include them.`);
              } catch (e) {
                setErr(errText(e));
                if (isAuth(e)) onAuthError();
              } finally {
                setBusy(false);
              }
            }}
          >
            Replace “wl” with {fmtInt(approved)}
          </Button>
        </>
      }
    >
      <div className="stack">
        <KeyValues
          rows={[
            { k: "Approved now", v: <b className="num">{fmtInt(approved)}</b> },
            { k: "Claims list", v: <code className="mono">wl</code> },
            { k: "Event budget", v: `${fmtInt(WL_BUDGET)} (WL claims come out of it)` },
            { k: "Free-mint list", v: "top 111 testnet Pebbles + “wl” (deduplicated, banned wallets left out)" },
          ]}
        />
        {approved === 0 && (
          <Callout tone="feet" icon="alert">
            No application is approved right now: syncing empties the “wl” list.
          </Callout>
        )}
        {approved > WL_BUDGET && (
          <Callout tone="danger" icon="alert">
            {fmtInt(approved)} approved is more than the {fmtInt(WL_BUDGET)} event budget: the extra claims would come out of the team&apos;s share.
          </Callout>
        )}
        {err && (
          <Callout tone="danger" icon="alert">
            {err}
          </Callout>
        )}
      </div>
    </Modal>
  );
}
