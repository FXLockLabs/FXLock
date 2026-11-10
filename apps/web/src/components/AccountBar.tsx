import { useState } from "react";
import { api, type Account } from "../api";
import { accountUrl } from "../config";
import { amount } from "../format";
import { signAndSubmit } from "../wallet";
import { Button, Sk, type Toast } from "./ui";

type StepId = "xlm" | "trust" | "usdc";

/** Wallet summary plus a three-step onboarding: XLM, USDC trustline, test USDC. */
export function AccountBar(props: {
  address: string;
  account: Account | null;
  reload: () => void;
  patch: (fn: (a: Account) => Account) => void;
  notify: (t: Toast) => void;
}) {
  const { address, account, reload, patch, notify } = props;
  const [busy, setBusy] = useState<StepId | null>(null);

  async function run(step: StepId, label: string, fn: () => Promise<Toast>) {
    setBusy(step);
    try {
      notify(await fn());
    } catch (e) {
      notify({ kind: "error", title: `${label} failed`, detail: (e as Error).message });
    } finally {
      setBusy(null);
      reload();
    }
  }

  if (!account) {
    return (
      <div className="accountbar card sk-card" aria-busy="true" aria-label="Loading account">
        <div className="balances">
          <span className="sk-row">
            <Sk w={18} h={18} r={9} />
            <Sk w={110} h={16} />
          </span>
          {[56, 84, 70].map((w, i) => (
            <span key={i} className="sk-stack">
              <Sk w={36} h={9} />
              <Sk w={w} h={16} />
            </span>
          ))}
        </div>
        <Sk w={180} h={40} r={12} />
      </div>
    );
  }

  const usdc = BigInt(account.usdc);
  const steps: Array<{ id: StepId; title: string; hint: string; done: boolean; action: () => void }> = [
    {
      id: "xlm",
      title: "Fund with testnet XLM",
      hint: "Pays network fees (friendbot)",
      done: account.funded,
      action: () =>
        run("xlm", "Funding", async () => {
          await api.faucetXlm(address);
          patch((a) => ({ ...a, funded: true, xlm: (10_000n * 10_000_000n).toString() }));
          return { kind: "ok", title: "Account funded with 10,000 testnet XLM" };
        }),
    },
    {
      id: "trust",
      title: "Add USDC trustline",
      hint: "Sign once in Freighter",
      done: account.trustline,
      action: () =>
        run("trust", "Trustline", async () => {
          const { xdr } = await api.txTrustline(address);
          const r = await signAndSubmit(xdr, address);
          patch((a) => ({ ...a, trustline: true }));
          return { kind: "ok", title: "USDC trustline added", hash: r.hash };
        }),
    },
    {
      id: "usdc",
      title: "Get 10,000 test USDC",
      hint: "Up to 50,000 per day",
      done: usdc > 0n,
      action: () =>
        run("usdc", "Faucet", async () => {
          const r = await api.faucetUsdc(address);
          patch((a) => ({ ...a, trustline: true, usdc: (BigInt(a.usdc) + BigInt(r.amount)).toString() }));
          return { kind: "ok", title: `Received ${amount(r.amount, 0)} test USDC`, hash: r.tx };
        }),
    },
  ];
  const next = steps.find((s) => !s.done);

  return (
    <div className="accountbar card">
      <div className="balances">
        <a href={accountUrl(address)} target="_blank" rel="noreferrer" className="addr mono">
          <span className="avatar" aria-hidden />
          {address.slice(0, 5)}…{address.slice(-5)}
        </a>
        <span className="bal">
          <small>XLM</small>
          <b className="mono">{amount(account.xlm, 0)}</b>
        </span>
        <span className="bal">
          <small>USDC</small>
          <b className="mono">{amount(account.usdc)}</b>
        </span>
        {BigInt(account.shares) > 0n && (
          <span className="bal">
            <small>LP position</small>
            <b className="mono">{amount(account.share_value)}</b>
          </span>
        )}
      </div>

      {next ? (
        <ol className="stepper" aria-label="Get started">
          {steps.map((s, i) => {
            const state = s.done ? "done" : s === next ? "current" : "todo";
            return (
              <li key={s.id} className={`step ${state}`}>
                <span className="step-dot">{s.done ? "✓" : i + 1}</span>
                <span className="step-text">
                  <b>{s.title}</b>
                  <small>{s.hint}</small>
                </span>
                {state === "current" && (
                  <Button onClick={s.action} busy={busy === s.id}>
                    {s.id === "trust" ? "Sign" : "Go"}
                  </Button>
                )}
              </li>
            );
          })}
        </ol>
      ) : (
        <Button variant="ghost" onClick={steps[2].action} busy={busy === "usdc"}>
          + 10,000 test USDC
        </Button>
      )}
    </div>
  );
}
