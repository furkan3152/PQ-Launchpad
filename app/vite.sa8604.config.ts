import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Temporary local preview config (removed after use).
export default defineConfig({
  plugins: [react()],
  worker: { format: "es" },
  publicDir: "/tmp/claude-0/s/908676517461/scratchpad/public",
  server: {
    port: 5184,
    strictPort: true,
    headers: {
      "Content-Security-Policy":
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' http://127.0.0.1:8604 ws://localhost:*; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    },
  },
});
