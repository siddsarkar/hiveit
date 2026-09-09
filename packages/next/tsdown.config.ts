import { defineConfig } from "tsdown";

export default defineConfig({
  // Three entries: the route handler is server-only, the provider is a client
  // component, and the server client must never reach a bundle for the browser.
  entry: ["src/index.ts", "src/client.tsx", "src/server.ts"],
  format: ["esm", "cjs"],
  platform: "neutral",
  target: "es2022",
  dts: true,
  fixedExtension: false,
  sourcemap: true,
  clean: true,
});
