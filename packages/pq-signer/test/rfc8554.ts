/**
 * Extracts the Appendix F test cases straight from the RFC 8554 text so the
 * vectors are never hand-copied.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const RFC = readFileSync(join(here, "vectors", "rfc8554.txt"), "utf8");

function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) throw new Error("odd hex length");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** Text between two headings inside Appendix F. */
function section(start: string, end: string): string {
  const appendix = RFC.indexOf("Appendix F.  Test Cases\n\n   This section");
  if (appendix < 0) throw new Error("Appendix F not found");
  const s = RFC.indexOf(start, appendix);
  const e = RFC.indexOf(end, s + start.length);
  if (s < 0 || e < 0) throw new Error(`section ${start} not found`);
  return RFC.slice(s + start.length, e);
}

/** Concatenate every hex value in a section, in order. */
function hexValues(text: string): string {
  let out = "";
  for (const raw of text.split("\n")) {
    if (/^(McGrew|RFC 8554)/.test(raw.trim())) continue; // page headers/footers
    let line = raw.split("#")[0]!.split("|")[0]!;
    line = line.replace(/\[[0-9]+\]:?/g, ""); // y[12], path[3], sig[0]:
    for (const tok of line.trim().split(/\s+/)) {
      if (/^[0-9a-f]{2,}$/.test(tok) && tok.length % 2 === 0) out += tok;
    }
  }
  return out;
}

/** Named single-value fields (e.g. SEED, I) inside a section, in order. */
function fields(text: string, name: string): string[] {
  const lines = text.split("\n");
  const found: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i]!.match(new RegExp(`^\\s+${name}\\s+([0-9a-f]+)\\s*$`));
    if (!m) continue;
    let v = m[1]!;
    for (let j = i + 1; j < lines.length; j++) {
      const c = lines[j]!.match(/^\s{10,}([0-9a-f]+)\s*$/);
      if (!c) break;
      v += c[1]!;
    }
    found.push(v);
  }
  return found;
}

export interface TestCase {
  publicKey: Uint8Array;
  message: Uint8Array;
  signature: Uint8Array;
}

export function testCase(n: 1 | 2): TestCase {
  const pubEnd = `Test Case ${n} Message`;
  const msgEnd = `Test Case ${n} Signature`;
  const sigEnd = n === 1 ? "Test Case 2 Private Key" : "Acknowledgements";
  return {
    publicKey: hexToBytes(hexValues(section(`Test Case ${n} Public Key`, pubEnd))),
    message: hexToBytes(hexValues(section(pubEnd, msgEnd))),
    signature: hexToBytes(hexValues(section(msgEnd, sigEnd))),
  };
}

/** Test Case 2 private key material: [top level, second level]. */
export function testCase2Private(): { seed: Uint8Array; I: Uint8Array }[] {
  const text = section("Test Case 2 Private Key", "Test Case 2 Public Key");
  const seeds = fields(text, "SEED");
  const ids = fields(text, "I");
  if (seeds.length !== 2 || ids.length !== 2) throw new Error("unexpected private key layout");
  return [0, 1].map((k) => ({ seed: hexToBytes(seeds[k]!), I: hexToBytes(ids[k]!) }));
}
