// TEST ONLY. Stand-in for @stellar/freighter-api used by the E2E run
// (vite.config.ts aliases it when FXLOCK_MOCK_WALLET=1; production builds
// never include this file). Signing is delegated to a local signer process
// started by e2e/run.mjs, which holds a throwaway Testnet key.

declare global {
  interface Window {
    FXLOCK_MOCK_SIGNER?: string;
  }
}

const signer = () => window.FXLOCK_MOCK_SIGNER ?? "http://localhost:3921";

async function address(): Promise<string> {
  const r = await fetch(`${signer()}/address`);
  return ((await r.json()) as { address: string }).address;
}

export const isConnected = async () => ({ isConnected: true });
export const isAllowed = async () => ({ isAllowed: false });
export const getAddress = async () => ({ address: await address() });
export const requestAccess = async () => ({ address: await address() });
export const getNetworkDetails = async () => ({
  network: "TESTNET",
  networkUrl: "https://horizon-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
});

export async function signTransaction(xdr: string, _opts?: { networkPassphrase?: string; address?: string }) {
  const r = await fetch(`${signer()}/sign`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ xdr }),
  });
  const j = (await r.json()) as { signedTxXdr: string; signerAddress: string };
  return j;
}
