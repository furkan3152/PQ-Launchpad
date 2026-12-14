import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useApp } from "./state";
import { useRoute, type Route } from "./router";
import { titleFor } from "./lib/title";
import { PendingRevealStrip } from "./components/PendingReveal";
import { Home } from "./pages/Home";
const CollectionPage = lazy(() => import("./pages/CollectionPage").then((m) => ({ default: m.CollectionPage })));
const ItemPage = lazy(() => import("./pages/ItemPage").then((m) => ({ default: m.ItemPage })));
const Studio = lazy(() => import("./pages/Studio").then((m) => ({ default: m.Studio })));
const Profile = lazy(() => import("./pages/Profile").then((m) => ({ default: m.Profile })));
const Admin = lazy(() => import("./pages/Admin").then((m) => ({ default: m.Admin })));
const TreasuryOnly = lazy(() => import("./pages/Admin").then((m) => ({ default: m.TreasuryOnly })));
const Treasury = lazy(() => import("./pages/Treasury").then((m) => ({ default: m.Treasury })));
const Docs = lazy(() => import("./pages/Docs").then((m) => ({ default: m.Docs })));
const TreasuryKeys = lazy(() => import("./pages/TreasuryKeys").then((m) => ({ default: m.TreasuryKeys })));
const Pebbles = lazy(() => import("./pages/Pebbles").then((m) => ({ default: m.Pebbles })));
const Wl = lazy(() => import("./pages/Wl").then((m) => ({ default: m.Wl })));
// Pebbles toasts / referral prompt and the testnet intro load after the first paint.
const PebblesLayer = lazy(() => import("./components/PebblesLayer"));
const TestnetIntro = lazy(() => import("./components/TestnetIntro").then((m) => ({ default: m.TestnetIntro })));
import { BottomTabBar, Footer, Header } from "./components/Shell";
import { ToastRegion } from "./components/Toasts";
import { MainnetLiveCard, TestEthHost, TestnetRibbon } from "./components/Testnet";
import { useLaunchPhase } from "./lib/launch";
import { captureRef, IS_TESTNET } from "./lib/pebbles";

// A referral link (#/?ref=CODE) is remembered for 7 days and taken out of the address bar.
captureRef();

const INTRO_SEEN = "qwaddle:testnet-intro";
function introSeen() {
  try {
    return sessionStorage.getItem(INTRO_SEEN) === "1";
  } catch {
    return true;
  }
}

/** True once the browser is idle after the first paint (or after 2 s at the latest). */
function useAfterFirstPaint() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const w = window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(() => setReady(true), { timeout: 2000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const id = window.setTimeout(() => setReady(true), 1200);
    return () => window.clearTimeout(id);
  }, []);
  return ready;
}
import { Backdrop, Button, ButtonLink, EmptyState, Loading } from "./components/ui";

/** Key that changes when the page (not just a tab) changes; drives the page-in transition. */
function pageKey(r: Route) {
  if (r.page === "collection" || r.page === "item") return `${r.page}:${r.address}:${r.page === "item" ? r.tokenId : ""}`;
  return r.page;
}

function NotFound() {
  return (
    <div className="page">
      <EmptyState as="h1" title="Nothing here" pose="think" action={<ButtonLink to="/" variant="primary">Back to Explore</ButtonLink>}>
        Qelvin looked everywhere. This page does not exist.
      </EmptyState>
    </div>
  );
}

function AdminGate() {
  const { gate, gateError, chain } = useApp();
  if (gate === null && !gateError) return <div className="page"><Loading label="Reading the launch gate" /></div>;
  // No wallet yet: let the admin (or pending admin) connect from this link.
  if (!chain && gate) return <Admin />;
  // Not shown in nav and indistinguishable from a missing page for anyone but the
  // admin (or the pending admin, who needs it to accept the role). The proposed treasury
  // cosigner (the owner wallet after the deploy hand-off) gets only the treasury panel.
  if (!gate) return <NotFound />;
  if (!(gate.isAdmin || gate.isPendingAdmin)) return <TreasuryOnly fallback={<NotFound />} />;
  return <Admin />;
}

const RESET_KEY = "qwaddle:notice:testnet-reset-v6";

