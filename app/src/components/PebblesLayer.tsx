/**
 * Pebbles UI that lives over every page, loaded lazily after the first paint (App.tsx):
 * - polls the connected wallet's Pebbles every 60 s while the tab is visible and feeds the
 *   header chip (lib/pebbles setMine);
 * - shows a pixel pebble-drop toast when the total goes up;
 * - offers to link the referrer of a ?ref=CODE link (personal_sign, only on a click).
 * The Pebbles API being down only means none of this shows.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useApp } from "../state";
import {
  APP_CHAIN,
  bindReferral,
  clearRef,
  dismissRef,
  fmtPebbles,
  getWallet,
  PebblesError,
  refDismissed,
  referralErrorText,
  referralMessage,
  setMine,
  storedRef,
  type WalletPebbles,
} from "../lib/pebbles";
import { Button } from "./Button";
import { IconButton } from "./Button";
import { PebbleIcon } from "./Pebble";
import { useReducedMotion } from "./motion";

const POLL_MS = 60_000;

interface Drop {
  id: number;
  n: number;
}

export default function PebblesLayer() {
  const { chain } = useApp();
  const wallet = chain?.account ?? null;
  const [info, setInfo] = useState<WalletPebbles | null>(null);
  const [drops, setDrops] = useState<Drop[]>([]);
  const last = useRef<{ wallet: string; total: number } | null>(null);
  const nextId = useRef(1);

  const poll = useCallback(async () => {
    if (!wallet) return;
    try {
      const w = await getWallet(wallet, "");
      setInfo(w);
      setMine(wallet, w.pebbles);
      const prev = last.current;
      if (prev && prev.wallet === wallet.toLowerCase() && w.pebbles > prev.total) {
        const id = nextId.current++;
        setDrops((d) => [...d.slice(-2), { id, n: w.pebbles - prev.total }]);
        window.setTimeout(() => setDrops((d) => d.filter((x) => x.id !== id)), 5200);
      }
      last.current = { wallet: wallet.toLowerCase(), total: w.pebbles };
    } catch {
      // API down or rate limited: keep the last figure, try again on the next tick.
    }
  }, [wallet]);

  useEffect(() => {
    setInfo(null);
    last.current = null;
    if (!wallet) {
      setMine(null, null);
      return;
    }
    void poll();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void poll();
    }, POLL_MS);
    const onVis = () => document.visibilityState === "visible" && void poll();
    document.addEventListener("visibilitychange", onVis);
    // Another part of the app (the Pebbles page) can ask for a fresh read.
    window.addEventListener("qwaddle:pebbles-refresh", onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("qwaddle:pebbles-refresh", onVis);
    };
  }, [wallet, poll]);

  return (
    <>
      {drops.length > 0 &&
        createPortal(
          <div className="pb-drops" aria-live="polite">
            {drops.map((d) => (
              <PebbleDrop key={d.id} n={d.n} onClose={() => setDrops((x) => x.filter((y) => y.id !== d.id))} />
            ))}
          </div>,
          document.body,
        )}
      {wallet && <ReferralPrompt wallet={wallet} info={info} onBound={() => void poll()} />}
    </>
  );
}

/** "+15 Pebbles 🪨" with a pixel pebble dropping onto a tiny pile. */
export function PebbleDrop({ n, onClose }: { n: number; onClose?: () => void }) {
  const reduce = useReducedMotion();
  return (
    <div className={`pb-drop px-frame ${reduce ? "still" : ""}`} role="status">
      <div className="pb-drop-art" aria-hidden>
        <span className="pb-drop-fall">
          <PebbleIcon size={24} />
        </span>
        <span className="pb-drop-pile">
          <PebbleIcon size={18} />
          <PebbleIcon size={14} />
        </span>
      </div>
      <div className="pb-drop-t">
        <b>
          +{fmtPebbles(n)} Pebbles <span aria-hidden>🪨</span>
        </b>
        <span>Qelvin dropped you some pebbles.</span>
      </div>
      {onClose && <IconButton className="pb-drop-x" icon="x" label="Dismiss" size="sm" plain onClick={onClose} />}
    </div>
  );
}

// ------------------------------------------------------------------ referral bind

function ReferralPrompt({ wallet, info, onBound }: { wallet: string; info: WalletPebbles | null; onBound: () => void }) {
  const { chain } = useApp();
  const [code] = useState(() => storedRef());
  const [hidden, setHidden] = useState(() => (code ? refDismissed(wallet, code) : true));
  const [state, setState] = useState<{ kind: "idle" | "busy" | "ok" | "err"; text?: string; final?: boolean }>({ kind: "idle" });

  useEffect(() => {
    setHidden(code ? refDismissed(wallet, code) : true);
    setState({ kind: "idle" });
  }, [wallet, code]);

  if (!code || hidden || !chain) return null;
  // Known not to apply: already linked, window over, or the visitor's own code.
  if (state.kind !== "ok" && info && (info.referredBy || !info.canBindReferral || info.referralCode === code)) return null;

  const dismiss = () => {
    dismissRef(wallet, code);
    setHidden(true);
  };

  const link = async () => {
    setState({ kind: "busy" });
    try {
      const message = referralMessage(APP_CHAIN, chain.account, code);
      const signature = await chain.walletClient.signMessage({ account: chain.account, message });
      await bindReferral(message, signature);
      clearRef();
      setState({ kind: "ok", text: `Linked to ${code}. You both earn Pebbles once you open a vault and mint or trade.` });
      onBound();
    } catch (e) {
      const c = (e as { code?: number; cause?: { code?: number } }).code ?? (e as { cause?: { code?: number } }).cause?.code;
      const declined = c === 4001 || /reject|denied|declined/i.test(String((e as Error)?.message ?? ""));
      // Already linked, window over, own code, unknown code: trying again cannot help.
      const final = e instanceof PebblesError && (e.status === 409 || e.status === 404 || (e.status === 400 && /itself|cycle/i.test(e.message)));
      if (final) clearRef();
      setState({ kind: "err", text: declined ? "You declined the signature. Nothing was linked." : referralErrorText(e), final });
    }
  };

  return createPortal(
    <aside className="pb-ref px-frame" aria-label="Referral">
      <IconButton className="pb-ref-x" icon="x" label="Dismiss" size="sm" plain onClick={dismiss} />
      <div className="pb-ref-h">
        <PebbleIcon size={20} />
        <b>
          Joined via <span className="mono">{code}</span>?
        </b>
      </div>
      {state.kind === "ok" ? (
        <p className="small ok">{state.text}</p>
      ) : (
        <>
          <p className="small muted">Link your referrer: sign a free message in your wallet (no transaction, no gas). One link per wallet.</p>
          {state.kind === "err" && (
            <p className="small err" role="alert">
              {state.text}
            </p>
          )}
          <div className="row tight">
            {!state.final && (
              <Button size="sm" variant="primary" loading={state.kind === "busy"} onClick={() => void link()}>
                Link your referrer
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={dismiss}>
              {state.final ? "Close" : "Not now"}
            </Button>
          </div>
        </>
      )}
    </aside>,
    document.body,
  );
}
