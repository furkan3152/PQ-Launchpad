import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { connect, explain, type Chain } from "./lib/chain";
import type { KeyFile } from "./lib/keystore";
import { dropKey, type PqKey } from "./lib/pq";

export interface Session {
  file: KeyFile;
  master: Uint8Array;
  key: PqKey;
  accountId: bigint;
}

interface Ctx {
  chain: Chain | null;
  session: Session | null;
  busy: string | null;
  message: { kind: "ok" | "err"; text: string } | null;
  /** Bumped after every successful transaction so views reload. */
  version: number;
  connectWallet: () => Promise<void>;
  setSession: (s: Session | null) => void;
  /** Runs an action with a progress line and a result toast. */
  run: (label: string, fn: (step: (s: string) => void) => Promise<unknown>) => Promise<boolean>;
}

const AppCtx = createContext<Ctx | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [chain, setChain] = useState<Chain | null>(null);
  const [session, setSessionState] = useState<Session | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Ctx["message"]>(null);
  const [version, setVersion] = useState(0);

  const setSession = useCallback((s: Session | null) => {
    setSessionState((old) => {
      if (old && old !== s) {
        old.master.fill(0);
        void dropKey();
      }
      return s;
    });
  }, []);

  const run = useCallback<Ctx["run"]>(async (label, fn) => {
    setMessage(null);
    setBusy(label);
    try {
      await fn((s) => setBusy(`${label}: ${s}`));
      setMessage({ kind: "ok", text: `${label}: done` });
      setVersion((v) => v + 1);
      return true;
    } catch (e) {
      setMessage({ kind: "err", text: `${label}: ${explain(e)}` });
      return false;
    } finally {
      setBusy(null);
    }
  }, []);

  const connectWallet = useCallback(async () => {
    await run("Connect", async () => {
      const c = await connect();
      setSession(null);
      setChain(c);
      window.ethereum?.on?.("accountsChanged", () => window.location.reload());
      window.ethereum?.on?.("chainChanged", () => window.location.reload());
    });
  }, [run, setSession]);

  return (
    <AppCtx.Provider value={{ chain, session, busy, message, version, connectWallet, setSession, run }}>
      {children}
    </AppCtx.Provider>
  );
}

export function useApp() {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp outside provider");
  return c;
}
