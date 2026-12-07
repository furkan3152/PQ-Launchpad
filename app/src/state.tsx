import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Address, Hex } from "viem";
import { connect, explain, onTx, publicReader, type Chain, type Reader } from "./lib/chain";
import * as gateTx from "./lib/gate";
import { readGate, type GateState } from "./lib/gate";
import type { KeyFile } from "./lib/keystore";
import { dropKey, type PqKey } from "./lib/pq";
import { isDisconnectEvent, isDisconnected, setDisconnected } from "./lib/walletPref";
import { retryDelayMs } from "./lib/resilience";

export interface Session {
  file: KeyFile;
  master: Uint8Array;
  key: PqKey;
  accountId: bigint;
}

/** Progress of one `run()` call, shown in the toast region. */
export interface Toast {
  id: number;
  kind: "pending" | "ok" | "err";
  title: string;
  /** Current step while pending, the error reason on failure. */
  detail: string | null;
  /** Step meter: preparing (PQ signing etc.) -> waiting for wallet -> submitted -> confirmed. */
  phase: "prepare" | "wallet" | "submitted" | "confirmed";
  /** Hashes submitted during this action, oldest first. */
  txs: Hex[];
  /** Whether this toast tracks a transaction (false for plain notices). */
  tx: boolean;
  /** Actions stay silent until they send a transaction (or fail): no toast for a plain wallet connect. */
  hidden?: boolean;
  retry?: () => void;
}

export interface RunOptions {
  /** No error toast: the caller shows the error inline. */
  quietError?: boolean;
  /** Outcome of each Retry from the error toast. */
  onRetried?: (ok: boolean) => void;
}

/** Toasts left once an action with this label starts again: its older error toasts go. */
export function withoutStaleErrors(ts: Toast[], label: string): Toast[] {
  return ts.filter((t) => !(t.kind === "err" && t.title === label));
}

interface Ctx {
  /** Connected wallet's chain, or the public RPC reader when no wallet is connected. */
  reader: Reader | null;
  readerError: string | null;
  /** Tries to load the public reader again now (it also retries on its own). */
  retryReader: () => void;
  chain: Chain | null;
  session: Session | null;
  busy: string | null;
  message: { kind: "ok" | "err"; text: string } | null;
  /** Bumped after every successful transaction so views reload. */
  version: number;
  connectWallet: () => Promise<void>;
  /** Forgets the connected wallet in every tab, also after a restart, until the user connects again (the wallet itself stays authorised). */
  disconnect: () => void;
  setSession: (s: Session | null) => void;
  /**
   * Runs an action with a progress line and a result toast. Resolves true on success.
   * A new attempt clears the earlier error toast of the same action. `quietError` skips the
   * error toast (and its Retry) for actions that show their own error inline, such as
   * unlocking with a password. A failed run's toast offers Retry (unless the error is marked
   * noRetry); `onRetried` gets the outcome of each such retry, so a dialog that started the
   * action can follow it.
   */
  run: (label: string, fn: (step: (s: string) => void) => Promise<unknown>, opts?: RunOptions) => Promise<boolean>;
  toasts: Toast[];
  dismissToast: (id: number) => void;
  /** Shows a non-transaction notice. A sticky notice stays until it is dismissed. */
  notify: (kind: "ok" | "err", title: string, detail?: string, opts?: { sticky?: boolean }) => void;
  /** Launch gate for the connected wallet (or anonymous); null until loaded. */
  gate: GateState | null;
  gateError: string | null;
  refreshGate: () => void;
}

const AppCtx = createContext<Ctx | null>(null);
const OK_TTL = 6000;

