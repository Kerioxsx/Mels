import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Browser bridge to the Rust simulator for `vite` and `vite preview`, so the
// UI runs (and is tested) outside the desktop app. It pipes the request body
// to `jeroo api <cmd>`. Dev and preview only; never part of a build.
function jerooBridge(): Plugin {
  const exe = process.platform === "win32" ? "jeroo.exe" : "jeroo";
  const root = fileURLToPath(new URL("..", import.meta.url));
  const cli = () =>
    process.env.JEROO_CLI ??
    [resolve(root, "target/release", exe), resolve(root, "target/debug", exe)].find(existsSync);
  const handler = (req: any, res: any, next: () => void) => {
    const m = /^\/__jeroo\/api\/([a-z_]+)$/.exec(req.url ?? "");
    if (!m || req.method !== "POST") return next();
    const bin = cli();
    const send = (status: number, body: string) => {
      res.statusCode = status;
      res.setHeader("content-type", "application/json");
      res.end(body);
    };
    if (!bin) return send(500, JSON.stringify({ api_error: "build the CLI first: cargo build -p jeroo-cli --release" }));
    const child = spawn(bin, ["api", m[1]]);
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => send(500, JSON.stringify({ api_error: String(e) })));
    child.on("close", () => (out ? send(200, out) : send(500, JSON.stringify({ api_error: err || "no reply" }))));
    req.pipe(child.stdin);
  };
  return {
    name: "jeroo-bridge",
    configureServer: (s) => void s.middlewares.use(handler),
    configurePreviewServer: (s) => void s.middlewares.use(handler),
  };
}

// Tauri expects a fixed dev port and no screen clearing.
export default defineConfig({
  plugins: [react(), tailwindcss(), jerooBridge()],
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  build: {
    target: "es2022",
    outDir: "dist",
    // Blockly (about 720 kB) is one lazily loaded chunk, fetched only when
    // the block editor opens; everything loaded at start stays far smaller.
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        // Vendor code in its own chunks: cached across app updates, and no
        // single chunk over the 500 kB warning.
        manualChunks: (id) =>
          id.includes("node_modules/blockly")
            ? "blockly" // loaded only when the block editor opens
            : id.includes("node_modules/@codemirror") || id.includes("node_modules/@lezer")
            ? "editor"
            : /node_modules\/(react|react-dom|scheduler)\//.test(id)
              ? "react"
              : id.includes("node_modules")
                ? "vendor"
                : undefined,
      },
    },
  },
});
