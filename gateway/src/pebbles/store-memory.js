/**
 * In-memory Pebbles store: same interface and behaviour as store-pg.js, used by the unit
 * tests (and usable for local runs without a database). Transactions run one at a time and
 * roll back on error, like the Postgres ones.
 *
 * Interface (both stores):
 *   init(), close()
 *   getCursor(chainId, deployment) -> number|null, flushCursor(chainId, block, deployment)
 *   indexChunk(chainId, toBlock, fn(tx), deployment) -> { applied, cursor }
 *   (deployment: "vault|factory"; a redeployed testnet starts a new cursor from its deployBlock)
 *   tx(chainId, fn(tx))
 *   totals(chainId, cutoff|null) -> [{ wallet, pebbles, lastTs, banned }] in leaderboard order
 *   breakdown(chainId, cutoff|null, wallets|null) -> Map(wallet -> { kind: points })
 *   recentAwards(chainId, wallet, limit), walletInfo(chainId, wallet)
 *   setBan, removeBan, bans, setList, getLists, createSnapshot, getSnapshot, listSnapshots,
 *   finalizeSnapshot, deleteSnapshot, useNonce, pruneNonces, audit, auditLog
 *   Genesis WL (never deleted): wlApply({wallet, xHandle, shareUrl, replyUrl, message, signature,
 *   sameHandleOnly, ipHash, ts}) -> { row } | { conflict: "reviewed" | "wallet" | "handle" } (one handle
 *   per non-rejected row; "wallet": sameHandleOnly and the pending row has another handle),
 *   wlGet(wallet) -> row|null,
 *   wlList({status, q, limit, offset}) -> { total, counts, rows (with sameIp) } (limit null: all),
 *   wlReview(wallets, status, note|undefined, admin, ts) -> updated (throws code WL_HANDLE_TAKEN, changing
 *   nothing, when un-rejecting would put two live rows on one handle), wlHistory(wallet|null)
 * tx: markSeen, getCosigner, setCosigner, putListing, getListing, putCollection,
 *   getCollection, getCounter, addCounter, takeCounter, setOpened, setActive, ensureCode, codeOwner,
 *   getWallet, bindReferral, payReferral, award, lockReferrals
 */
import { referralCode } from "./codes.js";
import { compareTotals } from "./order.js";

