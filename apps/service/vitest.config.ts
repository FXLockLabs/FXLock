import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

// SWC is required so Nest decorators emit the metadata used for DI.
export default defineConfig({
  plugins: [swc.vite({ module: { type: "es6" } })],
  test: {
    include: ["test/**/*.test.ts"],
  },
});
