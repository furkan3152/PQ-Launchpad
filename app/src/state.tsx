import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Address, Hex } from "viem";
import { connect, explain, onTx, publicReader, type Chain, type Reader } from "./lib/chain";
import * as gateTx from "./lib/gate";
import { readGate, type GateState } from "./lib/gate";
import type { KeyFile } from "./lib/keystore";
import { dropKey, type PqKey } from "./lib/pq";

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

interface Ctx {
  /** Connected wallet's chain, or the public RPC reader when no wallet is connected. */
  reader: Reader | null;
  readerError: string | null;
  chain: Chain | null;
  session: Session | null;
  busy: string | null;
  message: { kind: "ok" | "err"; text: string } | null;
  /** Bumped after every successful transaction so views reload. */
  version: number;
  connectWallet: () => Promise<void>;
  /** Forgets the connected wallet in this tab (the wallet itself stays authorised). */
  disconnect: () => void;
  setSession: (s: Session | null) => void;
  /** Runs an action with a progress line and a result toast. */
  /**
   * Runs `fn` with a progress toast. Resolves true on success. A failed run's toast offers
   * Retry (unless the error is marked noRetry); `onRetried` gets the outcome of each such
   * retry, so a dialog that started the action can follow it.
   */
  run: (label: string, fn: (step: (s: string) => void) => Promise<unknown>, onRetried?: (ok: boolean) => void) => Promise<boolean>;
  toasts: Toast[];
  dismissToast: (id: number) => void;
  /** Shows a non-transaction notice. */
  notify: (kind: "ok" | "err", title: string, detail?: string) => void;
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

  useEffect(() => {
    publicReader().then(setPub, (e) => setReaderError(explain(e)));
  }, []);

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
    (kind, title, detail) => {
      const id = nextId.current++;
      setToasts((ts) => [...ts, { id, kind, title, detail: detail ?? null, phase: "confirmed", txs: [], tx: false }]);
      if (kind === "ok") autoDismiss(id);
    },
    [autoDismiss],
  );

  const run = useCallback<Ctx["run"]>(
    async function runAction(label, fn, onRetried) {
      const id = nextId.current++;
      setMessage(null);
      setBusy(label);
      inFlight.current++;
      setToasts((ts) => [...ts, { id, kind: "pending", title: label, detail: null, phase: "prepare", txs: [], tx: false, hidden: true }]);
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
                void runAction(label, fn, onRetried).then((ok) => onRetried?.(ok));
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
        // A wallet account/network change arrived mid-action: reload once it is over,
        // after a short pause so the outcome can be read.
        if (inFlight.current === 0 && reloadPending.current) window.setTimeout(() => window.location.reload(), 4000);
      }
    },
    [patch, autoDismiss, dismissToast],
  );

  const listening = useRef(false);
  const connectWallet = useCallback(async () => {
    await run("Connect wallet", async () => {
      const c = await connect();
      setSession(null);
      setChain(c);
      if (listening.current) return;
      listening.current = true;
      // The page reloads when the wallet switches account or network, but not while an
      // action is waiting on the wallet: that request stays tied to the old account, so
      // finish showing its outcome first.
      const onChange = () => {
        if (inFlight.current === 0) {
          window.location.reload();
          return;
        }
        if (reloadPending.current) return;
        reloadPending.current = true;
        notify("ok", "Wallet changed", "The page reloads a few seconds after the request in progress finishes.");
      };
      window.ethereum?.on?.("accountsChanged", onChange);
      window.ethereum?.on?.("chainChanged", onChange);
    });
  }, [run, setSession, notify]);

  const disconnect = useCallback(() => {
    setSession(null);
    setChain(null);
  }, [setSession]);

  return (
    <AppCtx.Provider
      value={{
        reader,
        readerError,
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
  };
}
