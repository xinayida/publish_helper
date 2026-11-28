import { defineConfig } from "vite";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "@shared": path.resolve(__dirname, "../cli/src/shared"),
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: false,
    target: "esnext",
    lib: {
      entry: path.resolve(__dirname, "src/content/bridge.ts"),
      name: "PublishHelperContentBridge",
      formats: ["iife"],
      fileName: () => "content-bridge.js",
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
