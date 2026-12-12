/** App frame: sticky header (logo, search, nav, account), mobile tab bar, footer. */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { explorerAddress, type Chain } from "../lib/chain";
import { hasKeyFile } from "../lib/keystore";
import { listCollections, type Collection } from "../lib/market";
import type { Route } from "../router";
import { go } from "../router";
import { useApp } from "../state";
import { Button, IconButton } from "./Button";
import { CopyAddress } from "./Data";
import { Icon, Seal } from "./Icon";
import { CollectionAvatar } from "./NftCard";
import { Menu, Sheet, type MenuItem } from "./Overlay";
import { Qelvin } from "./Qelvin";
import { PebbleIcon } from "./Pebble";
import { fmtPebbles, useMyPebbles } from "../lib/pebbles";
import { colLink, eth, itemLink, short, useLoad } from "./core";

type NavId = "explore" | "create" | "vault" | "pebbles" | "wl" | "docs" | "admin";

function activeNav(route: Route): NavId | null {
  switch (route.page) {
    case "explore":
    case "collection":
    case "item":
      return "explore";
    case "create":
      return "create";
    case "me":
      return "vault";
    case "docs":
      return "docs";
    case "pebbles":
      return "pebbles";
    case "wl":
      return "wl";
    case "admin":
    case "treasury-keys":
      return "admin";
    default:
      return null;
  }
}

/** Studio is locked for this wallet: launches closed and not admin / allowlisted. */
function useCreateLocked() {
  const { gate } = useApp();
  return gate ? !gate.canLaunch : false;
}

// ---------------------------------------------------------------- search

interface Hit {
  key: string;
  href: string;
  group: "Collections" | "Items";
  col: Collection;
  label: string;
}

let collectionsCache: { key: string; p: Promise<Collection[]> } | null = null;

function useSearchIndex(enabled: boolean) {
  const { reader, version } = useApp();
  return useLoad(() => {
    if (!enabled || !reader) return null;
    const key = `${reader.chainId}:${version}`;
    if (collectionsCache?.key !== key) collectionsCache = { key, p: listCollections(reader) };
    return collectionsCache.p;
  }, [enabled, reader, version]);
}

function searchHits(cols: Collection[], q: string): Hit[] {
  const query = q.trim().toLowerCase();
  if (!query) return [];
  const hits: Hit[] = [];
  const idMatch = /^(.*?)\s*#?\s*(\d+)$/.exec(query);
  for (const c of cols) {
    const name = c.name.toLowerCase();
    if (name.includes(query) || c.symbol.toLowerCase().includes(query) || c.address.toLowerCase().startsWith(query)) {
      hits.push({ key: `c:${c.address}`, href: colLink(c.address), group: "Collections", col: c, label: c.name });
    }
  }
  if (idMatch) {
    const [, prefix = "", idText = ""] = idMatch;
    const id = BigInt(idText);
    for (const c of cols) {
      if (prefix && !c.name.toLowerCase().includes(prefix.trim())) continue;
      if (id >= 1n && id <= c.totalMinted) {
        hits.push({ key: `i:${c.address}:${id}`, href: itemLink(c.address, id), group: "Items", col: c, label: `${c.name} #${id}` });
      }
    }
  }
  // Official collections first, then by name.
  return hits
    .sort((a, b) => (a.group === b.group ? Number(b.col.official) - Number(a.col.official) || a.label.localeCompare(b.label) : a.group === "Collections" ? -1 : 1))
    .slice(0, 10);
}

