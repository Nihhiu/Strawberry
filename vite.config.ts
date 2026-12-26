import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
// @ts-expect-error type error without @types/node package
import process from "node:process";

const host = process.env.TAURI_DEV_HOST;
const appVersion = process.env.npm_package_version ?? "0.1.0";

// https://vite.dev/config/
export default defineConfig(() => ({
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  plugins: [react(), tailwindcss()],

  // hunspell-wasm loads its glue + `.wasm` asset at runtime via `locateFile`;
  // keep the package out of esbuild pre-bundling so those URLs stay intact.
  optimizeDeps: {
    exclude: ["hunspell-wasm"],
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri` and bulky local runtime state
      ignored: [
        "**/src-tauri/**",
        "**/.strawberry-bridges/**",
        "**/.strawberry-extensions/**",
        "**/dist/**",
      ],
    },
  },
}));
