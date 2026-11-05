import { useState } from "react";
import { api, type Account } from "../api";
import { accountUrl } from "../config";
import { amount } from "../format";
import { signAndSubmit } from "../wallet";
import { Button, type Toast } from "./ui";

/** Balances plus the three onboarding steps: XLM, USDC trustline, test USDC. */
export function AccountBar(props: {
  address: string;
  account: Account | null;
  reload: () => void;
  notify: (t: Toast) => void;
}) {
  const { address, account, reload, notify } = props;
  const [busy, setBusy] = useState<string | null>(null);

  async function run(step: string, fn: () => Promise<Toast>) {
    setBusy(step);
    try {
      notify(await fn());
    } catch (e) {
      notify({ kind: "error", title: `${step} failed`, detail: (e as Error).message });
    } finally {
      setBusy(null);
      reload();
    }
  }

  const fundXlm = () =>
    run("Fund XLM", async () => {
      await api.faucetXlm(address);
      return { kind: "ok", title: "Account funded with 10,000 testnet XLM" };
    });
  const trust = () =>
    run("USDC trustline", async () => {
      const { xdr } = await api.txTrustline(address);
      const r = await signAndSubmit(xdr, address);
      return { kind: "ok", title: "USDC trustline added", hash: r.hash };
    });
  const faucet = () =>
    run("Faucet", async () => {
      const r = await api.faucetUsdc(address);
      return { kind: "ok", title: `Received ${amount(r.amount, 0)} test USDC`, hash: r.tx };
    });

  if (!account) return <div className="accountbar muted">Loading account…</div>;

  return (
    <div className="accountbar">
      <div className="balances">
        <a href={accountUrl(address)} target="_blank" rel="noreferrer" className="mono">
          {address.slice(0, 6)}…{address.slice(-6)}
        </a>
        <span>
          <b>{amount(account.xlm, 0)}</b> XLM
        </span>
        <span>
          <b>{amount(account.usdc)}</b> USDC
        </span>
        {BigInt(account.shares) > 0n && (
          <span>
            LP <b>{amount(account.share_value)}</b> USDC
          </span>
        )}
      </div>
      <div className="steps">
        {!account.funded ? (
          <Button onClick={fundXlm} busy={busy === "Fund XLM"}>
            1 · Fund with testnet XLM
          </Button>
        ) : !account.trustline ? (
          <Button onClick={trust} busy={busy === "USDC trustline"}>
            2 · Add USDC trustline
          </Button>
        ) : (
          <Button variant="ghost" onClick={faucet} busy={busy === "Faucet"}>
            Get 10,000 test USDC
          </Button>
        )}
      </div>
    </div>
  );
}