/** Search box with a grouped results list (combobox). `/` focuses it from anywhere. */
export function SearchBox({ query, setQuery, autoFocus, onNavigate, shortcut }: { query: string; setQuery: (q: string) => void; autoFocus?: boolean; onNavigate?: () => void; shortcut?: boolean }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const { data: cols } = useSearchIndex(open || !!query);
  const hits = useMemo(() => (cols ? searchHits(cols, query) : []), [cols, query]);

  useEffect(() => {
    if (!shortcut) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !t.isContentEditable) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcut]);

  useEffect(() => setActive(0), [query]);

  const pick = (h: Hit) => {
    go(h.href);
    setOpen(false);
    setQuery("");
    input.current?.blur();
    onNavigate?.();
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, hits.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      const h = hits[active];
      if (h) {
        e.preventDefault();
        pick(h);
      } else if (query.trim()) {
        go("/");
        setOpen(false);
        onNavigate?.();
      }
    } else if (e.key === "Escape") {
      if (open) {
        e.stopPropagation();
        setOpen(false);
      } else setQuery("");
    }
  };

  const showList = open && query.trim().length > 0;
  let lastGroup = "";
  return (
    <div className="hdr-search-in" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOpen(false)}>
      <label className="search">
        <Icon name="search" />
        <span className="sr-only">Search collections and items</span>
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && hits[active] ? `${listId}-${active}` : undefined}
          placeholder="Search collections and items"
          value={query}
          autoFocus={autoFocus}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={onKey}
        />
        {shortcut && !query && <span className="kbd" aria-hidden>/</span>}
      </label>
      {showList && (
        <div className="menu search-results" id={listId} role="listbox" aria-label="Search results">
          {!cols && <div className="search-empty">Searching…</div>}
          {cols && hits.length === 0 && <div className="search-empty">No collections or items match “{query.trim()}”.</div>}
          {hits.map((h, i) => {
            const head = h.group !== lastGroup;
            lastGroup = h.group;
            return (
              <div key={h.key} role="presentation">
                {head && (
                  <div className="search-group" role="presentation">
                    {h.group}
                  </div>
                )}
                <a
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  className="search-hit"
                  href={`#${h.href}`}
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.preventDefault();
                    pick(h);
                  }}
                >
                  <CollectionAvatar col={h.col} size={32} />
                  <span className="truncate">{h.label}</span>
                  {h.col.official && <Seal kind="official" size="sm" />}
                </a>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- account

function useBalance() {
  const { chain, version } = useApp();
  const { data, stale } = useLoad(() => (chain ? chain.publicClient.getBalance({ address: chain.account }) : null), [chain, version]);
  // A failed reload keeps the old figure: show "…" until a fresh read lands (it retries).
  return stale ? undefined : data;
}

async function switchWallet() {
  // The wallet asks which account to expose; accountsChanged then reloads the app.
  await window.ethereum?.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] } as never).catch(() => undefined);
}

function accountItems(isAdmin: boolean, disconnect: () => void): (MenuItem | "sep")[] {
  return [
    { label: "Vault", icon: "vault", href: "/me" },
    { label: "Pebbles", icon: "star", href: "/pebbles" },
    { label: "Genesis WL", icon: "sparkle", href: "/wl" },
    { label: "Docs", icon: "info", href: "/docs" },
    ...(isAdmin ? [{ label: "Admin", icon: "settings" as const, href: "/admin" }] : []),
    "sep",
    { label: "Switch wallet", icon: "swap", onSelect: () => void switchWallet() },
    { label: "Disconnect", icon: "logout", onSelect: disconnect, danger: true },
  ];
}

/** Status line for a connected wallet without an unlocked vault. */
const lockedLabel = (c: Chain) => (hasKeyFile(c.chainId, c.deployment.vault) ? "PQ key locked" : "No PQ vault yet");

function AccountSummary() {
  const { chain, session } = useApp();
  if (!chain) return null;
  return (
    <div className="stack tight">
      <div className="row tight">
        <span className={`pq-dot ${session ? "" : "setup"}`} aria-hidden />
        <span className="small">{session ? `PQ #${session.accountId}` : lockedLabel(chain)}</span>
      </div>
      <CopyAddress address={chain.account} />
    </div>
  );
}

/** Account pill (PQ status dot, wallet balance, avatar) with menu; "Connect wallet" when disconnected. */
export function AccountPill() {
  const { chain, session, busy, connectWallet, disconnect, gate } = useApp();
  const balance = useBalance();
  if (!chain) {
    return (
      <Button variant="primary" size="sm" onClick={connectWallet} loading={busy === "Connect wallet"} disabled={!!busy}>
        Connect wallet
      </Button>
    );
  }
  return (
    <Menu
      label="Account"
      head={<AccountSummary />}
      items={accountItems(!!(gate?.isAdmin || gate?.isPendingAdmin), disconnect)}
      trigger={({ ref, ...p }) => (
        <button ref={ref} type="button" className="acct" aria-label={`Account ${short(chain.account)}`} {...p}>
          <span className={`pq-dot ${session ? "" : "setup"}`} title={session ? "PQ vault unlocked" : lockedLabel(chain)} aria-hidden />
          <span className="bal">{balance === undefined ? "…" : `${eth(balance, 3)} ETH`}</span>
          <span className="av">
            <img src="/qelvin-32.png" alt="" width={28} height={28} />
          </span>
        </button>
      )}
    />
  );
}

/** Compact "🪨 1,234" chip for the connected wallet; hidden until the Pebbles API answered. */
function PebblesChip({ active }: { active: boolean }) {
  const { chain } = useApp();
  const total = useMyPebbles(chain?.account);
  if (!chain || total === null) return null;
  return (
    <a className="pb-chip px-frame" href="#/pebbles" aria-current={active ? "page" : undefined} aria-label={`${fmtPebbles(total)} Pebbles`} title="Your Pebbles">
      <PebbleIcon size={16} />
      <span className="num">{fmtPebbles(total)}</span>
    </a>
  );
}

// ---------------------------------------------------------------- header

/** Shell sheets stay mounted across routes: close them when the page changes under them. */
function useCloseOnNavigate(setOpen: (open: boolean) => void) {
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener("hashchange", close);
    return () => window.removeEventListener("hashchange", close);
  }, [setOpen]);
}

