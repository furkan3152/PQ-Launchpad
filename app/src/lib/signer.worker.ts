/// <reference lib="webworker" />
// LMS trees live only inside this worker. The page sends master secrets in and gets
// public keys and signatures out.
import { KeyPurpose, buildTree, type LmsPrivateKey } from "@qwaddle/pq-signer";

/** Per tree: the digest each leaf signed while this worker was alive. */
const trees = new Map<string, { tree: LmsPrivateKey; signed: Map<number, string> }>();

type Req =
  | { id: number; op: "build"; name: string; master: Uint8Array; purpose: KeyPurpose; chainId: string; vault: string; epoch: string }
  | { id: number; op: "sign"; name: string; leaf: number; digest: Uint8Array }
  | { id: number; op: "drop"; name?: string; keep?: string[] };

const hexOf = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

self.onmessage = (e: MessageEvent<Req>) => {
  const req = e.data;
  try {
    if (req.op === "build") {
      let tree: LmsPrivateKey;
      try {
        tree = buildTree(req.master, req.purpose, BigInt(req.chainId), req.vault, BigInt(req.epoch));
      } finally {
        req.master.fill(0);
      }
      trees.set(req.name, { tree, signed: new Map() });
      self.postMessage({ id: req.id, ok: true, result: tree.publicKey() });
    } else if (req.op === "sign") {
      const t = trees.get(req.name);
      if (!t) throw new Error(`key ${req.name} is not loaded`);
      // Second line of defence next to the page's leaf record: never sign one leaf twice
      // with different messages.
      const d = hexOf(req.digest);
      const prev = t.signed.get(req.leaf);
      if (prev !== undefined && prev !== d) throw new Error(`one-time key #${req.leaf} already signed another message`);
      t.signed.set(req.leaf, d);
      self.postMessage({ id: req.id, ok: true, result: t.tree.sign(req.leaf, req.digest) });
    } else {
      if (req.name) trees.delete(req.name);
      else for (const name of [...trees.keys()]) if (!req.keep?.includes(name)) trees.delete(name);
      self.postMessage({ id: req.id, ok: true, result: null });
    }
  } catch (err) {
    self.postMessage({ id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
