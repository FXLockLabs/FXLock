import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// FXLOCK_MOCK_WALLET=1 swaps Freighter for a local test signer (E2E only).
const mockWallet = process.env.FXLOCK_MOCK_WALLET === "1";

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
  resolve: mockWallet
    ? { alias: { "@stellar/freighter-api": fileURLToPath(new URL("./src/mock/freighter.ts", import.meta.url)) } }
    : {},
  test: { include: ["src/**/*.test.ts"] },
});