export function Header({ route, query, setQuery }: { route: Route; query: string; setQuery: (q: string) => void }) {
  const { gate } = useApp();
  const nav = activeNav(route);
  const locked = useCreateLocked();
  const [searchOpen, setSearchOpen] = useState(false);
  useCloseOnNavigate(setSearchOpen);
  const cur = (id: NavId) => (nav === id ? ("page" as const) : undefined);
  return (
    <header className="hdr">
      <div className="wrap hdr-in">
        <a className="logo" href="#/" aria-label="Qwaddle home">
          <img src="/qwaddle-mark.png" alt="" width={32} height={32} />
          <span className="wordmark">Qwaddle</span>
        </a>
        <div className="hdr-search">
          <SearchBox query={query} setQuery={setQuery} shortcut />
        </div>
        <nav className="nav" aria-label="Main">
          <a href="#/" aria-current={cur("explore")}>
            Explore
          </a>
          <a href="#/create" aria-current={cur("create")}>
            Create
            {locked && (
              <span className="lock" title="Creator Studio is not open to this wallet yet">
                <Icon name="lock" size="sm" title="Locked" />
              </span>
            )}
          </a>
          <a href="#/me" aria-current={cur("vault")}>
            Vault
          </a>
          <a href="#/pebbles" aria-current={cur("pebbles")}>
            <PebbleIcon size={16} />
            Pebbles
          </a>
          <a href="#/wl" className="wl-nav" aria-current={cur("wl")}>
            WL
            <span className="wl-nav-dot" aria-hidden />
          </a>
          <a href="#/docs" aria-current={cur("docs")}>
            Docs
          </a>
          {(gate?.isAdmin || gate?.isPendingAdmin) && (
            <a href="#/admin" className="admin-link" aria-current={cur("admin")}>
              Admin
            </a>
          )}
        </nav>
        <div className="hdr-right">
          <IconButton className="show-m" icon="search" label="Search" onClick={() => setSearchOpen(true)} />
          <PebblesChip active={nav === "pebbles"} />
          <AccountPill />
        </div>
      </div>
      <Sheet open={searchOpen} onClose={() => setSearchOpen(false)} title="Search" variant="full">
        <SearchBox query={query} setQuery={setQuery} autoFocus onNavigate={() => setSearchOpen(false)} />
      </Sheet>
    </header>
  );
}

// ---------------------------------------------------------------- mobile tab bar