export function createMemoryStore() {
  let s = {
    cursors: new Map(),
    seen: new Set(),
    accounts: new Map(),
    listings: new Map(),
    collections: new Map(),
    counters: new Map(),
    wallets: new Map(),
    codes: new Map(),
    ledger: [],
    bans: new Map(),
    lists: new Map(),
    snapshots: [],
    nonces: new Map(),
    auditRows: [],
    wl: new Map(), // wallet -> row
    wlHistory: [], // append-only
  };
  let seq = 0;
  let queue = Promise.resolve();

  function txApi(chainId) {
    const k = (x) => `${chainId}|${x}`;
    return {
      async lockReferrals() {}, // transactions already run one at a time
      async markSeen(txHash, logIndex) {
        const key = k(`${txHash}|${logIndex}`);
        if (s.seen.has(key)) return false;
        s.seen.add(key);
        return true;
      },
      async getCosigner(account) {
        return s.accounts.get(k(account)) ?? null;
      },
      async setCosigner(account, wallet) {
        s.accounts.set(k(account), wallet);
      },
      async putListing(id, l) {
        s.listings.set(k(id), { ...l });
      },
      async getListing(id) {
        return s.listings.get(k(id)) ?? null;
      },
      async putCollection(addr, creatorAccount) {
        if (!s.collections.has(k(addr))) s.collections.set(k(addr), { creatorAccount });
      },
      async getCollection(addr) {
        return s.collections.get(k(addr)) ?? null;
      },
      async getCounter(key) {
        return s.counters.get(k(key)) ?? 0;
      },
      async addCounter(key, delta) {
        s.counters.set(k(key), (s.counters.get(k(key)) ?? 0) + delta);
      },
      async takeCounter(key, limit) {
        const v = s.counters.get(k(key)) ?? 0;
        if (v >= limit) return false;
        s.counters.set(k(key), v + 1);
        return true;
      },
      async getWallet(wallet) {
        const w = s.wallets.get(k(wallet));
        return w ? { ...w } : null;
      },
      async setOpened(wallet, ts) {
        const w = wal(k(wallet));
        if (w.openedAt !== null) return false;
        w.openedAt = Number(ts);
        return true;
      },
      async setActive(wallet, ts) {
        const w = wal(k(wallet));
        if (w.activeAt === null) w.activeAt = Number(ts);
      },
      async ensureCode(wallet) {
        const code = referralCode(wallet);
        const owner = s.codes.get(code);
        if (owner && owner !== wallet) throw new Error("referral code collision");
        s.codes.set(code, wallet);
        return code;
      },
      async codeOwner(code) {
        return s.codes.get(code) ?? null;
      },
      async bindReferral(wallet, referrer, ts) {
        const w = wal(k(wallet));
        if (w.referredBy !== null) return false;
        w.referredBy = referrer;
        w.boundAt = Number(ts);
        return true;
      },
      async payReferral(wallet, windowSec) {
        const w = s.wallets.get(k(wallet));
        if (!w || w.paid || w.referredBy === null || w.openedAt === null || w.activeAt === null) return null;
        // A bind made after the window (accepted while the indexer lagged) never pays.
        if (w.boundAt !== null && w.boundAt > w.openedAt + windowSec) return null;
        w.paid = true;
        return { referrer: w.referredBy, ts: Math.max(w.openedAt, w.activeAt, w.boundAt ?? 0) };
      },
      async award({ wallet, kind, points, ref, ts, block = null, note = null }) {
        if (s.ledger.some((r) => r.chainId === chainId && r.ref === ref && r.wallet === wallet && r.kind === kind)) return false;
        s.ledger.push({ id: ++seq, chainId, wallet, kind, points: Number(points), ref, ts: Number(ts), block: block === null ? null : Number(block), note, createdAt: Date.now() });
        return true;
      },
    };
  }

  function wal(key) {
    let w = s.wallets.get(key);
    if (!w) {
      w = { openedAt: null, activeAt: null, referredBy: null, boundAt: null, paid: false };
      s.wallets.set(key, w);
    }
    return w;
  }

  /** Runs fn alone; restores the previous state if it throws. */
  function serial(fn) {
    const run = queue.then(async () => {
      const saved = structuredClone(s);
      const savedSeq = seq;
      try {
        return await fn();
      } catch (err) {
        s = saved;
        seq = savedSeq;
        throw err;
      }
    });
    queue = run.catch(() => {});
    return run;
  }

  function wlLog(wallet, action, detail) {
    s.wlHistory.push({ id: s.wlHistory.length + 1, wallet, action, detail: JSON.stringify(detail ?? null), at: Date.now() });
  }

  const inScope = (r, chainId, cutoff) => r.chainId === chainId && (cutoff === null || cutoff === undefined || r.ts < cutoff);

  return {
    kind: "memory",
    async init() {},
    async close() {},
    async getCursor(chainId, deployment = "") {
      return s.cursors.get(`${chainId}|${deployment}`) ?? null;
    },
    async flushCursor(chainId, block, deployment = "") {
      const key = `${chainId}|${deployment}`;
      return serial(async () => {
        s.cursors.set(key, Math.max(s.cursors.get(key) ?? -1, block));
      });
    },
    indexChunk(chainId, toBlock, fn, deployment = "") {
      const key = `${chainId}|${deployment}`;
      return serial(async () => {
        const cur = s.cursors.get(key) ?? null;
        if (cur !== null && cur >= toBlock) return { applied: false, cursor: cur };
        await fn(txApi(chainId));
        s.cursors.set(key, Math.max(cur ?? -1, toBlock));
        return { applied: true, cursor: toBlock };
      });
    },
    tx(chainId, fn) {
      return serial(() => fn(txApi(chainId)));
    },
    async totals(chainId, cutoff = null) {
      const by = new Map();
      for (const r of s.ledger) {
        if (!inScope(r, chainId, cutoff)) continue;
        const t = by.get(r.wallet) ?? { wallet: r.wallet, pebbles: 0, lastTs: 0, banned: s.bans.has(r.wallet) };
        t.pebbles += r.points;
        t.lastTs = Math.max(t.lastTs, r.ts);
        by.set(r.wallet, t);
      }
      return [...by.values()].sort(compareTotals);
    },
    async breakdown(chainId, cutoff = null, wallets = null) {
      const want = wallets ? new Set(wallets) : null;
      const out = new Map();
      for (const r of s.ledger) {
        if (!inScope(r, chainId, cutoff) || (want && !want.has(r.wallet))) continue;
        const b = out.get(r.wallet) ?? {};
        b[r.kind] = (b[r.kind] ?? 0) + r.points;
        out.set(r.wallet, b);
      }
      return out;
    },
    async recentAwards(chainId, wallet, limit = 20) {
      return s.ledger
        .filter((r) => r.chainId === chainId && r.wallet === wallet)
        .sort((x, y) => y.ts - x.ts || y.id - x.id)
        .slice(0, limit)
        .map((r) => ({ kind: r.kind, points: r.points, ref: r.ref, ts: r.ts, block: r.block, note: r.note }));
    },
    async walletInfo(chainId, wallet) {
      const w = s.wallets.get(`${chainId}|${wallet}`);
      return w ? { ...w } : null;
    },
    async setBan(wallet, reason, admin) {
      s.bans.set(wallet, { wallet, reason, admin, at: Date.now() });
    },
    async removeBan(wallet) {
      return s.bans.delete(wallet);
    },
    async bans() {
      return [...s.bans.values()].map((b) => ({ ...b }));
    },
    async setList(chainId, label, addresses, admin) {
      const key = `${chainId}|${label}`;
      if (!addresses.length) s.lists.delete(key);
      else s.lists.set(key, { chainId, label, addresses: [...addresses], updatedBy: admin, updatedAt: Date.now() });
    },
    async getLists(chainId) {
      return [...s.lists.values()].filter((l) => l.chainId === chainId).map((l) => ({ ...l, addresses: [...l.addresses] }));
    },
    async createSnapshot(row) {
      const snap = { ...structuredClone(row), id: s.snapshots.length + 1, finalized: false, createdAt: Date.now(), finalizedAt: null, finalizedBy: null };
      s.snapshots.push(snap);
      return snap.id;
    },
    async getSnapshot(id) {
      const snap = s.snapshots.find((x) => x && x.id === Number(id));
      return snap ? structuredClone(snap) : null;
    },
    async listSnapshots(chainId) {
      return s.snapshots
        .filter((x) => x && x.chainId === chainId)
        .map(({ id, chainId: c, name, root, finalized, createdAt, createdBy, finalizedAt, addresses }) => ({ id, chainId: c, name, root, finalized, createdAt, createdBy, finalizedAt, count: addresses.length }));
    },
    async finalizeSnapshot(id, admin) {
      const snap = s.snapshots.find((x) => x && x.id === Number(id));
      if (!snap || snap.finalized) return false;
      snap.finalized = true;
      snap.finalizedAt = Date.now();
      snap.finalizedBy = admin;
      return true;
    },
    async deleteSnapshot(id) {
      const i = s.snapshots.findIndex((x) => x && x.id === Number(id));
      if (i < 0 || s.snapshots[i].finalized) return false;
      s.snapshots[i] = null; // keep ids stable
      return true;
    },
    async useNonce(nonce, nowSec) {
      if (s.nonces.has(nonce)) return false;
      s.nonces.set(nonce, nowSec);
      return true;
    },
    async pruneNonces(beforeSec) {
      for (const [n, t] of s.nonces) if (t < beforeSec) s.nonces.delete(n);
    },
    async audit(admin, action, detail) {
      s.auditRows.push({ id: s.auditRows.length + 1, admin, action, detail: JSON.stringify(detail ?? null), at: Date.now() });
    },
    async auditLog(limit = 100) {
      return s.auditRows.slice(-limit).reverse();
    },
    wlApply(a) {
      return serial(async () => {
        const cur = s.wl.get(a.wallet);
        if (cur && cur.status !== "pending") return { conflict: "reviewed" };
        const lc = a.xHandle.toLowerCase();
        // Unsigned re-applies keep the handle (nobody can take over another wallet's application).
        if (cur && a.sameHandleOnly && cur.xHandle.toLowerCase() !== lc) return { conflict: "wallet" };
        // One X handle per live (not rejected) application, like the Postgres partial unique index.
        for (const r of s.wl.values()) if (r.wallet !== a.wallet && r.status !== "rejected" && r.xHandle.toLowerCase() === lc) return { conflict: "handle" };
        const fields = { xHandle: a.xHandle, shareUrl: a.shareUrl, replyUrl: a.replyUrl, message: a.message, signature: a.signature, ipHash: a.ipHash ?? null, updatedAt: a.ts };
        const row = cur
          ? Object.assign(cur, fields)
          : { wallet: a.wallet, status: "pending", note: null, reviewedBy: null, reviewedAt: null, createdAt: a.ts, ...fields };
        s.wl.set(a.wallet, row);
        wlLog(a.wallet, cur ? "update" : "apply", { xHandle: a.xHandle, shareUrl: a.shareUrl, replyUrl: a.replyUrl, ipHash: row.ipHash });
        return { row: { ...row } };
      });
    },
    async wlGet(wallet) {
      const r = s.wl.get(wallet);
      return r ? { ...r } : null;
    },
    async wlList({ status = null, q = null, limit = null, offset = 0 } = {}) {
      const all = [...s.wl.values()];
      const ipCount = new Map();
      for (const r of all) if (r.ipHash) ipCount.set(r.ipHash, (ipCount.get(r.ipHash) ?? 0) + 1);
      const counts = { pending: 0, approved: 0, rejected: 0 };
      for (const r of all) counts[r.status]++;
      const rows = all
        .filter((r) => (!status || r.status === status) && (!q || r.wallet.includes(q) || r.xHandle.toLowerCase().includes(q)))
        .sort((x, y) => x.createdAt - y.createdAt || (x.wallet < y.wallet ? -1 : 1));
      const page = limit === null ? rows.slice(offset) : rows.slice(offset, offset + limit);
      return { total: rows.length, counts, rows: page.map((r) => ({ ...r, sameIp: r.ipHash ? ipCount.get(r.ipHash) : 1 })) };
    },
    wlReview(wallets, status, note, admin, ts) {
      return serial(async () => {
        if (status !== "rejected") {
          // Refuse (changing nothing) when un-rejecting would leave two live applications on one handle.
          const live = new Map();
          for (const r of s.wl.values()) if (wallets.includes(r.wallet) || r.status !== "rejected") {
            const k = r.xHandle.toLowerCase();
            if (live.has(k)) throw Object.assign(new Error("an X handle in this review is held by another live application"), { code: "WL_HANDLE_TAKEN" });
            live.set(k, r.wallet);
          }
        }
        let updated = 0;
        for (const w of wallets) {
          const r = s.wl.get(w);
          if (!r) continue;
          const from = r.status;
          r.status = status;
          if (note !== undefined) r.note = note;
          r.reviewedBy = admin;
          r.reviewedAt = ts;
          r.updatedAt = ts;
          wlLog(w, "review", { from, to: status, note: r.note, admin });
          updated++;
        }
        return updated;
      });
    },
    async wlHistory(wallet = null) {
      return s.wlHistory.filter((h) => wallet === null || h.wallet === wallet).map((h) => ({ ...h }));
    },
    /** Test helper. */
    _state: () => s,
  };
}
