import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  optimizeDeps: { exclude: ["ocgcore-wasm"] },
  build: { target: "es2022" },
  worker: { format: "es" },
  server: { host: true },
});