export function BottomTabBar({ route }: { route: Route }) {
  const { chain, gate, connectWallet, disconnect, busy } = useApp();
  const nav = activeNav(route);
  const locked = useCreateLocked();
  const [open, setOpen] = useState(false);
  useCloseOnNavigate(setOpen);
  const cur = (id: NavId) => (nav === id ? ("page" as const) : undefined);
  return (
    <>
      <nav className="tabbar" aria-label="Main">
        <a href="#/" aria-current={cur("explore")}>
          <Icon name="compass" />
          Explore
        </a>
        <a href="#/create" aria-current={cur("create")}>
          <Icon name="sparkle" />
          {locked && (
            <span className="lock-dot">
              <Icon name="lock" size="sm" title="Locked" />
            </span>
          )}
          Create
        </a>
        <a href="#/me" aria-current={cur("vault")}>
          <Icon name="vault" />
          Vault
        </a>
        <a href="#/pebbles" aria-current={cur("pebbles")}>
          <PebbleIcon size={18} />
          Pebbles
        </a>
        <a href="#/wl" className="wl-tab" aria-current={cur("wl")}>
          <span className="wl-tab-ic" aria-hidden />
          WL
        </a>
        <button type="button" onClick={() => setOpen(true)}>
          <Icon name="user" />
          Account
        </button>
      </nav>
      <Sheet open={open} onClose={() => setOpen(false)} title="Account">
        {chain ? (
          <>
            <AccountSummary />
            <div className="stack tight">
              {accountItems(!!(gate?.isAdmin || gate?.isPendingAdmin), disconnect).map((it, i) =>
                it === "sep" ? null : it.href ? (
                  <a key={i} className="menu-item" href={`#${it.href}`} onClick={() => setOpen(false)}>
                    {it.icon && <Icon name={it.icon} />}
                    {it.label}
                  </a>
                ) : (
                  <button
                    key={i}
                    type="button"
                    className={`menu-item ${it.danger ? "danger" : ""}`}
                    onClick={() => {
                      setOpen(false);
                      it.onSelect?.();
                    }}
                  >
                    {it.icon && <Icon name={it.icon} />}
                    {it.label}
                  </button>
                ),
              )}
            </div>
          </>
        ) : (
          <Button
            variant="primary"
            block
            loading={busy === "Connect wallet"}
            disabled={!!busy}
            onClick={() => {
              setOpen(false);
              void connectWallet();
            }}
          >
            Connect wallet
          </Button>
        )}
      </Sheet>
    </>
  );
}

// ---------------------------------------------------------------- footer

/**
 * The footer walker starts when the footer scrolls into view, and stays home when the
 * page already shows a Qelvin on screen (empty states, loading, 404), so two never compete.
 */
function useFooterWalker() {
  const ref = useRef<HTMLElement>(null);
  const [state, setState] = useState<"off" | "walk" | "hide">("off");
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return setState((s) => (s === "hide" ? s : "off"));
      const vh = window.innerHeight;
      const other = [...document.querySelectorAll(".main .qv")].some((q) => {
        const r = q.getBoundingClientRect();
        return r.width > 0 && r.bottom > 0 && r.top < vh;
      });
      setState(other ? "hide" : "walk");
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, state] as const;
}

const FOOTER_CHAIN = Number(import.meta.env.VITE_CHAIN_ID ?? 31337);
const IS_TESTNET_OR_DEV = FOOTER_CHAIN !== 4663;

/** Network named in the footer, from VITE_CHAIN_ID (VITE_CHAIN_NAME overrides unknown chains). */
function networkLabel() {
  if (FOOTER_CHAIN === 4663) return "Robinhood Chain";
  if (FOOTER_CHAIN === 46630) return "Robinhood Chain testnet";
  if (FOOTER_CHAIN === 31337) return "Local dev chain";
  return String(import.meta.env.VITE_CHAIN_NAME ?? `Chain ${FOOTER_CHAIN}`);
}

export function Footer() {
  const { reader } = useApp();
  const contracts = reader ? explorerAddress(reader.deployment.vault) : null;
  const [ref, walker] = useFooterWalker();
  return (
    <footer className="ftr" ref={ref}>
      {walker !== "hide" && (
        <div className={`ftr-walk ${walker === "walk" ? "on" : ""}`} aria-hidden>
          <div className="ftr-step">
            <Qelvin pose="walk" size={80} />
          </div>
        </div>
      )}
      <div className="wrap ftr-in">
        <span className="ftr-brand">
          <img src="/qwaddle-mark.png" alt="" width={24} height={24} />
          <b>Qwaddle</b>
        </span>
        <span>Pixel penguins, held in a hash-based signature vault. {networkLabel()}.</span>
        <span className="beta">{IS_TESTNET_OR_DEV ? "Unaudited beta: use test funds only." : "Unaudited beta: only use amounts you can afford to lose."}</span>
        <span className="ftr-links">
          <a href="#/docs">Docs</a>
          <a href="#/treasury">Treasury</a>
          {FOOTER_CHAIN === 4663 && (
            <a href="https://qwaddle-testnet.onrender.com" target="_blank" rel="noreferrer noopener">
              Testnet
            </a>
          )}
          {contracts && (
            <a href={contracts} target="_blank" rel="noreferrer noopener">
              Contracts
            </a>
          )}
        </span>
      </div>
    </footer>
  );
}
