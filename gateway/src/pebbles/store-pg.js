/**
 * Postgres Pebbles store (Neon in production). Same interface as store-memory.js.
 *
 * Migrations run at boot, in order, each once (table pebbles_migrations), inside a transaction
 * holding an advisory lock, so two instances starting together (a Render deploy overlap) do
 * not race. Every statement is safe to re-run.
 */
import pg from "pg";
import { referralCode } from "./codes.js";
import { compareTotals } from "./order.js";

const MIGRATIONS = [
  // 1: initial schema
  `
  CREATE TABLE IF NOT EXISTS pebbles_cursors (chain_id BIGINT PRIMARY KEY, block BIGINT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
  CREATE TABLE IF NOT EXISTS pebbles_seen (chain_id BIGINT NOT NULL, tx_hash TEXT NOT NULL, log_index INT NOT NULL, PRIMARY KEY (chain_id, tx_hash, log_index));
  CREATE TABLE IF NOT EXISTS pebbles_accounts (chain_id BIGINT NOT NULL, account_id TEXT NOT NULL, cosigner TEXT NOT NULL, PRIMARY KEY (chain_id, account_id));
  CREATE TABLE IF NOT EXISTS pebbles_listings (chain_id BIGINT NOT NULL, listing_id TEXT NOT NULL, seller_account TEXT NOT NULL, collection TEXT NOT NULL, price NUMERIC(78,0) NOT NULL, PRIMARY KEY (chain_id, listing_id));
  CREATE TABLE IF NOT EXISTS pebbles_collections (chain_id BIGINT NOT NULL, collection TEXT NOT NULL, creator_account TEXT NOT NULL, PRIMARY KEY (chain_id, collection));
  CREATE TABLE IF NOT EXISTS pebbles_counters (chain_id BIGINT NOT NULL, key TEXT NOT NULL, value BIGINT NOT NULL, PRIMARY KEY (chain_id, key));
  CREATE TABLE IF NOT EXISTS pebbles_wallets (
    chain_id BIGINT NOT NULL, wallet TEXT NOT NULL,
    opened_at BIGINT, active_at BIGINT, referred_by TEXT, bound_at BIGINT, referral_paid BOOLEAN NOT NULL DEFAULT false,
    PRIMARY KEY (chain_id, wallet));
  CREATE INDEX IF NOT EXISTS pebbles_wallets_referrer ON pebbles_wallets (chain_id, referred_by);
  CREATE TABLE IF NOT EXISTS pebbles_codes (code TEXT PRIMARY KEY, wallet TEXT NOT NULL UNIQUE);
  CREATE TABLE IF NOT EXISTS pebbles_ledger (
    id BIGSERIAL PRIMARY KEY, chain_id BIGINT NOT NULL, wallet TEXT NOT NULL, kind TEXT NOT NULL, points INT NOT NULL,
    ref TEXT NOT NULL, event_ts BIGINT NOT NULL, block BIGINT, note TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (chain_id, ref, wallet, kind));
  CREATE INDEX IF NOT EXISTS pebbles_ledger_wallet ON pebbles_ledger (chain_id, wallet, event_ts);
  CREATE TABLE IF NOT EXISTS pebbles_bans (wallet TEXT PRIMARY KEY, reason TEXT NOT NULL, admin TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
  CREATE TABLE IF NOT EXISTS pebbles_lists (chain_id BIGINT NOT NULL, label TEXT NOT NULL, addresses TEXT NOT NULL, updated_by TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (chain_id, label));
  CREATE TABLE IF NOT EXISTS pebbles_snapshots (
    id BIGSERIAL PRIMARY KEY, chain_id BIGINT NOT NULL, name TEXT NOT NULL, params TEXT NOT NULL, addresses TEXT NOT NULL,
    root TEXT NOT NULL, tree TEXT NOT NULL, finalized BOOLEAN NOT NULL DEFAULT false, created_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), finalized_at TIMESTAMPTZ, finalized_by TEXT);
  CREATE TABLE IF NOT EXISTS pebbles_admin_nonces (nonce TEXT PRIMARY KEY, used_at BIGINT NOT NULL);
  CREATE TABLE IF NOT EXISTS pebbles_audit (id BIGSERIAL PRIMARY KEY, admin TEXT, action TEXT NOT NULL, detail TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
  -- A finalized snapshot can be neither changed nor deleted, whatever the code does.
  CREATE OR REPLACE FUNCTION pebbles_snapshot_frozen() RETURNS trigger LANGUAGE plpgsql AS $f$
  BEGIN
    IF OLD.finalized THEN RAISE EXCEPTION 'pebbles snapshot % is finalized', OLD.id; END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END $f$;
  DROP TRIGGER IF EXISTS pebbles_snapshot_frozen ON pebbles_snapshots;
  CREATE TRIGGER pebbles_snapshot_frozen BEFORE UPDATE OR DELETE ON pebbles_snapshots FOR EACH ROW EXECUTE FUNCTION pebbles_snapshot_frozen();
  `,
  // 2: one cursor per deployment (vault|factory) of a chain, so a redeployed testnet is
  //    scanned from its own deployBlock instead of from the old deployment's cursor.
  `
  ALTER TABLE pebbles_cursors ADD COLUMN IF NOT EXISTS deployment TEXT NOT NULL DEFAULT '';
  ALTER TABLE pebbles_cursors DROP CONSTRAINT IF EXISTS pebbles_cursors_pkey;
  ALTER TABLE pebbles_cursors ADD PRIMARY KEY (chain_id, deployment);
  `,
  // 3: Genesis WL applications. Never deleted: triggers refuse DELETE and TRUNCATE on both tables,
  //    and the history is append-only (UPDATE refused too). No route deletes either.
  //    One X handle per live (not rejected) application: rejecting a squatter frees the handle,
  //    since rows can never be deleted.
  `
  CREATE TABLE IF NOT EXISTS pebbles_wl (
    wallet TEXT PRIMARY KEY, x_handle TEXT NOT NULL, x_handle_lc TEXT NOT NULL,
    share_url TEXT NOT NULL, reply_url TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')), note TEXT,
    message TEXT NOT NULL, signature TEXT NOT NULL, ip_hash TEXT,
    created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL, reviewed_by TEXT, reviewed_at BIGINT);
  CREATE UNIQUE INDEX IF NOT EXISTS pebbles_wl_handle_live ON pebbles_wl (x_handle_lc) WHERE status <> 'rejected';
  CREATE INDEX IF NOT EXISTS pebbles_wl_created ON pebbles_wl (created_at, wallet);
  CREATE INDEX IF NOT EXISTS pebbles_wl_ip ON pebbles_wl (ip_hash);
  CREATE TABLE IF NOT EXISTS pebbles_wl_history (
    id BIGSERIAL PRIMARY KEY, wallet TEXT NOT NULL, action TEXT NOT NULL, detail TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
  CREATE INDEX IF NOT EXISTS pebbles_wl_history_wallet ON pebbles_wl_history (wallet, id);
  CREATE OR REPLACE FUNCTION pebbles_wl_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
  BEGIN
    RAISE EXCEPTION 'pebbles WL data is kept forever: % on % refused', TG_OP, TG_TABLE_NAME;
  END $f$;
  DROP TRIGGER IF EXISTS pebbles_wl_keep ON pebbles_wl;
  CREATE TRIGGER pebbles_wl_keep BEFORE DELETE ON pebbles_wl FOR EACH ROW EXECUTE FUNCTION pebbles_wl_keep();
  DROP TRIGGER IF EXISTS pebbles_wl_keep_truncate ON pebbles_wl;
  CREATE TRIGGER pebbles_wl_keep_truncate BEFORE TRUNCATE ON pebbles_wl FOR EACH STATEMENT EXECUTE FUNCTION pebbles_wl_keep();
  DROP TRIGGER IF EXISTS pebbles_wl_history_keep ON pebbles_wl_history;
  CREATE TRIGGER pebbles_wl_history_keep BEFORE UPDATE OR DELETE ON pebbles_wl_history FOR EACH ROW EXECUTE FUNCTION pebbles_wl_keep();
  DROP TRIGGER IF EXISTS pebbles_wl_history_keep_truncate ON pebbles_wl_history;
  CREATE TRIGGER pebbles_wl_history_keep_truncate BEFORE TRUNCATE ON pebbles_wl_history FOR EACH STATEMENT EXECUTE FUNCTION pebbles_wl_keep();
  `,
];