export function AppProvider({ children }: { children: ReactNode }) {
  const [chain, setChain] = useState<Chain | null>(null);
  const [session, setSessionState] = useState<Session | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Ctx["message"]>(null);
  const [version, setVersion] = useState(0);
  const [pub, setPub] = useState<Reader | null>(null);
  const [readerError, setReaderError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [gate, setGate] = useState<GateState | null>(null);
  const [gateError, setGateError] = useState<string | null>(null);
  const [gateTick, setGateTick] = useState(0);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, number>());
  // Actions in flight, and whether a wallet account/network change is waiting for them.
  const inFlight = useRef(0);
  const reloadPending = useRef(false);
  // A Disconnect from another tab that waits for the action in progress here.
  const disconnectPending = useRef(false);

  // The public reader retries with backoff (and when the browser comes back online or the
  // tab regains focus) until it loads, so one failed fetch does not break the session.
  const [readerTick, setReaderTick] = useState(0);
  const readerTries = useRef(0);
  const retryReader = useCallback(() => {
    readerTries.current = 0;
    setReaderTick((t) => t + 1);
  }, []);
  useEffect(() => {
    if (pub) return;
    let live = true;
    let timer: number | undefined;
    publicReader().then(
      (r) => {
        if (!live) return;
        setPub(r);
        setReaderError(null);
      },
      (e) => {
        if (!live) return;
        setReaderError(explain(e));
        timer = window.setTimeout(() => live && setReaderTick((t) => t + 1), Math.min(30_000, 2000 * 2 ** readerTries.current++));
      },
    );
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [pub, readerTick]);
  useEffect(() => {
    if (pub) return;
    window.addEventListener("online", retryReader);
    window.addEventListener("focus", retryReader);
    return () => {
      window.removeEventListener("online", retryReader);
      window.removeEventListener("focus", retryReader);
    };
  }, [pub, retryReader]);
  // A connected wallet reads through its own chain: the public reader's error no longer applies.
  useEffect(() => {
    if (chain) setReaderError(null);
  }, [chain]);

  const reader = chain ?? pub;

  useEffect(() => {
    if (!reader) return;
    let live = true;
    readGate(reader, chain?.account).then(
      (g) => {
        if (!live) return;
        setGate(g);
        setGateError(null);
      },
      (e) => live && setGateError(explain(e)),
    );
    return () => {
      live = false;
    };
  }, [reader, chain?.account, version, gateTick]);

  const refreshGate = useCallback(() => setGateTick((t) => t + 1), []);

  // A failed gate read retries by itself with backoff, and right away when the browser
  // reports the network is back. A successful read clears gateError (above).
  const gateTries = useRef(0);
  useEffect(() => {
    if (!gateError) {
      gateTries.current = 0;
      return;
    }
    const t = window.setTimeout(() => {
      gateTries.current++;
      refreshGate();
    }, retryDelayMs(gateTries.current));
    window.addEventListener("online", refreshGate);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("online", refreshGate);
    };
  }, [gateError, gateTick, refreshGate]);

  const setSession = useCallback((s: Session | null) => {
    setSessionState((old) => {
      if (old && old !== s) {
        // A new session may carry the same master (key rotation): zero it only when it is
        // no longer used, and keep the tree the new session signs with.
        if (old.master !== s?.master) old.master.fill(0);
        void dropKey(undefined, s ? [s.key.name] : []);
      }
      return s;
    });
  }, []);

  const patch = useCallback((id: number, p: Partial<Toast> | ((t: Toast) => Partial<Toast>)) => {
    setToasts((ts) => ts.map((t) => (t.id === id ? { ...t, ...(typeof p === "function" ? p(t) : p) } : t)));
  }, []);

  const dismissToast = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) window.clearTimeout(timer);
    timers.current.delete(id);
    setToasts((ts) => ts.filter((t) => t.id !== id));
  }, []);

  const autoDismiss = useCallback(
    (id: number) => {
      timers.current.set(id, window.setTimeout(() => dismissToast(id), OK_TTL));
    },
    [dismissToast],
  );

  const notify = useCallback<Ctx["notify"]>(
    (kind, title, detail, opts) => {
      const id = nextId.current++;
      setToasts((ts) => [...ts, { id, kind, title, detail: detail ?? null, phase: "confirmed", txs: [], tx: false }]);
      if (kind === "ok" && !opts?.sticky) autoDismiss(id);
    },
    [autoDismiss],
  );

  const run = useCallback<Ctx["run"]>(
    async function runAction(label, fn, opts) {
      const id = nextId.current++;
      setMessage(null);
      setBusy(label);
      inFlight.current++;
      setToasts((ts) => [...withoutStaleErrors(ts, label), { id, kind: "pending", title: label, detail: null, phase: "prepare", txs: [], tx: false, hidden: true }]);
      let sawTx = false;
      let sentTx = false;
      const off = onTx((e) => {
        sawTx = true;
        if (e.phase === "submitted") sentTx = true;
        patch(id, (t) =>
          e.phase === "wallet"
            ? { phase: "wallet", tx: true, hidden: false, detail: "Confirm in your wallet" }
            : { phase: "submitted", tx: true, hidden: false, txs: [...t.txs, e.hash], detail: "Waiting for confirmation" },
        );
      });
      // long PQ work before the wallet step (signing, key building) still gets a toast after a beat
      const reveal = window.setTimeout(() => patch(id, { hidden: false }), 1500);
      try {
        await fn((s) => {
          setBusy(`${label}: ${s}`);
          patch(id, (t) => ({ detail: s.replace(/…$/, ""), phase: t.phase === "submitted" && !/wallet/i.test(s) ? "submitted" : "prepare" }));
        });
        setMessage({ kind: "ok", text: `${label}: done` });
        if (sawTx) {
          patch(id, { kind: "ok", phase: "confirmed", detail: "Confirmed on-chain", hidden: false });
          autoDismiss(id);
        } else {
          // no transaction (wallet connect, key unlock): the UI itself shows the result
          dismissToast(id);
        }
        setVersion((v) => v + 1);
        return true;
      } catch (e) {
        const text = explain(e);
        setMessage({ kind: "err", text: `${label}: ${text}` });
        if (opts?.quietError) {
          dismissToast(id);
          if (sentTx) setVersion((v) => v + 1);
          return false;
        }
        // An error marked noRetry (e.g. the listing is gone) gets no Retry button.
        const final = !!(e as { noRetry?: boolean } | null)?.noRetry;
        patch(id, {
          kind: "err",
          hidden: false,
          detail: text,
          retry: final
            ? undefined
            : () => {
                dismissToast(id);
                void runAction(label, fn, opts).then((ok) => opts?.onRetried?.(ok));
              },
        });
        // Part of a multi-step action may have landed before the failure: reload views.
        if (sentTx) setVersion((v) => v + 1);
        return false;
      } finally {
        window.clearTimeout(reveal);
        off();
        setBusy(null);
        inFlight.current--;
        // A Disconnect from another tab arrived mid-action: apply it now.
        if (inFlight.current === 0 && disconnectPending.current && isDisconnected()) {
          disconnectPending.current = false;
          setSession(null);
          setChain(null);
        }
        // A wallet account/network change arrived mid-action: reload once it is over,
        // after a short pause so the outcome can be read.
        if (inFlight.current === 0 && reloadPending.current) window.setTimeout(() => window.location.reload(), 4000);
      }
    },
    [patch, autoDismiss, dismissToast],
  );

  // After a reload, reuse the wallet account this site is already authorised for (no
  // prompt). The vault stays locked: the unlocked key is never kept across reloads.
  const chainRef = useRef<Chain | null>(null);
  chainRef.current = chain;
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  useEffect(() => {
    let live = true;
    if (!isDisconnected()) {
      connect({ silent: true }).then(
        (c) => {
          if (live && c) setChain((prev) => prev ?? c);
        },
        () => undefined,
      );
    }
    // Registered once: a connected app reloads when the wallet's account or network changes.
    const eth = window.ethereum;
    // Not while an action is waiting on the wallet: that request stays tied to the old
    // account, so its outcome is shown first and the page reloads once it is over.
    const reload = () => {
      if (!chainRef.current) return;
      if (inFlight.current === 0) {
        window.location.reload();
        return;
      }
      if (reloadPending.current) return;
      reloadPending.current = true;
      notifyRef.current("ok", "Wallet changed", "The page reloads a few seconds after the request in progress finishes.");
    };
    eth?.on?.("accountsChanged", reload);
    eth?.on?.("chainChanged", reload);
    return () => {
      live = false;
      eth?.removeListener?.("accountsChanged", reload);
      eth?.removeListener?.("chainChanged", reload);
    };
  }, []);

  // Ask before leaving while a transaction is waiting for the wallet or the chain.
  const txPending = toasts.some((t) => t.kind === "pending" && t.tx);
  useEffect(() => {
    if (!txPending) return;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [txPending]);

  const connectWallet = useCallback(async () => {
    await run("Connect wallet", async () => {
      const c = await connect();
      setDisconnected(false);
      setSession(null);
      setChain(c);
    });
  }, [run, setSession]);

  const disconnect = useCallback(() => {
    setDisconnected(true);
    setSession(null);
    setChain(null);
  }, [setSession]);

  // A Disconnect in another tab disconnects this one too.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (!isDisconnectEvent(e)) return;
      // Not in the middle of an action here: it may still need the unlocked key (a key
      // rotation rebuilds the key from it). Disconnect once the action is over.
      if (inFlight.current > 0) {
        disconnectPending.current = true;
        return;
      }
      setSession(null);
      setChain(null);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [setSession]);

  return (
    <AppCtx.Provider
      value={{
        reader,
        readerError,
        retryReader,
        chain,
        session,
        busy,
        message,
        version,
        connectWallet,
        disconnect,
        setSession,
        run,
        toasts,
        dismissToast,
        notify,
        gate,
        gateError,
        refreshGate,
      }}
    >
      {children}
    </AppCtx.Provider>
  );
}

