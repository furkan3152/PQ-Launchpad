/// <reference lib="webworker" />
// LMS trees live only inside this worker. The page sends master secrets in and gets
// public keys and signatures out.
import { KeyPurpose, buildTree, type LmsPrivateKey } from "@qwaddle/pq-signer";

const trees = new Map<string, LmsPrivateKey>();

type Req =
  | { id: number; op: "build"; name: string; master: Uint8Array; purpose: KeyPurpose; chainId: string; epoch: string }
  | { id: number; op: "sign"; name: string; leaf: number; digest: Uint8Array }
  | { id: number; op: "drop"; name?: string };

self.onmessage = (e: MessageEvent<Req>) => {
  const req = e.data;
  try {
    if (req.op === "build") {
      const tree = buildTree(req.master, req.purpose, BigInt(req.chainId), BigInt(req.epoch));
      req.master.fill(0);
      trees.set(req.name, tree);
      self.postMessage({ id: req.id, ok: true, result: tree.publicKey() });
    } else if (req.op === "sign") {
      const tree = trees.get(req.name);
      if (!tree) throw new Error(`key ${req.name} is not loaded`);
      self.postMessage({ id: req.id, ok: true, result: tree.sign(req.leaf, req.digest) });
    } else {
      if (req.name) trees.delete(req.name);
      else trees.clear();
      self.postMessage({ id: req.id, ok: true, result: null });
    }
  } catch (err) {
    self.postMessage({ id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
