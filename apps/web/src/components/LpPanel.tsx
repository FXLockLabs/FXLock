import { useState } from "react";
import { api, ApiError, type Account, type VaultInfo } from "../api";
import { ExposureGauge, Ring } from "../charts/Meters";
import { contractUrl } from "../config";
import { amount, explain, parseAmount } from "../format";
import { signAndSubmit } from "../wallet";
import { Button, Card, Segmented, Sk, Stat, type Toast } from "./ui";

export function LpPanel(props: {
  address: string | null;
  account: Account | null;
  vault: VaultInfo | null;
  reload: () => void;
  notify: (t: Toast) => void;
  connect: () => void;
}) {
  const { address, account, vault, reload, notify, connect } = props;
  const [mode, setMode] = useState<"deposit" | "withdraw">("deposit");
  const [depositAmt, setDepositAmt] = useState("1000");
  const [withdrawAmt, setWithdrawAmt] = useState("");
  const [busy, setBusy] = useState(false);

  const total = vault ? BigInt(vault.vault.total_assets) : 0n;
  const locked = vault ? BigInt(vault.vault.locked) : 0n;
  const free = total - locked;
  const utilization = total > 0n ? Number((locked * 1_000_000n) / total) / 10_000 : 0;
  const exposure = vault ? Number(BigInt(vault.exposure) / 10_000_000n) : 0;
  const limit = vault ? Number(BigInt(vault.config.max_net_exposure) / 10_000_000n) : 0;
  const myShares = account ? BigInt(account.shares) : 0n;
  const myValue = account ? BigInt(account.share_value) : 0n;
  const myPct = total > 0n && myValue > 0n ? Number((myValue * 1_000_000n) / total) / 10_000 : 0;
  const maxWithdraw = myValue < free ? myValue : free;

  const dep = parseAmount(depositAmt);
  const wd = parseAmount(withdrawAmt);
  /** Shares to burn for `wd` USDC (rounded down, so never more than owned). */
  const wdShares = wd && myValue > 0n ? (wd >= myValue ? myShares : (wd * myShares) / myValue) : 0n;

  async function deposit() {
    if (!address) return connect();
    if (!dep) return;
    setBusy(true);
    try {
      const { xdr } = await api.txDeposit(address, depositAmt.trim());
      const r = await signAndSubmit(xdr, address);
      notify({ kind: "ok", title: `Deposited ${amount(dep)} USDC`, detail: `Minted ${r.value} shares.`, hash: r.hash });
      reload();
    } catch (e) {
      notify({ kind: "error", title: "Deposit failed", detail: explain((e as ApiError).code, (e as Error).message) });
    } finally {
      setBusy(false);
    }
  }

  async function withdraw() {
    if (!address) return connect();
    if (wdShares <= 0n) return;
    setBusy(true);
    try {
      const { xdr } = await api.txWithdraw(address, wdShares.toString());
      const r = await signAndSubmit(xdr, address);
      notify({ kind: "ok", title: `Withdrew ${amount(String(r.value))} USDC`, hash: r.hash });
      setWithdrawAmt("");
      reload();
    } catch (e) {
      notify({ kind: "error", title: "Withdraw failed", detail: explain((e as ApiError).code, (e as Error).message) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="hero hero-lp">
        <div className="hero-copy">
          <span className="eyebrow">Liquidity vault</span>
          <h1>
            Be the <span className="grad">counterparty</span>. Earn the fees.
          </h1>
          <p>
            The vault takes the other side of every forward. Its loss on any position is capped by the collateral it
            locks, net EUR exposure is limited, and locked collateral can never be withdrawn.
          </p>
        </div>
        <div className="tvl card">
          <span className="eyebrow">Total value locked</span>
          <div className="tvl-value mono">{vault ? amount(total, 0) : <Sk w={190} h={40} r={10} />}</div>
          <span className="muted">USDC owned by LPs</span>
          {vault?.contract && (
            <a href={contractUrl(vault.contract)} target="_blank" rel="noreferrer" className="muted small-link">
              View contract on Stellar Expert ↗
            </a>
          )}
        </div>
      </section>

      <div className="grid-2">
        <Card title="Vault health">
          {!vault ? (
            <div className="health" aria-busy="true">
              <div className="sk-ring">
                <Sk w={60} h={18} />
              </div>
              <div className="health-stats">
                {[0, 1].map((i) => (
                  <div key={i} className="stat sk-stack">
                    <Sk w={50} h={9} />
                    <Sk w={90} h={20} />
                    <Sk w="80%" h={9} />
                  </div>
                ))}
                <div className="stat stat-wide sk-stack">
                  <Sk w={110} h={9} />
                  <Sk w={100} h={20} />
                  <Sk w="100%" h={10} r={999} />
                </div>
              </div>
            </div>
          ) : (
            <div className="health">
              <Ring value={utilization} label="utilized" />
              <div className="health-stats">
                <Stat label="Locked" value={amount(locked, 0)} hint="backing open positions" />
                <Stat label="Free" value={amount(free, 0)} hint="withdrawable / new positions" />
                <div className="stat stat-wide">
                  <span className="stat-label">Net EUR exposure</span>
                  <span className="stat-value mono">
                    {exposure >= 0 ? "+" : "−"}€{Math.abs(exposure).toLocaleString("en-US")}
                  </span>
                  <ExposureGauge value={exposure} limit={limit} />
                </div>
              </div>
            </div>
          )}
        </Card>

        <Card
          title="Your liquidity"
          aside={
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                { value: "deposit", label: "Deposit" },
                { value: "withdraw", label: "Withdraw" },
              ]}
            />
          }
        >
          <div className="my-lp">
            <div>
              <small>Your position</small>
              <b className="mono big">{address && !account ? <Sk w={120} h={26} /> : amount(myValue)}</b>
              <span className="muted">{address && (!account || !vault) ? <Sk w={130} h={10} /> : `USDC · ${myPct.toFixed(2)}% of the vault`}</span>
            </div>
            <div>
              <small>Withdrawable now</small>
              <b className="mono">{address && (!account || !vault) ? <Sk w={90} h={18} /> : amount(maxWithdraw)}</b>
              <span className="muted">{address && !account ? <Sk w={90} h={10} /> : `${myShares.toString()} shares`}</span>
            </div>
          </div>

          {mode === "deposit" ? (
            <div className="form">
              <label htmlFor="dep">Deposit amount</label>
              <div className="amount-input">
                <input id="dep" inputMode="decimal" value={depositAmt} onChange={(e) => setDepositAmt(e.target.value)} />
                <span className="suffix">USDC</span>
              </div>
              {account && <p className="help">Wallet balance {amount(account.usdc)} USDC</p>}
              <Button
                onClick={deposit}
                busy={busy}
                disabled={!!address && (!dep || dep <= 0n || (account ? dep > BigInt(account.usdc) : true))}
              >
                {address ? "Deposit" : "Connect Freighter"}
              </Button>
            </div>
          ) : (
            <div className="form">
              <label htmlFor="wd">Withdraw amount</label>
              <div className="amount-input">
                <input
                  id="wd"
                  inputMode="decimal"
                  value={withdrawAmt}
                  placeholder="0.00"
                  onChange={(e) => setWithdrawAmt(e.target.value)}
                />
                <button
                  type="button"
                  className="chip"
                  onClick={() => setWithdrawAmt(amount(maxWithdraw, 7).replace(/,/g, ""))}
                  disabled={maxWithdraw === 0n}
                >
                  Max
                </button>
              </div>
              {wd !== null && wd > free && (
                <p className="error">Only {amount(free)} USDC is free; the rest backs open positions.</p>
              )}
              <Button onClick={withdraw} busy={busy} disabled={!!address && wdShares <= 0n}>
                {address ? "Withdraw" : "Connect Freighter"}
              </Button>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