export function useApp() {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp outside provider");
  return c;
}

/** Launch gate for the connected wallet; null while loading. */
export function useGate() {
  const { gate, gateError, refreshGate } = useApp();
  return { gate, error: gateError, refresh: refreshGate };
}

/**
 * Admin actions with the connected wallet. Each runs through `run()` (busy state,
 * progress toast, error text) and resolves to true on success. They fail with a
 * readable message when no wallet is connected.
 */
export function useGateActions() {
  const { chain, run } = useApp();
  const need = (): Chain => {
    if (!chain) throw new Error("Connect the admin wallet first.");
    return chain;
  };
  return {
    setCreatorAllowed: (creator: Address, allowed: boolean) =>
      run(allowed ? "Add creator" : "Remove creator", (step) => gateTx.setCreatorAllowed(need(), creator, allowed, step)),
    openLaunches: () => run("Open launchpad", (step) => gateTx.openLaunches(need(), step)),
    transferAdmin: (to: Address) => run("Propose new admin", (step) => gateTx.transferAdmin(need(), to, step)),
    cancelAdminTransfer: () =>
      run("Cancel admin proposal", (step) => gateTx.transferAdmin(need(), "0x0000000000000000000000000000000000000000", step)),
    acceptAdmin: () => run("Accept admin role", (step) => gateTx.acceptAdmin(need(), step)),
    proposeProtocolPayout: (to: Address) => run("Propose fee wallet", (step) => gateTx.proposeProtocolPayout(need(), to, step)),
    cancelProtocolPayout: () => run("Cancel fee wallet change", (step) => gateTx.cancelProtocolPayout(need(), step)),
    executeProtocolPayout: () => run("Apply fee wallet change", (step) => gateTx.executeProtocolPayout(need(), step)),
    setLaunchBurnCost: (cost: number) => run("Set launch burn cost", (step) => gateTx.setLaunchBurnCost(need(), cost, step)),
    setLaunchPass: (collection: Address) => run("Set launch pass", (step) => gateTx.setLaunchPass(need(), collection, step)),
  };
}
