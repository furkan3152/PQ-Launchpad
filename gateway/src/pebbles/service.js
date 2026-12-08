/**
 * The Pebbles service: store + indexers + HTTP API under /pebbles/*. Created by server.js only
 * when DATABASE_URL is set (tests pass their own store). Until the database is reachable and
 * migrated, every route answers 503; the RPC proxy is never affected.
 */
import { randomUUID } from "node:crypto";
import { RULES, KINDS, rulesJson } from "./rules.js";
import { referralCode, ADDRESS_RE } from "./codes.js";
import { createIndexer } from "./indexer.js";
import { settleReferral } from "./engine.js";
import { freshness, signerOf, parseReferral, parseAdmin, issueToken, verifyToken, referralMessage, adminMessage } from "./sig.js";
import { buildClaimList, merkle, proofsFromDump } from "./merkle.js";

const JSON_HEADERS = { "content-type": "application/json", "cache-control": "no-store" };
const LABEL_RE = /^[A-Za-z0-9 _.:-]{1,64}$/;
/** Event winners list that claim lists include by default. */
export const DEFAULT_EVENT_LABEL = "event";

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const bad = (msg) => new HttpError(400, msg);

export function createPebbles({ cfg, store, fetchImpl = fetch, log = (l) => console.log(l), now = Date.now, startIndexers = true }) {
  const nowSec = () => Math.floor(now() / 1000);
  const chainIds = new Set(cfg.chains.map((c) => c.chainId));
  const indexers = cfg.chains.map((chain) => createIndexer({ store, chain, cfg, fetchImpl, log, now }));
  let ready = false;
  let stopped = false;
  let initTimer = null;
  let initPromise = null;
  const totalsCache = new Map(); // `${chain}|${cutoff}` -> { at, promise }
  const finalCache = new Map(); // finalized snapshot id -> { id, chainId, name, root, proofs }

  async function init() {
    let attempt = 0;
    while (!stopped) {
      try {
        await store.init();
        ready = true;
        log(JSON.stringify({ t: "pebbles", ready: true, store: store.kind, chains: cfg.chains.map((c) => c.chainId), admin: cfg.adminDisabled ? `off: ${cfg.adminDisabled}` : "on" }));
        if (startIndexers) for (const ix of indexers) ix.start();
        const prune = setInterval(() => store.pruneNonces(nowSec() - 3600).catch(() => {}), 15 * 60_000);
        prune.unref?.();
        initTimer = prune;
        return;
      } catch (err) {
        attempt++;
        const delay = Math.min(60_000, 2000 * 2 ** Math.min(attempt, 5));
        log(JSON.stringify({ t: "pebbles", error: `database init: ${String(err?.message ?? err).slice(0, 160)}`, retryInMs: delay }));
        await new Promise((r) => setTimeout(r, delay).unref?.());
      }
    }
  }

  // ------------------------------------------------------------------ helpers

  function chainParam(v, fallback = cfg.chains[0]?.chainId ?? cfg.seasons.testnet1.chainId) {
    const id = v === undefined || v === null || v === "" ? fallback : Number(v);
    if (!Number.isSafeInteger(id) || !(chainIds.has(id) || id === cfg.seasons.testnet1.chainId)) throw bad("unknown chain");
    return id;
  }

  /** The chain a season belongs to (the default chain when none is given), else the default. */
  function seasonChain(season) {
    return season && Object.hasOwn(cfg.seasons, season) ? cfg.seasons[season].chainId : undefined;
  }

  /** null (all time) or the season's end timestamp; checks the season belongs to the chain. */
  function seasonCutoff(season, chainId) {
    if (season === undefined || season === null || season === "" || season === "all") return null;
    if (!Object.hasOwn(cfg.seasons, season)) throw bad("unknown season");
    const s = cfg.seasons[season];
    if (s.chainId !== chainId) throw bad("season belongs to another chain");
    return s.endTs;
  }

  function intParam(v, def, min, max) {
    if (v === undefined || v === null || v === "") return def;
    const n = Number(v);
    if (!Number.isSafeInteger(n) || n < min || n > max) throw bad("bad number");
    return n;
  }

  function address(v) {
    if (typeof v !== "string" || !ADDRESS_RE.test(v)) throw bad("bad address");
    return v.toLowerCase();
  }

  function totals(chainId, cutoff) {
    const key = `${chainId}|${cutoff}`;
    const hit = totalsCache.get(key);
    if (hit && now() - hit.at < cfg.cacheMs) return hit.promise;
    const promise = store.totals(chainId, cutoff);
    totalsCache.set(key, { at: now(), promise });
    promise.catch(() => totalsCache.delete(key));
    return promise;
  }
  const invalidate = () => totalsCache.clear();

  /** Leaderboard rows: unbanned wallets with Pebbles > 0, ranked 1.. */
  async function board(chainId, cutoff) {
    const rows = (await totals(chainId, cutoff)).filter((t) => !t.banned && t.pebbles > 0);
    return rows;
  }

  function send(res, status, body, cors, headers = {}) {
    const text = typeof body === "string" ? body : JSON.stringify(body);
    res.writeHead(status, { ...JSON_HEADERS, "content-length": Buffer.byteLength(text), ...cors, ...headers });
    res.end(text);
  }

  function readJson(req, limit = 256 * 1024) {
    return new Promise((resolve, reject) => {
      if (Number(req.headers["content-length"]) > limit) return reject(new HttpError(413, "body too large"));
      const chunks = [];
      let size = 0;
      req.on("data", (c) => {
        size += c.length;
        if (size > limit) {
          reject(new HttpError(413, "body too large"));
          req.destroy();
          return;
        }
        chunks.push(c);
      });
      req.on("end", () => {
        try {
          const v = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error();
          resolve(v);
        } catch {
          reject(bad("body must be a JSON object"));
        }
      });
      req.on("error", reject);
    });
  }

  // ------------------------------------------------------------------ public

  function configJson() {
    return {
      name: "Pebbles",
      rules: rulesJson(),
      kinds: KINDS,
      chains: cfg.chains.map((c) => ({ chainId: c.chainId, name: c.name })),
      seasons: Object.fromEntries(Object.entries(cfg.seasons).map(([k, v]) => [k, { chainId: v.chainId, endTs: v.endTs, endIso: new Date(v.endTs * 1000).toISOString() }])),
      referralMessage: referralMessage({ chainId: "<chainId>", wallet: "<wallet>", code: "<code>", issued: "<ISO 8601 UTC>" }),
      adminMessage: adminMessage({ issued: "<ISO 8601 UTC>", nonce: "<16-128 chars A-Za-z0-9_->" }),
    };
  }

  async function walletJson(chainId, wallet, season) {
    const cutoff = seasonCutoff(season, chainId);
    const all = await totals(chainId, cutoff);
    const mine = all.find((t) => t.wallet === wallet);
    const rows = all.filter((t) => !t.banned && t.pebbles > 0);
    const idx = rows.findIndex((t) => t.wallet === wallet);
    const [bd, recent, info] = await Promise.all([store.breakdown(chainId, cutoff, [wallet]), store.recentAwards(chainId, wallet, 20), store.walletInfo(chainId, wallet)]);
    const openedAt = info?.openedAt ?? null;
    const bindDeadline = openedAt === null ? null : openedAt + RULES.referralBindWindowSec;
    // The total comes from the same uncached read as the breakdown, so a fresh award never shows
    // as "0 Pebbles" next to a filled breakdown while the leaderboard totals cache is still warm.
    const breakdown = bd.get(wallet) ?? {};
    const sum = Object.values(breakdown).reduce((a, v) => a + Number(v || 0), 0);
    return {
      chainId,
      wallet,
      season: season || "all",
      pebbles: Object.keys(breakdown).length ? sum : mine?.pebbles ?? 0,
      rank: idx >= 0 ? idx + 1 : null,
      ranked: rows.length,
      banned: mine?.banned ?? false,
      breakdown,
      referralCode: referralCode(wallet),
      referredBy: info?.referredBy ?? null,
      referralPaid: info?.paid ?? false,
      openedAt,
      canBindReferral: !info?.referredBy && (bindDeadline === null || nowSec() <= bindDeadline),
      bindDeadline,
      recent,
    };
  }

  async function bindReferral(body) {
    const { message, signature } = body;
    const m = parseReferral(message);
    if (!m) throw bad("message is not a Qwaddle referral message");
    if (!chainIds.has(m.chainId)) throw bad("unknown chain");
    const fresh = freshness(m.issued, nowSec());
    if (fresh !== "fresh") throw bad(`issued time is ${fresh}`);
    const signer = await signerOf(message, signature);
    if (!signer || signer !== m.wallet) throw new HttpError(401, "signature does not match the wallet");
    const t = nowSec();
    return store.tx(m.chainId, async (tx) => {
      await tx.lockReferrals?.();
      const referrer = await tx.codeOwner(m.code);
      if (!referrer) throw new HttpError(404, "unknown referral code");
      if (referrer === m.wallet) throw bad("a wallet cannot refer itself");
      const ref = await tx.getWallet(referrer);
      if (!ref || ref.openedAt === null) throw bad("the referrer has no PQ account on this chain");
      const me = await tx.getWallet(m.wallet);
      if (me?.referredBy) throw new HttpError(409, "a referrer is already set");
      if (me?.openedAt !== null && me?.openedAt !== undefined && t - me.openedAt > RULES.referralBindWindowSec) throw new HttpError(409, "the 24 h window after opening the account has passed");
      // No cycles: walk up the referrer's chain.
      let x = ref;
      for (let depth = 0; x?.referredBy && depth < 256; depth++) {
        if (x.referredBy === m.wallet) throw bad("referral cycle");
        x = await tx.getWallet(x.referredBy);
      }
      if (!(await tx.bindReferral(m.wallet, referrer, t))) throw new HttpError(409, "a referrer is already set");
      const paid = await settleReferral(tx, m.wallet);
      return { ok: true, chainId: m.chainId, wallet: m.wallet, referredBy: referrer, paid };
    });
  }

  // ------------------------------------------------------------------ admin

  function admin(req) {
    if (cfg.adminDisabled) throw new HttpError(503, "admin is disabled on this server");
    const h = req.headers.authorization ?? "";
    const token = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
    const who = verifyToken(cfg.adminSecret, token, nowSec(), cfg.adminWallets);
    if (!who) throw new HttpError(401, "admin token missing, invalid or expired");
    return who;
  }

  async function login(body) {
    if (cfg.adminDisabled) throw new HttpError(503, "admin is disabled on this server");
    const m = parseAdmin(body.message);
    if (!m) throw bad("message is not a Qwaddle admin message");
    const fresh = freshness(m.issued, nowSec());
    if (fresh !== "fresh") throw new HttpError(401, `issued time is ${fresh}`);
    const signer = await signerOf(body.message, body.signature);
    if (!signer || !cfg.adminWallets.has(signer)) throw new HttpError(401, "not an admin signature");
    if (!(await store.useNonce(m.nonce, nowSec()))) throw new HttpError(401, "nonce already used");
    await store.audit(signer, "login", null);
    return { admin: signer, ...issueToken(cfg.adminSecret, signer, nowSec(), cfg.adminTokenTtlSec) };
  }

  async function adminWallets(chainId, cutoff, q, limit, offset, banned) {
    let rows = await totals(chainId, cutoff);
    if (banned === "only") rows = rows.filter((r) => r.banned);
    else if (banned === "exclude") rows = rows.filter((r) => !r.banned);
    const ranked = new Map(rows.filter((r) => !r.banned && r.pebbles > 0).map((r, i) => [r.wallet, i + 1]));
    if (q) rows = rows.filter((r) => r.wallet.includes(q));
    const page = rows.slice(offset, offset + limit);
    const bd = await store.breakdown(chainId, cutoff, page.map((r) => r.wallet));
    return { total: rows.length, rows: page.map((r) => ({ rank: ranked.get(r.wallet) ?? null, wallet: r.wallet, pebbles: r.pebbles, banned: r.banned, lastTs: r.lastTs, breakdown: bd.get(r.wallet) ?? {} })) };
  }

  async function exportCsv(chainId, cutoff) {
    const rows = await board(chainId, cutoff);
    const bd = await store.breakdown(chainId, cutoff, null);
    const lines = [["rank", "wallet", "pebbles", ...KINDS].join(",")];
    rows.forEach((r, i) => {
      const b = bd.get(r.wallet) ?? {};
      lines.push([i + 1, r.wallet, r.pebbles, ...KINDS.map((k) => b[k] ?? 0)].join(","));
    });
    return lines.join("\n") + "\n";
  }

  async function buildSnapshot(who, body) {
    const season = body.season === undefined ? "testnet1" : body.season;
    const chainId = chainParam(body.chain, season && Object.hasOwn(cfg.seasons, season) ? cfg.seasons[season].chainId : undefined);
    const cutoff = seasonCutoff(season, chainId);
    const top = intParam(body.top, 111, 0, 10_000);
    const lists = await store.getLists(chainId);
    const known = lists.map((l) => l.label);
    const labelList = (v, field) => {
      if (v === undefined) return [];
      if (!Array.isArray(v) || !v.every((l) => typeof l === "string")) throw bad(`${field} must be a list of strings`);
      for (const l of v) if (!known.includes(l)) throw bad(`unknown list ${l.slice(0, 64)}`);
      return [...new Set(v)];
    };
    // labels: event lists ADDED to the claim list. Default: none. The mainnet Genesis plan is
    // top 111 by testnet Pebbles claiming with claimReserve; event winners are minted by the team
    // (reserveMint) and are not in the claim list. excludeLabels: lists whose wallets are skipped
    // when taking the top N.
    const excludeLabels = labelList(body.excludeLabels, "excludeLabels");
    const labels = body.labels === undefined ? [] : labelList(body.labels, "labels");
    const both = labels.filter((l) => excludeLabels.includes(l));
    if (both.length) throw bad(`list ${both[0].slice(0, 64)} is in both labels and excludeLabels`);
    const name = body.name === undefined ? `${season || "all"}-${new Date(now()).toISOString().slice(0, 16)}` : String(body.name);
    if (!LABEL_RE.test(name)) throw bad("bad name");
    const banned = new Set((await store.bans()).map((b) => b.wallet));
    const all = await store.totals(chainId, cutoff); // fresh, not cached
    const winners = lists.filter((l) => labels.includes(l.label));
    const skip = new Set(lists.filter((l) => excludeLabels.includes(l.label)).flatMap((l) => l.addresses.map((a) => a.toLowerCase())));
    const claim = buildClaimList({ totals: all, winners, top, banned, skip });
    if (!claim.addresses.length) throw bad("the claim list would be empty");
    const tree = merkle(claim.addresses);
    const params = { season: season || "all", cutoff, top, labels, excludeLabels, builtAt: nowSec(), fromBoard: claim.fromBoard.length, winners: claim.winnersCount, excluded: claim.excluded };
    const id = await store.createSnapshot({ chainId, name, params, addresses: claim.addresses, root: tree.root, tree: tree.dump, createdBy: who });
    await store.audit(who, "snapshot", { id, chainId, name, root: tree.root, count: claim.addresses.length });
    log(JSON.stringify({ t: "pebbles", snapshot: id, chainId, count: claim.addresses.length, fromBoard: claim.fromBoard.length, winners: claim.winnersCount, labels }));
    return { id, chainId, name, root: tree.root, count: claim.addresses.length, finalized: false, params, addresses: claim.addresses, fromBoard: claim.fromBoard, proofs: tree.proofs };
  }

  async function snapshotJson(id, withProofs) {
    const snap = await store.getSnapshot(id);
    if (!snap) throw new HttpError(404, "no such snapshot");
    const out = { ...snap };
    delete out.tree;
    if (withProofs) out.proofs = proofsFromDump(snap.tree).proofs;
    return out;
  }

  // ------------------------------------------------------------------ routing

  async function route(req, res, path, query, cors) {
    const parts = path.split("/").filter(Boolean); // ["pebbles", ...]
    const [, a, b, c, d] = parts;
    const get = req.method === "GET";
    const post = req.method === "POST";
    const sendJson = (status, body, h) => send(res, status, body, cors, h);

    if (get && a === "config" && !b) return sendJson(200, configJson());
    if (get && a === "status" && !b) return sendJson(200, { ready, chains: indexers.map((ix) => ix.status()) });
    if (get && a === "leaderboard" && !b) {
      const season = query.get("season") ?? "";
      const chainId = chainParam(query.get("chain"), seasonChain(season));
      const limit = intParam(query.get("limit"), 100, 1, 500);
      const offset = intParam(query.get("offset"), 0, 0, 10_000_000);
      const rows = await board(chainId, seasonCutoff(season, chainId));
      const page = rows.slice(offset, offset + limit).map((r, i) => ({ rank: offset + i + 1, wallet: r.wallet, pebbles: r.pebbles }));
      return sendJson(200, page, { "x-total-count": String(rows.length), "access-control-expose-headers": "X-Total-Count" });
    }
    if (get && a === "wallet" && b && !c) {
      const season = query.get("season") ?? "";
      const chainId = chainParam(query.get("chain"), seasonChain(season));
      return sendJson(200, await walletJson(chainId, address(b), season));
    }
    if (post && a === "referral" && !b) return sendJson(200, await bindReferral(await readJson(req, 8 * 1024)));
    if (get && a === "claim" && b && c && !d) {
      const id = intParam(b, 0, 1, Number.MAX_SAFE_INTEGER);
      let snap = finalCache.get(id);
      if (!snap) {
        const row = await store.getSnapshot(id);
        if (!row || !row.finalized) throw new HttpError(404, "no finalized snapshot with this id");
        // Finalized snapshots never change, so their proofs are computed once.
        snap = { id: row.id, chainId: row.chainId, name: row.name, root: row.root, proofs: proofsFromDump(row.tree).proofs };
        if (finalCache.size >= 20) finalCache.clear();
        finalCache.set(id, snap);
      }
      const w = address(c);
      const proof = snap.proofs[w] ?? null;
      return sendJson(200, { snapshot: snap.id, chainId: snap.chainId, name: snap.name, root: snap.root, wallet: w, eligible: proof !== null, proof });
    }

    if (a !== "admin") throw new HttpError(404, "not found");
    if (post && b === "login" && !c) return sendJson(200, await login(await readJson(req, 8 * 1024)));
    const who = admin(req);
    if (get && b === "me") return sendJson(200, { admin: who });
    if (get && b === "status") return sendJson(200, { ready, chains: indexers.map((ix) => ix.status()), errors: cfg.errors });
    if (get && b === "wallets" && !c) {
      const chainId = chainParam(query.get("chain"));
      const q = (query.get("q") ?? "").toLowerCase();
      if (q && !/^(0x)?[0-9a-f]{1,40}$/.test(q)) throw bad("search by (part of) an address");
      const banned = query.get("banned") ?? "include";
      if (!["include", "exclude", "only"].includes(banned)) throw bad("banned must be include, exclude or only");
      return sendJson(200, await adminWallets(chainId, seasonCutoff(query.get("season") ?? "", chainId), q, intParam(query.get("limit"), 100, 1, 1000), intParam(query.get("offset"), 0, 0, 10_000_000), banned));
    }
    if (get && b === "wallet" && c && !d) return sendJson(200, await walletJson(chainParam(query.get("chain")), address(c), query.get("season") ?? ""));
    if (get && b === "export.csv" && !c) {
      const chainId = chainParam(query.get("chain"));
      const season = query.get("season") ?? "";
      const csv = await exportCsv(chainId, seasonCutoff(season, chainId));
      await store.audit(who, "export", { chainId, season });
      return send(res, 200, csv, cors, { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="pebbles-${chainId}-${season || "all"}.csv"` });
    }
    if (get && b === "bans" && !c) return sendJson(200, await store.bans());
    if (post && (b === "ban" || b === "unban") && !c) {
      const body = await readJson(req);
      const w = address(body.wallet);
      if (b === "ban") {
        const reason = typeof body.reason === "string" ? body.reason.trim() : "";
        if (!reason || reason.length > 200) throw bad("a reason of 1 to 200 characters is required");
        await store.setBan(w, reason, who);
        await store.audit(who, "ban", { wallet: w, reason });
      } else {
        const removed = await store.removeBan(w);
        await store.audit(who, "unban", { wallet: w, removed });
      }
      invalidate();
      return sendJson(200, { ok: true, wallet: w, banned: b === "ban" });
    }
    if (post && b === "adjust" && !c) {
      const body = await readJson(req);
      const chainId = chainParam(body.chain);
      const w = address(body.wallet);
      const points = Number(body.points);
      if (!Number.isSafeInteger(points) || points === 0 || Math.abs(points) > 1_000_000) throw bad("points must be a non-zero integer up to 1,000,000");
      const reason = typeof body.reason === "string" ? body.reason.trim() : "";
      if (!reason || reason.length > 200) throw bad("a reason of 1 to 200 characters is required");
      // inSeason: count it in the testnet season even when made after the cutoff.
      let ts = nowSec();
      if (body.inSeason === true) {
        const s = cfg.seasons.testnet1;
        if (s.chainId !== chainId) throw bad("inSeason is only for the testnet season's chain");
        ts = Math.min(ts, s.endTs - 1);
      }
      const ref = `admin:${randomUUID()}`;
      await store.tx(chainId, (tx) => tx.award({ wallet: w, kind: "admin", points, ref, ts, note: reason }));
      await store.audit(who, "adjust", { chainId, wallet: w, points, reason, ref, ts });
      invalidate();
      return sendJson(200, { ok: true, ref, ts });
    }
    if (get && b === "lists" && !c) return sendJson(200, await store.getLists(chainParam(query.get("chain"))));
    if (post && b === "lists" && !c) {
      const body = await readJson(req);
      const chainId = chainParam(body.chain);
      if (typeof body.label !== "string" || !LABEL_RE.test(body.label)) throw bad("label: 1 to 64 of A-Z a-z 0-9 space _ . : -");
      if (!Array.isArray(body.addresses) || body.addresses.length > 5000) throw bad("addresses must be a list of at most 5000");
      const addrs = [...new Set(body.addresses.map(address))];
      await store.setList(chainId, body.label, addrs, who);
      await store.audit(who, "list", { chainId, label: body.label, count: addrs.length });
      return sendJson(200, { ok: true, chainId, label: body.label, count: addrs.length });
    }
    if (post && b === "claimlist" && !c) return sendJson(200, await buildSnapshot(who, await readJson(req)));
    if (get && b === "snapshots" && !c) return sendJson(200, await store.listSnapshots(chainParam(query.get("chain"))));
    if (b === "snapshots" && c) {
      const id = intParam(c, 0, 1, Number.MAX_SAFE_INTEGER);
      if (get && !d) return sendJson(200, await snapshotJson(id, query.get("proofs") === "1"));
      if (post && d === "finalize") {
        if (!(await store.finalizeSnapshot(id, who))) throw new HttpError(409, "no such draft snapshot (missing or already finalized)");
        await store.audit(who, "finalize", { id });
        return sendJson(200, await snapshotJson(id, false));
      }
      if (post && d === "delete") {
        if (!(await store.deleteSnapshot(id))) throw new HttpError(409, "no such draft snapshot (missing or finalized)");
        await store.audit(who, "delete-snapshot", { id });
        return sendJson(200, { ok: true });
      }
    }
    if (get && b === "audit" && !c) return sendJson(200, await store.auditLog(intParam(query.get("limit"), 100, 1, 1000)));
    throw new HttpError(404, "not found");
  }

  async function handle(req, res, { path, url, cors = {} }) {
    if (!ready) return send(res, 503, { error: "Pebbles is starting" }, cors, { "retry-after": "5" });
    const query = new URL(url ?? path, "http://x").searchParams;
    try {
      await route(req, res, path, query, cors);
    } catch (err) {
      if (err instanceof HttpError) return send(res, err.status, { error: err.message }, cors);
      log(JSON.stringify({ t: "pebbles", error: String(err?.message ?? err).slice(0, 200), path: path.slice(0, 64) }));
      if (!res.headersSent) send(res, 500, { error: "internal error" }, cors);
      else res.destroy();
    }
  }

  return {
    handle,
    start() {
      initPromise ??= init();
      return initPromise;
    },
    get ready() {
      return ready;
    },
    indexers,
    health: () => ({ ready, chains: indexers.map((ix) => ({ chainId: ix.chainId, cursor: ix.status().cursor, lagBlocks: ix.status().lagBlocks, lastError: ix.status().lastError })) }),
    async stop() {
      stopped = true;
      if (initTimer) clearInterval(initTimer);
      await Promise.all(indexers.map((ix) => ix.stop()));
      await store.close();
    },
  };
}
