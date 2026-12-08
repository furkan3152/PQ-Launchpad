import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Same default as src/lib/chain.ts.
const DEFAULT_RPC = "http://127.0.0.1:8545";
// Same default as src/lib/pebbles.ts.
const DEFAULT_PEBBLES_API = "https://rpc.qwaddle.app";

/**
 * Production builds carry the Content-Security-Policy in a <meta> tag as well, so a host
 * that sets no headers still gets it. vercel.json sends the same policy as a header,
 * which also covers frame-ancestors (a meta tag cannot). The Render static site does not
 * read vercel.json: its headers are set in the Render dashboard, see docs/render-headers.md.
 * Where no header is set, src/lib/frame.ts keeps the app from running inside a frame.
 */
function cspMeta(rpcUrls: string[], apiUrls: string[] = []): Plugin {
  // Reads go to VITE_RPC_URL and, when set, VITE_RPC_FALLBACK_URL. The wallet RPC
  // (VITE_WALLET_RPC_URL) is only handed to the wallet, so the page never connects to it.
  // The Pebbles API (VITE_PEBBLES_API, default the RPC gateway) is fetched too.
  const rpcOrigin = [...new Set([...rpcUrls, ...apiUrls].filter(Boolean).map((u) => new URL(u).origin))].join(" ");
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self' ${rpcOrigin}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  return {
    name: "qwaddle-csp-meta",
    apply: "build",
    transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: policy }, injectTo: "head-prepend" }],
  };
}

/**
 * Opens the connection to the read RPC (DNS, TCP, TLS) while the JS bundle downloads, so the
 * first reads do not pay for the handshake. `crossorigin`: the reads are CORS fetches without
 * credentials, which use the anonymous connection pool. Only https origins (production).
 */
function rpcPreconnect(rpcUrls: string[]): Plugin {
  const origins = [...new Set(rpcUrls.filter((u) => u.startsWith("https://")).map((u) => new URL(u).origin))];
  return {
    name: "qwaddle-rpc-preconnect",
    apply: "build",
    transformIndexHtml: () => origins.map((href) => ({ tag: "link", attrs: { rel: "preconnect", href, crossorigin: "" }, injectTo: "head" as const })),
  };
}

/** Same defaults as PUBLIC_RPC in src/lib/chain.ts. */
const PUBLIC_RPC: Record<string, string> = {
  "4663": "https://rpc.mainnet.chain.robinhood.com",
  "46630": "https://rpc.testnet.chain.robinhood.com",
};

/**
 * True when a URL looks like it carries a provider key: a known keyed provider host, a
 * /v2/<x> or /v3/<x> style path, or a key-like query parameter. Wallets keep the URL they
 * are given in wallet_addEthereumChain for good, so it must never carry a key.
 */
function looksKeyed(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (/(^|\.)(alchemy\.com|alchemyapi\.io|infura\.io|quiknode\.pro|quicknode\.com|ankr\.com|blastapi\.io|chainstack\.com|drpc\.org|getblock\.io)$/i.test(u.hostname)) {
    return true;
  }
  if (/\/v[0-9]+\/[^/]+/.test(u.pathname)) return true;
  return [...u.searchParams.keys()].some((k) => /key|token|secret/i.test(k));
}

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  // Same order as WALLET_RPC in src/lib/chain.ts.
  const walletRpc = env.VITE_WALLET_RPC_URL || PUBLIC_RPC[env.VITE_CHAIN_ID ?? ""] || env.VITE_RPC_URL || "";
  if (command === "build" && walletRpc && looksKeyed(walletRpc)) {
    throw new Error(
      "The wallet RPC (VITE_WALLET_RPC_URL, or VITE_RPC_URL when that is unset) looks like a keyed provider URL. " +
        "Wallets store it for good. Set VITE_WALLET_RPC_URL to the chain's public endpoint.",
    );
  }
  return {
    plugins: [
      react(),
      cspMeta([env.VITE_RPC_URL || DEFAULT_RPC, env.VITE_RPC_FALLBACK_URL ?? ""], [env.VITE_PEBBLES_API || DEFAULT_PEBBLES_API]),
      rpcPreconnect([env.VITE_RPC_URL || DEFAULT_RPC, env.VITE_RPC_FALLBACK_URL ?? ""]),
    ],
    worker: { format: "es" },
    server: {
      headers: {
        "Content-Security-Policy":
          "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' http://127.0.0.1:8545 http://localhost:8545 ws://localhost:*; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      },
    },
  };
});
