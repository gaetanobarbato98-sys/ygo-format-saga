import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  optimizeDeps: { exclude: ["ocgcore-wasm"] },
  build: { target: "es2022" },
  server: { host: true },
});
