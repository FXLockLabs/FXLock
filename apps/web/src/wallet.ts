import {
  getAddress,
  getNetworkDetails,
  isAllowed,
  isConnected,
  requestAccess,
  signTransaction,
} from "@stellar/freighter-api";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type TxResult } from "./api";
import { config } from "./config";

export interface WalletState {
  installed: boolean | null;
  address: string | null;
  wrongNetwork: boolean;
  connect: () => Promise<void>;
  disconnect: () => void;
}

const FORGET_KEY = "fxlock.disconnected";

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function useWallet(): WalletState {
  const [installed, setInstalled] = useState<boolean | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [wrongNetwork, setWrongNetwork] = useState(false);

  const refreshNetwork = useCallback(async () => {
    const n = await getNetworkDetails();
    setWrongNetwork(!n.error && n.networkPassphrase !== config.networkPassphrase);
  }, []);

  useEffect(() => {
    void (async () => {
      const c = await isConnected();
      setInstalled(!!c.isConnected);
      if (!c.isConnected || storage()?.getItem(FORGET_KEY)) return;
      const allowed = await isAllowed();
      if (!allowed.isAllowed) return;
      const a = await getAddress();
      if (a.address) {
        setAddress(a.address);
        await refreshNetwork();
      }
    })();
  }, [refreshNetwork]);

  const connect = useCallback(async () => {
    const r = await requestAccess();
    if (r.error) throw new Error(r.error.message ?? "Freighter refused access");
    storage()?.removeItem(FORGET_KEY);
    setAddress(r.address);
    await refreshNetwork();
  }, [refreshNetwork]);

  const disconnect = useCallback(() => {
    storage()?.setItem(FORGET_KEY, "1");
    setAddress(null);
  }, []);

  return { installed, address, wrongNetwork, connect, disconnect };
}

/** Sign an unsigned XDR from the service with Freighter, submit it, wait. */
export async function signAndSubmit(xdr: string, address: string): Promise<TxResult> {
  const signed = await signTransaction(xdr, { networkPassphrase: config.networkPassphrase, address });
  if (signed.error) throw new ApiError(signed.error.message ?? "Signing was rejected", "Rejected");
  const r = await api.submit(signed.signedTxXdr);
  if (r.status !== "SUCCESS") throw new ApiError(`Transaction failed: ${r.error?.name ?? "unknown"}`, r.error?.name);
  return r;
}
