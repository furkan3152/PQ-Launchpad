// Builds LMS trees for measure-execute-gas.ts off the main thread (about 1 s each).
import { parentPort } from "node:worker_threads";
import { sha256 } from "@noble/hashes/sha2.js";
import { buildTree } from "@qwaddle/pq-signer";

parentPort.on("message", ({ id, label, purpose, scope }) => {
  const master = sha256(new TextEncoder().encode(`measure-execute-gas/${label}`));
  const k = buildTree(master, purpose, 31337n, scope, 0n);
  parentPort.postMessage({ id, key: { lms: k.lms, ots: k.ots, I: k.I, seed: k.seed, tree: k.tree } });
});
