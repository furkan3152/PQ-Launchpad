/**
 * Apology for the cancelled Genesis mint (Fri Dec 18 2026), shown at the top of Home and on the
 * Genesis collection page while lib/launch GENESIS_MINT_CANCELLED is set. Not dismissible.
 */
import { GENESIS_MINT_CANCELLED } from "../lib/launch";
import { Kicker } from "./Badge";
import { Qelvin } from "./Qelvin";

export function GenesisApology({ className = "" }: { className?: string }) {
  if (!GENESIS_MINT_CANCELLED) return null;
  return (
    <section className={`gx-sorry px-frame rise ${className}`} aria-labelledby="gx-sorry-h">
      <div className="gx-sorry-q" aria-hidden>
        <Qelvin pose="think" size={72} />
      </div>
      <div className="gx-sorry-b">
        <Kicker tone="feet">Genesis · Dec 18, 2026</Kicker>
        <h2 id="gx-sorry-h" className="t-brand-md">
          We're sorry: the Genesis mint is cancelled
        </h2>
        <p>
          We've decided to cancel the Qwaddle Genesis mint. Everyone who minted has been refunded in full, and you keep your Genesis. Cancelling Genesis
          doesn't mean Qwaddle stops: development continues.
        </p>
        <p>
          Instead of a platform collection of our own, we're focusing on creators: helping other projects launch their collections in post-quantum
          vaults on Robinhood Chain.
        </p>
        <p className="gx-sorry-thanks">Thank you for your trust, and sorry for the trouble.</p>
      </div>
    </section>
  );
}
