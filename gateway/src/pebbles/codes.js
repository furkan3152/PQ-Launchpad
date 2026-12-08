import { keccak256, stringToBytes } from "viem";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford base32: no I, L, O, U

/** 8-character referral code of a wallet: Crockford base32 of the first 40 bits of keccak256. */
export function referralCode(wallet) {
  const h = keccak256(stringToBytes(`qwaddle-referral:${String(wallet).toLowerCase()}`));
  let n = BigInt(h.slice(0, 12)); // 0x + 10 hex digits = 40 bits
  let out = "";
  for (let i = 0; i < 8; i++) {
    out = ALPHABET[Number(n & 31n)] + out;
    n >>= 5n;
  }
  return out;
}

export const CODE_RE = /^[0-9A-HJKMNP-TV-Z]{8}$/;
export const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
