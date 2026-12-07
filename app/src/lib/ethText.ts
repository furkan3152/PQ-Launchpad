/**
 * ETH amount text: parsing what people type and formatting wei for display.
 * Pure functions (no React), so they are easy to check on their own.
 */
import { formatEther, parseEther } from "viem";

/** Largest amount an ETH field accepts (1 billion ETH); anything above is a typo. */
export const MAX_ETH_INPUT = 10n ** 9n * 10n ** 18n;

/**
 * Accepts a decimal comma ("0,01" from a comma-locale keypad) as a decimal point.
 * "1,000" stays as typed: it could mean one thousand or one, so the field asks instead
 * of guessing. Nothing else is rewritten: a minus sign, an exponent or a unit makes the
 * text invalid rather than silently becoming a different number.
 */
export function normalizeEthText(s: string): string {
  const t = s.trim();
  const m = /^(\d*),(\d+)$/.exec(t);
  if (!m) return t;
  const int = m[1] ?? "";
  const dec = m[2] ?? "";
  if (/^[1-9]/.test(int) && dec.length === 3) return t;
  return `${int}.${dec}`;
}

/** Why an ETH field's text is not usable, or null when it is (or is empty). */
export function ethInputError(s: string, opts: { allowZero?: boolean } = {}): string | null {
  const t = normalizeEthText(s);
  if (t === "") return null;
  if (/^[-−]/.test(t)) return "Enter a positive amount, like 0.01.";
  if (/^\d+,\d{3}$/.test(t)) return "Use a dot for decimals, like 0.01. Leave out thousands separators.";
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t) || /^0\d/.test(t)) return "Enter a plain number, like 0.01.";
  const dec = t.split(".")[1] ?? "";
  if (dec.length > 18) return "Use at most 18 decimals.";
  const v = parseEther(t as `${number}`);
  if (v > MAX_ETH_INPUT) return "That amount is too large.";
  if (v === 0n && !opts.allowZero) return "Enter an amount above 0.";
  return null;
}

/** Parses a typed ETH amount; null when empty or invalid (see ethInputError). Zero parses to 0n. */
export function parseEthInput(s: string): bigint | null {
  const t = normalizeEthText(s);
  if (t === "" || ethInputError(t, { allowZero: true })) return null;
  return parseEther(t as `${number}`);
}

/** "1234567" -> "1,234,567" without going through Number (exact for any size). */
export const groupInt = (i: string) => i.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** Exact ETH amount with every decimal ("0.00012345"), for prices and amounts someone pays. */
export function ethFull(wei: bigint): string {
  if (wei < 0n) return `−${ethFull(-wei)}`;
  const [i = "0", d] = formatEther(wei).split(".");
  return `${groupInt(i)}${d ? `.${d}` : ""}`;
}

/**
 * Short ETH amount for stats and balances: at most `digits` decimals, cut rather than
 * rounded so a balance never reads higher than it is. Non-zero dust shows as "<0.0001".
 */
export function ethShort(wei: bigint, digits = 4): string {
  if (wei === 0n) return "0";
  if (wei < 0n) return `−${ethShort(-wei, digits)}`;
  const [i = "0", d = ""] = formatEther(wei).split(".");
  const dd = d.slice(0, digits).replace(/0+$/, "");
  if (i === "0" && !dd) return `<${(10 ** -digits).toFixed(digits)}`;
  return `${groupInt(i)}${dd ? `.${dd}` : ""}`;
}

/** Same as ethShort for a plain number of ETH (animated tickers). */
export function ethNumText(n: number, digits = 4): string {
  if (n === 0) return "0";
  if (n < 0) return `−${ethNumText(-n, digits)}`;
  const min = 10 ** -digits;
  if (n < min) return `<${min.toFixed(digits)}`;
  return n.toLocaleString("en-US", { maximumFractionDigits: digits, roundingMode: "trunc" } as Intl.NumberFormatOptions);
}

/** Plain decimal string for an input value: exact, so it parses back to the same wei. */
export const ethInputText = (wei: bigint) => formatEther(wei);
