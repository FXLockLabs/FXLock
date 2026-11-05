import { useState } from "react";
import { api, ApiError, type Account, type VaultInfo } from "../api";
import { contractUrl } from "../config";
import { amount, explain, parseAmount } from "../format";
import { signAndSubmit } from "../wallet";
import { Button, Card, Stat, type Toast } from "./ui";

export function LpPanel(props: {
  address: string | null;
  account: Account | null;
  vault: VaultInfo | null;
  contractId: string | null;
  reload: () => void;
  notify: (t: Toast) => void;
}) {
  const { address, account, vault, contractId, reload, notify } = props;
  const [depositAmt, setDepositAmt] = useState("1000");
  const [withdrawAmt, setWithdrawAmt] = useState("");
  const [busy, setBusy] = useState<"deposit" | "withdraw" | null>(null);

  const total = vault ? BigInt(vault.vault.total_assets) : 0n;
  const locked = vault ? BigInt(vault.vault.locked) : 0n;
  const free = total - locked;
  const utilization = total > 0n ? Number((locked * 10_000n) / total) / 100 : 0;
  const myShares = account ? BigInt(account.shares) : 0n;
  const myValue = account ? BigInt(account.share_value) : 0n;
  const maxWithdraw = myValue < free ? myValue : free;

  const dep = parseAmount(depositAmt);
  const wd = parseAmount(withdrawAmt);
  /** Shares to burn for `wd` USDC (rounded down, so never more than owned). */
  const wdShares = wd && myValue > 0n ? (wd >= myValue ? myShares : (wd * myShares) / myValue) : 0n;

  async function deposit() {
    if (!address || !dep) return;
    setBusy("deposit");
    try {
      const { xdr } = await api.txDeposit(address, depositAmt.trim());
      const r = await signAndSubmit(xdr, address);
      notify({ kind: "ok", title: `Deposited ${amount(dep)} USDC`, detail: `Minted ${r.value} shares.`, hash: r.hash });
      reload();
    } catch (e) {
      notify({ kind: "error", title: "Deposit failed", detail: explain((e as ApiError).code, (e as Error).message) });
    } finally {
      setBusy(null);
    }
  }

  async function withdraw() {
    if (!address || wdShares <= 0n) return;
    setBusy("withdraw");
    try {
      const { xdr } = await api.txWithdraw(address, wdShares.toString());
      const r = await signAndSubmit(xdr, address);
      notify({ kind: "ok", title: `Withdrew ${amount(String(r.value))} USDC`, hash: r.hash });
      setWithdrawAmt("");
      reload();
    } catch (e) {
      notify({ kind: "error", title: "Withdraw failed", detail: explain((e as ApiError).code, (e as Error).message) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="grid-2">
      <div className="span-2">
        <Card
          title="Liquidity vault"
          aside={
            contractId && (
              <a href={contractUrl(contractId)} target="_blank" rel="noreferrer" className="muted">
                contract ↗
              </a>
            )
          }
        >
          {!vault ? (
            <p className="muted empty">Loading vault…</p>
          ) : (
            <>
              <div className="stats">
                <Stat label="Total assets" value={amount(total, 0)} hint="USDC owned by LPs" />
                <Stat label="Locked" value={amount(locked, 0)} hint="counterparty collateral" />
                <Stat label="Free" value={amount(free, 0)} hint="withdrawable / new positions" />
                <Stat
                  label="Net EUR exposure"
                  value={amount(vault.exposure, 0)}
                  hint={`limit ±${amount(vault.config.max_net_exposure, 0)}`}
                />
              </div>
              <div className="meter" aria-label={`Utilization ${utilization}%`}>
                <div style={{ width: `${Math.min(utilization, 100)}%` }} />
              </div>
              <p className="help">
                Utilization {utilization.toFixed(2)}%. The vault is the counterparty of every forward and earns the quote
                fees; its maximum loss per position is capped by the collateral it locks.
              </p>
            </>
          )}
        </Card>
      </div>

      <Card title="Deposit">
        <div className="form">
          <label htmlFor="dep">Amount (USDC)</label>
          <input id="dep" inputMode="decimal" value={depositAmt} onChange={(e) => setDepositAmt(e.target.value)} />
          {account && <p className="help">Wallet balance {amount(account.usdc)} USDC</p>}
          <Button
            onClick={deposit}
            busy={busy === "deposit"}
            disabled={!address || !dep || dep <= 0n || (account ? dep > BigInt(account.usdc) : true)}
          >
            {address ? "Deposit" : "Connect Freighter"}
          </Button>
        </div>
      </Card>

      <Card title="Withdraw">
        <div className="form">
          <div className="stats compact">
            <Stat label="Your position" value={`${amount(myValue)} USDC`} hint={`${myShares.toString()} shares`} />
            <Stat label="Withdrawable now" value={`${amount(maxWithdraw)} USDC`} />
          </div>
          <label htmlFor="wd">Amount (USDC)</label>
          <div className="input-row">
            <input
              id="wd"
              inputMode="decimal"
              value={withdrawAmt}
              placeholder="0.00"
              onChange={(e) => setWithdrawAmt(e.target.value)}
            />
            <Button variant="ghost" onClick={() => setWithdrawAmt(amount(myValue, 7).replace(/,/g, ""))} disabled={myValue === 0n}>
              Max
            </Button>
          </div>
          {wd !== null && wd > free && (
            <p className="error">Only {amount(free)} USDC is free; the rest backs open positions.</p>
          )}
          <Button variant="ghost" onClick={withdraw} busy={busy === "withdraw"} disabled={!address || wdShares <= 0n}>
            Withdraw
          </Button>
        </div>
      </Card>
    </div>
  );
}
