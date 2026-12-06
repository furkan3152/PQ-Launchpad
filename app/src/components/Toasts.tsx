import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { explorerTx } from "../lib/chain";
import { useApp, type Toast } from "../state";
import { IconButton } from "./Button";
import { Icon } from "./Icon";
import { Qelvin } from "./Qelvin";

const STEPS = ["Wallet", "Submitted", "Confirmed"] as const;
const PHASE_INDEX: Record<Toast["phase"], number> = { prepare: -1, wallet: 0, submitted: 1, confirmed: 3 };

function StepMeter({ phase }: { phase: Toast["phase"] }) {
  const at = PHASE_INDEX[phase];
  return (
    <ol className="steps" aria-label="Transaction progress">
      {STEPS.map((s, i) => (
        <li key={s} className={i < at ? "done" : i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}>
          {s}
        </li>
      ))}
    </ol>
  );
}

function ToastItem({ t, onDismiss }: { t: Toast; onDismiss: () => void }) {
  const last = t.txs[t.txs.length - 1];
  const link = last ? explorerTx(last) : null;
  return (
    <div className={`toast is-${t.kind}`} role={t.kind === "err" ? "alert" : "status"}>
      <div className="ic" aria-hidden>
        <Qelvin key={t.kind} pose={t.kind === "pending" ? "walk" : t.kind === "ok" ? "celebrate" : "sad"} size={40} once={t.kind === "ok"} />
      </div>
      <div className="body">
        <div className="t">{t.kind === "err" ? `${t.title} failed` : t.title}</div>
        {t.detail && <div className="d">{t.detail}</div>}
        {t.tx && t.kind !== "err" && <StepMeter phase={t.phase} />}
        {(link || t.retry || (last && !link)) && (
          <div className="acts">
            {link && (
              <a href={link} target="_blank" rel="noreferrer noopener">
                View transaction <Icon name="ext" size="sm" />
              </a>
            )}
            {!link && last && <span className="mono faint">{`${last.slice(0, 10)}…${last.slice(-6)}`}</span>}
            {t.kind === "err" && t.retry && (
              <button type="button" onClick={t.retry}>
                <Icon name="refresh" size="sm" /> Retry
              </button>
            )}
          </div>
        )}
      </div>
      {t.kind !== "pending" && <IconButton className="close" icon="x" label="Dismiss" size="sm" plain onClick={onDismiss} />}
      {t.kind === "ok" && <span className="bar" aria-hidden />}
    </div>
  );
}

/**
 * Top-right toast stack under the header on desktop (full width above the tab bar on mobile). It publishes its
 * height as --toast-space so the page can scroll its last content clear of it.
 */
export function ToastRegion() {
  const { toasts, dismissToast } = useApp();
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => document.documentElement.style.setProperty("--toast-space", `${el.offsetHeight ? el.offsetHeight + 16 : 0}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty("--toast-space");
    };
  }, []);

  return createPortal(
    <div className="toasts" ref={ref} aria-live="polite" aria-label="Notifications">
      {toasts.filter((t) => !t.hidden).map((t) => (
        <ToastItem key={t.id} t={t} onDismiss={() => dismissToast(t.id)} />
      ))}
    </div>,
    document.body,
  );
}
