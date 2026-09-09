import { defineConfig } from "tsdown";

export default defineConfig([
  {
    entry: ["src/index.ts"],
    format: ["esm", "cjs"],
    platform: "browser",
    target: "es2020",
    dts: true,
    fixedExtension: false,
    sourcemap: true,
    clean: true,
  },
  {
    // The <script> build: same code, one global, minified, no bundler needed.
    entry: { hiveit: "src/script.ts" },
    format: ["iife"],
    globalName: "hiveit",
    // A <script> tag has no module resolution: the core must be inside the file.
    noExternal: ["@hiveit/core"],
    platform: "browser",
    target: "es2020",
    minify: true,
    sourcemap: true,
    dts: false,
    clean: false,
  },
]);
