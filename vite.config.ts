import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "client",
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "../dist",
    emptyOutDir: true,
  },
  server: {
    // Local dev: the Vite dev server proxies /api/* to the standalone
    // Node server (run `node server.mjs` in another terminal, port 3001).
    proxy: {
      "/api": "http://localhost:3001",
    },
  },
});
