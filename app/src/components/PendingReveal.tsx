import { useEffect, useState } from "react";
import type { Address } from "viem";
import { collectionAbi } from "../abi.generated";
import { CHANGE, clearPendingReveal, pendingReveals, revealExpired, type PendingReveal } from "../lib/pendingReveal";
import { finishReveal } from "../lib/session";
import { useApp } from "../state";
import { Button } from "./Button";

const RECHECK_MS = 8000;

/**
 * Shown after a reload (or a closed mint sheet) when a mint's trait reveal is still
 * missing and its window is open. Disappears once anyone stores the reveal, or the
 * window closes.
 */
export function PendingRevealStrip() {
  const { reader, chain, busy, run, connectWallet, version } = useApp();
  const [open, setOpen] = useState<PendingReveal[]>([]);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    window.addEventListener(CHANGE, bump);
    const timer = window.setInterval(bump, RECHECK_MS);
    return () => {
      window.removeEventListener(CHANGE, bump);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!reader) return;
    const list = pendingReveals(reader.chainId);
    if (!list.length) {
      setOpen([]);
      return;
    }
    let live = true;
    (async () => {
      const head = await reader.publicClient.getBlockNumber({ cacheTime: 0 });
      const still: PendingReveal[] = [];
      for (const p of list) {
        const read = { address: p.collection as Address, abi: collectionAbi } as const;
        const [goal, done] = await Promise.all([
          reader.publicClient.readContract({ ...read, functionName: "commitCount" }),
          reader.publicClient.readContract({ ...read, functionName: "revealedBatches" }),
        ]);
        if (done >= goal || revealExpired(p.block, head)) clearPendingReveal(p.chainId, p.collection);
        else still.push(p);
      }
      if (live) setOpen(still);
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [reader, version, tick]);

  // While an action runs (the mint flow reveals on its own), stay out of the way.
  const p = open[0];
  if (!p || busy) return null;

  const reveal = () => {
    if (!chain) {
      void connectWallet();
      return;
    }
    void run("Reveal traits", async (step) => {
      if (!(await finishReveal(chain, p.collection as Address, step))) throw new Error("The reveal is not stored yet. Wait a moment and try again.");
      clearPendingReveal(p.chainId, p.collection);
    });
  };

  return (
    <div className="strip" role="status">
      <span>
        Your {p.name} mint still needs its trait reveal. Reveal it within about a minute, or the items get the fallback traits.
      </span>
      <Button size="sm" variant="primary" onClick={reveal}>
        {chain ? "Reveal now" : "Connect wallet to reveal"}
      </Button>
    </div>
  );
}
