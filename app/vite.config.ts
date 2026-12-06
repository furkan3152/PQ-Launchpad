import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Same default as src/lib/chain.ts.
const DEFAULT_RPC = "http://127.0.0.1:8545";

/**
 * Production builds carry the Content-Security-Policy in a <meta> tag as well, so a host
 * that sets no headers still gets it. vercel.json sends the same policy as a header,
 * which also covers frame-ancestors (a meta tag cannot).
 */
function cspMeta(rpcUrl: string): Plugin {
  const rpcOrigin = new URL(rpcUrl).origin;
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

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    plugins: [react(), cspMeta(env.VITE_RPC_URL || DEFAULT_RPC)],
    worker: { format: "es" },
    server: {
      headers: {
        "Content-Security-Policy":
          "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' http://127.0.0.1:8545 http://localhost:8545 ws://localhost:*; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      },
    },
  };
});
