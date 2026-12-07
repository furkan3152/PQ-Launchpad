/**
 * Fixed gas limits for the LMS-signed vault calls (execute, startRecovery).
 *
 * Why fixed: the wallet, or viem, would otherwise estimate gas with eth_estimateGas, and
 * that estimate needs the real signature (execute() verifies it before it runs the op, so a
 * dummy signature only reverts with BadSignature). Estimating would therefore send the
 * signature to an RPC before the wallet prompt, where the user may still cancel. A leaf
 * whose signature was published but never landed could later be signed again by another
 * device for a different message: two public signatures for one leaf. With a fixed limit
 * the signature leaves the browser only inside the transaction the user confirmed.
 *
 * How the numbers were measured (contracts/scripts/measure-execute-gas.ts, Hardhat/EDR,
 * optimizer on, 300 samples per op, each with a fresh leaf and message):
 * - every op type with its heaviest normal data: list/unvault/transfer of a freshly minted
 *   token whose reveal batches the op itself stores (two pending batches, the most the
 *   vault's touch settles), transfer of a listed token (closes the listing), withdraw to a
 *   new address (account creation), rotations and recovery with their leaf-0 proofs
 *   (two LMS verifications);
 * - the limit is eth_estimateGas with the real signature (the smallest limit at which the
 *   call succeeds, so the 63/64 rule of the op's self-call and refunds are included);
 * - LMS verification gas depends on the message: W4 needs one SHA-256 per chain step and the
 *   steps per signature vary (random messages: ~510 on average, at most 990 for any message).
 *   A linear fit of gas on steps gives the cost per step (281 gas in the run below, the
 *   largest of the per-op fits; the script now pools them, which is never larger); each table entry is the largest sample moved to the worst case of 990
 *   steps per signature, plus 30%, rounded up to 10,000. Measured 2026-12-07: 3,300 samples,
 *   steps per signature 405..660 seen.
 * On Arbitrum Orbit chains only the gas used is charged, so a generous limit costs nothing.
 * The L1 data part of the gas on Arbitrum chains is added at send time (see session.ts).
 *
 * Re-measure after any change to QwaddleVault, LMSVerifier or QwaddleCollection:
 *   cd contracts && npx hardhat run scripts/measure-execute-gas.ts
 * The script fails when a limit here is below the measured worst case.
 */
export const GAS_MARGIN_PCT = 130;

/** execute() gas limit per op type (OpType numbers). */
export const EXECUTE_GAS: Readonly<Record<number, number>> = {
  2: 690_000, // WithdrawEth (largest sample 415,566)
  3: 900_000, // UnvaultNft (largest sample 581,856)
  4: 860_000, // TransferNft (largest sample 567,452)
  5: 950_000, // List (largest sample 621,099)
  6: 650_000, // Cancel (largest sample 386,195)
  7: 1_270_000, // RotateKey (largest sample 729,785)
  8: 660_000, // SetCosigner (largest sample 383,656)
  9: 650_000, // CancelRecovery (largest sample 388,462)
  11: 1_250_000, // RotateRecovery (largest sample 729,840)
  // PLACEHOLDER, NOT MEASURED: BurnNft and ArmLaunch came with burn-to-launch after the run
  // above. Conservative guesses (BurnNft above UnvaultNft: it may settle two pending reveal
  // batches and closes a listing; ArmLaunch only moves a counter). A body estimate above
  // these still raises the limit (executeGasLimit). Replace with measured values: add both
  // ops to contracts/scripts/measure-execute-gas.ts and re-run it.
  12: 1_100_000, // BurnNft (PLACEHOLDER, not measured)
  13: 800_000, // ArmLaunch (PLACEHOLDER, not measured)
};

/** startRecovery() gas limit (recovery signature plus the new key's leaf-0 proof). */
export const START_RECOVERY_GAS = 1_400_000; // largest sample 780,174; re-measured after the withdraw change (suggested 1.32M), rounded up

/**
 * execute() without its op body (signature check, leaf bookkeeping, the self-call), worst
 * case plus margin. An op body that needs more than the table assumes gets this plus its
 * own estimate, which is made without any signature (eth_estimateGas of runOp from the
 * vault address). The app signs nothing when that estimate fails, and it refuses contract
 * recipients for withdrawals (session.ts): a body whose gas use the estimate cannot predict
 * would revert execute() with OutOfGas after the signature was published.
 */
export const EXECUTE_OVERHEAD_GAS = 600_000; // worst case 457,973

/** Arbitrum's per-transaction gas cap. */
const MAX_TX_GAS = 32_000_000n;

/** Gas limit for execute(opType) whose body alone was estimated at `body` (null: unknown). */
export function executeGasLimit(opType: number, body: bigint | null): bigint {
  const fixed = EXECUTE_GAS[opType];
  if (fixed === undefined) throw new Error(`No gas limit for vault operation ${opType}`);
  const table = BigInt(fixed);
  if (body === null) return table;
  // The body runs in a self-call that gets at most 63/64 of the gas left.
  let dynamic = BigInt(EXECUTE_OVERHEAD_GAS) + (body * 64n * BigInt(GAS_MARGIN_PCT)) / (63n * 100n);
  if (dynamic > MAX_TX_GAS) dynamic = MAX_TX_GAS; // an absurd estimate from the RPC must not ask the wallet for more
  return dynamic > table ? dynamic : table;
}