/** One-time notice after the testnet contracts were replaced; dismissed per browser. */
function ResetNotice() {
  const [open, setOpen] = useState(() => Number(import.meta.env.VITE_CHAIN_ID) === 46630 && localStorage.getItem(RESET_KEY) !== "1");
  if (!open) return null;
  return (
    <div className="strip" role="status">
      <span>
        Testnet was redeployed with the new contracts (guaranteed Genesis mint for winners, launches open to everyone). Vaults and NFTs from the earlier test contracts stay on those contracts and are not shown here; open a new vault to keep testing.
      </span>
      <button
        type="button"
        className="btn ghost sm"
        onClick={() => {
          localStorage.setItem(RESET_KEY, "1");
          setOpen(false);
        }}
      >
        Got it
      </button>
    </div>
  );
}

export function App() {
  const { readerError, gateError, refreshGate, retryReader } = useApp();
  const route = useRoute();
  const [query, setQuery] = useState("");
  const key = pageKey(route);
  const idle = useAfterFirstPaint();
  const [intro, setIntro] = useState(() => IS_TESTNET && !introSeen());
  // After the mainnet launch the testnet shows no full-screen intro, only the small card.
  const phase = useLaunchPhase();

  // Each page gets its own tab title (a layout effect, so pages that load their name later
  // can refine it in their own effects). After an in-app navigation the remounted page
  // takes focus, so keyboard and screen reader users start at the new page, not <body>.
  const firstPage = useRef(true);
  useLayoutEffect(() => {
    document.title = titleFor(route);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (firstPage.current) {
      firstPage.current = false;
      return;
    }
    const main = document.getElementById("main");
    const h1 = main?.querySelector<HTMLElement>("h1");
    if (h1 && !h1.hasAttribute("tabindex")) h1.tabIndex = -1;
    (h1 ?? main)?.focus({ preventScroll: true });
  }, [key]);

  return (
    <div className="app">
      <Backdrop />
      <a className="skip-link" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }}>
        Skip to content
      </a>
      <TestnetRibbon />
      <Header route={route} query={query} setQuery={setQuery} />
      <ResetNotice />
      {/* The treasury key page works offline and before a deployment exists; network errors are noise there. */}
      {readerError && route.page !== "treasury-keys" && (
        <div className="strip" role="status">
          Cannot reach the network: {readerError}
          <Button size="sm" variant="ghost" icon="refresh" onClick={retryReader}>
            Retry
          </Button>
        </div>
      )}
      {!readerError && gateError && route.page !== "treasury-keys" && (
        <div className="strip" role="status">
          <span>Could not read the launch gate: {gateError} Trying again shortly.</span>
          <Button size="sm" variant="ghost" icon="refresh" onClick={refreshGate}>
            Retry
          </Button>
        </div>
      )}
      <PendingRevealStrip />

      <main id="main" className="main" tabIndex={-1}>
        <Suspense fallback={<div className="page"><Loading label="Loading" /></div>}>
        <div key={pageKey(route)} className="page-in">
          {route.page === "explore" && <Home query={query} />}
          {route.page === "collection" && <CollectionPage key={route.address.toLowerCase()} address={route.address} tab={route.tab} />}
          {route.page === "item" && <ItemPage address={route.address} tokenId={route.tokenId} />}
          {route.page === "create" && <Studio />}
          {route.page === "me" && <Profile tab={route.tab} />}
          {route.page === "admin" && <AdminGate />}
          {/* Local key generation only: no wallet, admin role or deployment needed. */}
          {route.page === "treasury-keys" && <TreasuryKeys />}
          {route.page === "treasury" && <Treasury />}
          {route.page === "docs" && <Docs section={route.section} />}
          {route.page === "pebbles" && <Pebbles />}
          {route.page === "wl" && <Wl />}
          {route.page === "notfound" && <NotFound />}
        </div>
        </Suspense>
      </main>

      <Footer />
      <BottomTabBar route={route} />
      <ToastRegion />
      <TestEthHost />
      <MainnetLiveCard />
      {idle && (
        <Suspense fallback={null}>
          <PebblesLayer />
          {intro && phase !== "live" && route.page !== "treasury-keys" && <TestnetIntro closed={phase === "closed"} onClose={() => setIntro(false)} />}
        </Suspense>
      )}
    </div>
  );
}
