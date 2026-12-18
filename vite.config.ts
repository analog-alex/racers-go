import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  build: {
    // Keep audio assets as separate hashed files rather than base64-inlining them into JS.
    assetsInlineLimit: 0,
  },
});