const MIGRATION_LOCK = 4663_46630; // pg_advisory_xact_lock keys
const REFERRAL_LOCK = 4663_46631;

/** ssl: Neon needs TLS with a verified certificate; local databases usually have no TLS. */
export function sslFor(url, env = process.env) {
  if (env.PEBBLES_DB_SSL === "0") return false;
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error("DATABASE_URL is not a valid URL"); // never echo it: it holds a password
  }
  if (env.PEBBLES_DB_SSL !== "1" && (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "")) return false;
  return { rejectUnauthorized: true };
}

export function createPgStore({ databaseUrl, poolMax = 4, log = () => {}, env = process.env }) {
  const ssl = sslFor(databaseUrl, env);
  // A connection string's sslmode would override `ssl`; strip it so the choice above holds.
  const url = new URL(databaseUrl);
  for (const p of ["sslmode", "ssl", "sslrootcert", "channel_binding"]) url.searchParams.delete(p);
  const pool = new pg.Pool({
    connectionString: url.toString(),
    ssl,
    max: poolMax,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    // No statement_timeout startup parameter: Neon's pooled (-pooler, PgBouncer) endpoints refuse
    // it ("unsupported startup parameter"). Transactions set it with SET LOCAL instead, and
    // query_timeout bounds every query on the client side.
    query_timeout: 25_000,
    application_name: "qwaddle-pebbles",
  });
  // An idle client losing its connection (Neon suspends idle computes) must not crash the process.
  pool.on("error", (err) => log(JSON.stringify({ t: "pebbles-db", msg: String(err?.message ?? err).slice(0, 200) })));

  const q = (text, params) => pool.query(text, params);

  async function transaction(fn) {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SET LOCAL statement_timeout = 20000");
      const out = await fn(c);
      await c.query("COMMIT");
      return out;
    } catch (err) {
      await c.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      c.release();
    }
  }

  function txApi(c, chainId) {
    const one = async (text, params) => (await c.query(text, params)).rows[0] ?? null;
    return {
      /** Serializes referral binds (cycle checks) across connections, until the tx ends. */
      async lockReferrals() {
        await c.query("SELECT pg_advisory_xact_lock($1)", [REFERRAL_LOCK]);
      },
      async markSeen(txHash, logIndex) {
        const r = await c.query("INSERT INTO pebbles_seen (chain_id, tx_hash, log_index) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [chainId, txHash, logIndex]);
        return r.rowCount === 1;
      },
      async getCosigner(account) {
        return (await one("SELECT cosigner FROM pebbles_accounts WHERE chain_id=$1 AND account_id=$2", [chainId, account]))?.cosigner ?? null;
      },
      async setCosigner(account, wallet) {
        await c.query(
          "INSERT INTO pebbles_accounts (chain_id, account_id, cosigner) VALUES ($1,$2,$3) ON CONFLICT (chain_id, account_id) DO UPDATE SET cosigner=EXCLUDED.cosigner",
          [chainId, account, wallet],
        );
      },
      async putListing(id, l) {
        await c.query(
          `INSERT INTO pebbles_listings (chain_id, listing_id, seller_account, collection, price) VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (chain_id, listing_id) DO UPDATE SET seller_account=EXCLUDED.seller_account, collection=EXCLUDED.collection, price=EXCLUDED.price`,
          [chainId, id, l.seller, l.collection, l.price],
        );
      },
      async getListing(id) {
        const r = await one("SELECT seller_account, collection, price::text AS price FROM pebbles_listings WHERE chain_id=$1 AND listing_id=$2", [chainId, id]);
        return r ? { seller: r.seller_account, collection: r.collection, price: r.price } : null;
      },
      async putCollection(addr, creatorAccount) {
        await c.query("INSERT INTO pebbles_collections (chain_id, collection, creator_account) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [chainId, addr, creatorAccount]);
      },
      async getCollection(addr) {
        const r = await one("SELECT creator_account FROM pebbles_collections WHERE chain_id=$1 AND collection=$2", [chainId, addr]);
        return r ? { creatorAccount: r.creator_account } : null;
      },
      async getCounter(key) {
        const r = await one("SELECT value FROM pebbles_counters WHERE chain_id=$1 AND key=$2", [chainId, key]);
        return r ? Number(r.value) : 0;
      },
      async addCounter(key, delta) {
        await c.query(
          "INSERT INTO pebbles_counters (chain_id, key, value) VALUES ($1,$2,$3) ON CONFLICT (chain_id, key) DO UPDATE SET value = pebbles_counters.value + EXCLUDED.value",
          [chainId, key, delta],
        );
      },
      /** Adds 1 to a counter only while it is below `limit`; true when it did. Atomic: the row lock of the upsert serializes concurrent callers. */
      async takeCounter(key, limit) {
        const r = await c.query(
          `INSERT INTO pebbles_counters AS t (chain_id, key, value) SELECT $1, $2, 1 WHERE $3::bigint > 0
           ON CONFLICT (chain_id, key) DO UPDATE SET value = t.value + 1 WHERE t.value < $3::bigint`,
          [chainId, key, limit],
        );
        return r.rowCount === 1;
      },
      async getWallet(wallet) {
        return walletRow(await one("SELECT * FROM pebbles_wallets WHERE chain_id=$1 AND wallet=$2", [chainId, wallet]));
      },
      async setOpened(wallet, ts) {
        await c.query("INSERT INTO pebbles_wallets (chain_id, wallet) VALUES ($1,$2) ON CONFLICT DO NOTHING", [chainId, wallet]);
        const r = await c.query("UPDATE pebbles_wallets SET opened_at=$3 WHERE chain_id=$1 AND wallet=$2 AND opened_at IS NULL", [chainId, wallet, ts]);
        return r.rowCount === 1;
      },
      async setActive(wallet, ts) {
        await c.query(
          `INSERT INTO pebbles_wallets (chain_id, wallet, active_at) VALUES ($1,$2,$3)
           ON CONFLICT (chain_id, wallet) DO UPDATE SET active_at = COALESCE(pebbles_wallets.active_at, EXCLUDED.active_at)`,
          [chainId, wallet, ts],
        );
      },
      async ensureCode(wallet) {
        const code = referralCode(wallet);
        await c.query("INSERT INTO pebbles_codes (code, wallet) VALUES ($1,$2) ON CONFLICT DO NOTHING", [code, wallet]);
        const owner = (await one("SELECT wallet FROM pebbles_codes WHERE code=$1", [code]))?.wallet;
        if (owner !== wallet) throw new Error("referral code collision");
        return code;
      },
      async codeOwner(code) {
        return (await one("SELECT wallet FROM pebbles_codes WHERE code=$1", [code]))?.wallet ?? null;
      },
      async bindReferral(wallet, referrer, ts) {
        await c.query("INSERT INTO pebbles_wallets (chain_id, wallet) VALUES ($1,$2) ON CONFLICT DO NOTHING", [chainId, wallet]);
        const r = await c.query("UPDATE pebbles_wallets SET referred_by=$3, bound_at=$4 WHERE chain_id=$1 AND wallet=$2 AND referred_by IS NULL", [chainId, wallet, referrer, ts]);
        return r.rowCount === 1;
      },
      async payReferral(wallet, windowSec) {
        // A bind made after the window (accepted while the indexer lagged) never pays.
        const r = await one(
          `UPDATE pebbles_wallets SET referral_paid = true
           WHERE chain_id=$1 AND wallet=$2 AND NOT referral_paid AND referred_by IS NOT NULL AND opened_at IS NOT NULL AND active_at IS NOT NULL
             AND (bound_at IS NULL OR bound_at <= opened_at + $3::bigint)
           RETURNING referred_by, GREATEST(opened_at, active_at, COALESCE(bound_at, 0)) AS ts`,
          [chainId, wallet, windowSec],
        );
        return r ? { referrer: r.referred_by, ts: Number(r.ts) } : null;
      },
      async award({ wallet, kind, points, ref, ts, block = null, note = null }) {
        const r = await c.query(
          `INSERT INTO pebbles_ledger (chain_id, wallet, kind, points, ref, event_ts, block, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           ON CONFLICT (chain_id, ref, wallet, kind) DO NOTHING`,
          [chainId, wallet, kind, points, ref, ts, block, note],
        );
        return r.rowCount === 1;
      },
    };
  }

  function walletRow(r) {
    if (!r) return null;
    return {
      openedAt: r.opened_at === null ? null : Number(r.opened_at),
      activeAt: r.active_at === null ? null : Number(r.active_at),
      referredBy: r.referred_by,
      boundAt: r.bound_at === null ? null : Number(r.bound_at),
      paid: r.referral_paid,
    };
  }

  function wlRow(r) {
    if (!r) return null;
    const out = {
      wallet: r.wallet,
      xHandle: r.x_handle,
      status: r.status,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
      shareUrl: r.share_url,
      replyUrl: r.reply_url,
      note: r.note,
      reviewedBy: r.reviewed_by,
      reviewedAt: r.reviewed_at === null ? null : Number(r.reviewed_at),
      ipHash: r.ip_hash,
      message: r.message,
      signature: r.signature,
    };
    if (r.same_ip !== undefined) out.sameIp = Number(r.same_ip);
    return out;
  }

  const isHandleTaken = (err) => err?.code === "23505" && err.constraint === "pebbles_wl_handle_live";

  const wlLog = (c, wallet, action, detail) => c.query("INSERT INTO pebbles_wl_history (wallet, action, detail) VALUES ($1,$2,$3)", [wallet, action, JSON.stringify(detail ?? null)]);

  const cutoffParam = (cutoff) => (cutoff === null || cutoff === undefined ? null : String(cutoff));

  return {
    kind: "pg",
    pool,
    async init() {
      await transaction(async (c) => {
        await c.query("SELECT pg_advisory_xact_lock($1)", [MIGRATION_LOCK]);
        await c.query("CREATE TABLE IF NOT EXISTS pebbles_migrations (id INT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())");
        const done = new Set((await c.query("SELECT id FROM pebbles_migrations")).rows.map((r) => r.id));
        for (let i = 0; i < MIGRATIONS.length; i++) {
          if (done.has(i + 1)) continue;
          await c.query(MIGRATIONS[i]);
          await c.query("INSERT INTO pebbles_migrations (id) VALUES ($1)", [i + 1]);
        }
      });
    },
    close: () => pool.end(),
    async getCursor(chainId, deployment = "") {
      const r = (await q("SELECT block FROM pebbles_cursors WHERE chain_id=$1 AND deployment=$2", [chainId, deployment])).rows[0];
      return r ? Number(r.block) : null;
    },
    async flushCursor(chainId, block, deployment = "") {
      await q(
        `INSERT INTO pebbles_cursors (chain_id, deployment, block) VALUES ($1,$3,$2)
         ON CONFLICT (chain_id, deployment) DO UPDATE SET block = GREATEST(pebbles_cursors.block, EXCLUDED.block), updated_at = now()`,
        [chainId, block, deployment],
      );
    },
    indexChunk(chainId, toBlock, fn, deployment = "") {
      return transaction(async (c) => {
        // The cursor row lock serializes chunk transactions of a chain across instances.
        await c.query("INSERT INTO pebbles_cursors (chain_id, deployment, block) VALUES ($1, $2, -1) ON CONFLICT DO NOTHING", [chainId, deployment]);
        const cur = Number((await c.query("SELECT block FROM pebbles_cursors WHERE chain_id=$1 AND deployment=$2 FOR UPDATE", [chainId, deployment])).rows[0].block);
        if (cur >= toBlock) return { applied: false, cursor: cur };
        await fn(txApi(c, chainId));
        await c.query("UPDATE pebbles_cursors SET block=$3, updated_at=now() WHERE chain_id=$1 AND deployment=$2", [chainId, deployment, toBlock]);
        return { applied: true, cursor: toBlock };
      });
    },
    tx(chainId, fn) {
      return transaction((c) => fn(txApi(c, chainId)));
    },
    async totals(chainId, cutoff = null) {
      const r = await q(
        `SELECT l.wallet, SUM(l.points)::bigint AS pebbles, MAX(l.event_ts) AS last_ts, (b.wallet IS NOT NULL) AS banned
         FROM pebbles_ledger l LEFT JOIN pebbles_bans b ON b.wallet = l.wallet
         WHERE l.chain_id=$1 AND ($2::bigint IS NULL OR l.event_ts < $2::bigint)
         GROUP BY l.wallet, b.wallet`,
        [chainId, cutoffParam(cutoff)],
      );
      return r.rows.map((x) => ({ wallet: x.wallet, pebbles: Number(x.pebbles), lastTs: Number(x.last_ts), banned: x.banned })).sort(compareTotals);
    },
    async breakdown(chainId, cutoff = null, wallets = null) {
      const r = await q(
        `SELECT wallet, kind, SUM(points)::bigint AS pts FROM pebbles_ledger
         WHERE chain_id=$1 AND ($2::bigint IS NULL OR event_ts < $2::bigint) AND ($3::text[] IS NULL OR wallet = ANY($3::text[]))
         GROUP BY wallet, kind`,
        [chainId, cutoffParam(cutoff), wallets],
      );
      const out = new Map();
      for (const x of r.rows) {
        const b = out.get(x.wallet) ?? {};
        b[x.kind] = Number(x.pts);
        out.set(x.wallet, b);
      }
      return out;
    },
    async recentAwards(chainId, wallet, limit = 20) {
      const r = await q("SELECT kind, points, ref, event_ts, block, note FROM pebbles_ledger WHERE chain_id=$1 AND wallet=$2 ORDER BY event_ts DESC, id DESC LIMIT $3", [chainId, wallet, limit]);
      return r.rows.map((x) => ({ kind: x.kind, points: x.points, ref: x.ref, ts: Number(x.event_ts), block: x.block === null ? null : Number(x.block), note: x.note }));
    },
    async walletInfo(chainId, wallet) {
      return walletRow((await q("SELECT * FROM pebbles_wallets WHERE chain_id=$1 AND wallet=$2", [chainId, wallet])).rows[0]);
    },
    async setBan(wallet, reason, admin) {
      await q("INSERT INTO pebbles_bans (wallet, reason, admin) VALUES ($1,$2,$3) ON CONFLICT (wallet) DO UPDATE SET reason=EXCLUDED.reason, admin=EXCLUDED.admin, created_at=now()", [wallet, reason, admin]);
    },
    async removeBan(wallet) {
      return (await q("DELETE FROM pebbles_bans WHERE wallet=$1", [wallet])).rowCount === 1;
    },
    async bans() {
      return (await q("SELECT wallet, reason, admin, created_at FROM pebbles_bans ORDER BY created_at DESC")).rows.map((r) => ({ wallet: r.wallet, reason: r.reason, admin: r.admin, at: r.created_at.getTime() }));
    },
    async setList(chainId, label, addresses, admin) {
      if (!addresses.length) await q("DELETE FROM pebbles_lists WHERE chain_id=$1 AND label=$2", [chainId, label]);
      else
        await q(
          `INSERT INTO pebbles_lists (chain_id, label, addresses, updated_by) VALUES ($1,$2,$3,$4)
           ON CONFLICT (chain_id, label) DO UPDATE SET addresses=EXCLUDED.addresses, updated_by=EXCLUDED.updated_by, updated_at=now()`,
          [chainId, label, JSON.stringify(addresses), admin],
        );
    },
    async getLists(chainId) {
      const r = await q("SELECT label, addresses, updated_by, updated_at FROM pebbles_lists WHERE chain_id=$1 ORDER BY label", [chainId]);
      return r.rows.map((x) => ({ chainId, label: x.label, addresses: JSON.parse(x.addresses), updatedBy: x.updated_by, updatedAt: x.updated_at.getTime() }));
    },
    async createSnapshot(row) {
      const r = await q(
        "INSERT INTO pebbles_snapshots (chain_id, name, params, addresses, root, tree, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id",
        [row.chainId, row.name, JSON.stringify(row.params), JSON.stringify(row.addresses), row.root, JSON.stringify(row.tree), row.createdBy],
      );
      return Number(r.rows[0].id);
    },
    async getSnapshot(id) {
      const x = (await q("SELECT * FROM pebbles_snapshots WHERE id=$1", [id])).rows[0];
      if (!x) return null;
      return {
        id: Number(x.id),
        chainId: Number(x.chain_id),
        name: x.name,
        params: JSON.parse(x.params),
        addresses: JSON.parse(x.addresses),
        root: x.root,
        tree: JSON.parse(x.tree),
        finalized: x.finalized,
        createdBy: x.created_by,
        createdAt: x.created_at.getTime(),
        finalizedAt: x.finalized_at ? x.finalized_at.getTime() : null,
        finalizedBy: x.finalized_by,
      };
    },
    async listSnapshots(chainId) {
      const r = await q(
        "SELECT id, chain_id, name, root, finalized, created_at, created_by, finalized_at, json_array_length(addresses::json) AS count FROM pebbles_snapshots WHERE chain_id=$1 ORDER BY id",
        [chainId],
      );
      return r.rows.map((x) => ({
        id: Number(x.id),
        chainId: Number(x.chain_id),
        name: x.name,
        root: x.root,
        finalized: x.finalized,
        createdAt: x.created_at.getTime(),
        createdBy: x.created_by,
        finalizedAt: x.finalized_at ? x.finalized_at.getTime() : null,
        count: Number(x.count),
      }));
    },
    async finalizeSnapshot(id, admin) {
      const r = await q("UPDATE pebbles_snapshots SET finalized=true, finalized_at=now(), finalized_by=$2 WHERE id=$1 AND NOT finalized", [id, admin]);
      return r.rowCount === 1;
    },
    async deleteSnapshot(id) {
      const r = await q("DELETE FROM pebbles_snapshots WHERE id=$1 AND NOT finalized", [id]);
      return r.rowCount === 1;
    },
    async useNonce(nonce, nowSec) {
      return (await q("INSERT INTO pebbles_admin_nonces (nonce, used_at) VALUES ($1,$2) ON CONFLICT DO NOTHING", [nonce, nowSec])).rowCount === 1;
    },
    async pruneNonces(beforeSec) {
      await q("DELETE FROM pebbles_admin_nonces WHERE used_at < $1", [beforeSec]);
    },
    async audit(admin, action, detail) {
      await q("INSERT INTO pebbles_audit (admin, action, detail) VALUES ($1,$2,$3)", [admin, action, JSON.stringify(detail ?? null)]);
    },
    async auditLog(limit = 100) {
      const r = await q("SELECT id, admin, action, detail, created_at FROM pebbles_audit ORDER BY id DESC LIMIT $1", [limit]);
      return r.rows.map((x) => ({ id: Number(x.id), admin: x.admin, action: x.action, detail: x.detail, at: x.created_at.getTime() }));
    },
    async wlApply(a) {
      try {
        return await transaction(async (c) => {
          const vals = [a.wallet, a.xHandle, a.xHandle.toLowerCase(), a.shareUrl, a.replyUrl, a.message, a.signature, a.ipHash ?? null, a.ts];
          const ins = await c.query(
            `INSERT INTO pebbles_wl (wallet, x_handle, x_handle_lc, share_url, reply_url, message, signature, ip_hash, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9) ON CONFLICT (wallet) DO NOTHING RETURNING *`,
            vals,
          );
          const logDetail = { xHandle: a.xHandle, shareUrl: a.shareUrl, replyUrl: a.replyUrl, ipHash: a.ipHash ?? null };
          if (ins.rows[0]) {
            await wlLog(c, a.wallet, "apply", logDetail);
            return { row: wlRow(ins.rows[0]) };
          }
          const cur = (await c.query("SELECT status, x_handle_lc FROM pebbles_wl WHERE wallet=$1 FOR UPDATE", [a.wallet])).rows[0];
          if (cur.status !== "pending") return { conflict: "reviewed" };
          // Unsigned re-applies keep the handle (nobody can take over another wallet's application).
          if (a.sameHandleOnly && cur.x_handle_lc !== a.xHandle.toLowerCase()) return { conflict: "wallet" };
          const up = await c.query(
            `UPDATE pebbles_wl SET x_handle=$2, x_handle_lc=$3, share_url=$4, reply_url=$5, message=$6, signature=$7, ip_hash=$8, updated_at=$9
             WHERE wallet=$1 RETURNING *`,
            vals,
          );
          await wlLog(c, a.wallet, "update", logDetail);
          return { row: wlRow(up.rows[0]) };
        });
      } catch (err) {
        // The partial UNIQUE index on x_handle_lc makes the one-handle-one-wallet rule race-safe.
        if (isHandleTaken(err)) return { conflict: "handle" };
        throw err;
      }
    },
    async wlGet(wallet) {
      return wlRow((await q("SELECT * FROM pebbles_wl WHERE wallet=$1", [wallet])).rows[0]);
    },
    async wlList({ status = null, q: search = null, limit = null, offset = 0 } = {}) {
      const where = "($1::text IS NULL OR status=$1) AND ($2::text IS NULL OR strpos(wallet, $2) > 0 OR strpos(x_handle_lc, $2) > 0)";
      const [rows, total, counts] = await Promise.all([
        q(
          `SELECT w.*, CASE WHEN w.ip_hash IS NULL THEN 1 ELSE (SELECT count(*) FROM pebbles_wl s WHERE s.ip_hash = w.ip_hash) END AS same_ip
           FROM pebbles_wl w WHERE ${where} ORDER BY created_at, wallet LIMIT $3 OFFSET $4`,
          [status, search, limit, offset],
        ),
        q(`SELECT count(*) AS n FROM pebbles_wl WHERE ${where}`, [status, search]),
        q("SELECT status, count(*) AS n FROM pebbles_wl GROUP BY status"),
      ]);
      const c = { pending: 0, approved: 0, rejected: 0 };
      for (const r of counts.rows) c[r.status] = Number(r.n);
      return { total: Number(total.rows[0].n), counts: c, rows: rows.rows.map(wlRow) };
    },
    async wlReview(wallets, status, note, admin, ts) {
      try {
        return await transaction(async (c) => {
          const r = await c.query(
            `WITH old AS (SELECT wallet, status FROM pebbles_wl WHERE wallet = ANY($1::text[]) FOR UPDATE)
             UPDATE pebbles_wl w SET status=$2, note=CASE WHEN $3::boolean THEN $4 ELSE w.note END, reviewed_by=$5, reviewed_at=$6, updated_at=$6
             FROM old WHERE w.wallet = old.wallet RETURNING w.wallet, old.status AS from_status, w.note`,
            [wallets, status, note !== undefined, note ?? null, admin, ts],
          );
          for (const x of r.rows) await wlLog(c, x.wallet, "review", { from: x.from_status, to: status, note: x.note, admin });
          return r.rowCount;
        });
      } catch (err) {
        // Un-rejecting a row whose X handle another live application now holds: nothing is changed.
        if (isHandleTaken(err)) throw Object.assign(new Error("an X handle in this review is held by another live application"), { code: "WL_HANDLE_TAKEN" });
        throw err;
      }
    },
    async wlHistory(wallet = null) {
      const r = await q("SELECT id, wallet, action, detail, created_at FROM pebbles_wl_history WHERE $1::text IS NULL OR wallet=$1 ORDER BY id", [wallet]);
      return r.rows.map((x) => ({ id: Number(x.id), wallet: x.wallet, action: x.action, detail: x.detail, at: x.created_at.getTime() }));
    },
    /** Tests only: removes every Pebbles table. */
    async _dropAll() {
      await q(
        "DROP TABLE IF EXISTS pebbles_migrations, pebbles_cursors, pebbles_seen, pebbles_accounts, pebbles_listings, pebbles_collections, pebbles_counters, pebbles_wallets, pebbles_codes, pebbles_ledger, pebbles_bans, pebbles_lists, pebbles_snapshots, pebbles_admin_nonces, pebbles_audit, pebbles_wl, pebbles_wl_history CASCADE; DROP FUNCTION IF EXISTS pebbles_snapshot_frozen() CASCADE; DROP FUNCTION IF EXISTS pebbles_wl_keep() CASCADE;",
      );
    },
  };
}
