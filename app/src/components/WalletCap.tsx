import { ButtonLink } from "./Button";
import { Qelvin } from "./Qelvin";

/**
 * Replaces the stepper and mint button once the connected wallet has minted its
 * per-wallet allowance: a sunken framed note with a shield Qelvin and a way to the vault.
 */
export function WalletCapNote({ max, compact }: { max: bigint | number; compact?: boolean }) {
  return (
    <div className={`cap-note panel sunken ${compact ? "compact" : ""}`} role="status">
      <Qelvin pose="shield" size={40} />
      <div className="cap-note-t">
        <b>You minted the max {Number(max).toLocaleString("en-US")} per wallet</b>
        <span>They are in your vault.</span>
      </div>
      <ButtonLink to="/me" variant="secondary" size="sm" iconRight="arrow">
        Open vault
      </ButtonLink>
    </div>
  );
}
