import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { AccountBar } from "./components/AccountBar";
import { HedgePanel } from "./components/HedgePanel";
import { LpPanel } from "./components/LpPanel";
import { PositionsTable } from "./components/PositionsTable";
import { Button, Card, ToastView, type Toast } from "./components/ui";
import { shortAddr } from "./format";
import { useNow, usePoll } from "./hooks";
import { useWallet } from "./wallet";

type Tab = "hedge" | "lp" | "activity";
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "hedge", label: "Hedge" },
  { id: "lp", label: "Liquidity" },
  { id: "activity", label: "Activity" },
];

function initialTab(): Tab {
  const h = location.hash.slice(1) as Tab;
  return TABS.some((x) => x.id === h) ? h : "hedge";
}

export function App() {
  const wallet = useWallet();
  const now = useNow();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [toast, setToast] = useState<Toast | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);

  useEffect(() => {
    if (location.hash !== `#${tab}`) history.pushState(null, "", `#${tab}`);
  }, [tab]);
  // Follow manual hash edits and browser back / forward.
  useEffect(() => {
    const onHash = () => {
      const t = location.hash.slice(1) as Tab;
      if (TABS.some((x) => x.id === t)) setTab(t);
    };
    window.addEventListener("hashchange", onHash);
    window.addEventListener("popstate", onHash);
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("popstate", onHash);
    };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.kind === "ok" ? 8_000 : 15_000);
    return () => clearTimeout(t);
  }, [toast]);

  const account = usePoll(wallet.address ? () => api.account(wallet.address!) : null, 15_000, [wallet.address]);
  const vault = usePoll(() => api.vault(), 15_000);
  const market = usePoll(() => api.market(), 60_000);
  const all = usePoll(tab === "activity" ? () => api.positions() : null, 10_000, [tab]);

  const reload = useCallback(() => {
    void account.reload();
    void vault.reload();
  }, [account, vault]);

  async function connect() {
    setConnectError(null);
    try {
      await wallet.connect();
    } catch (e) {
      setConnectError((e as Error).message);
    }
  }

  const spot = market.data ? Number(market.data.spot.price) / 1e14 : null;
  const offline = vault.error && !vault.data;

  return (
    <div className="app">
      <div className="bg-glow" aria-hidden />
      <header className="topbar">
        <a className="brand" href="#hedge" onClick={() => setTab("hedge")}>
          <span className="logo" aria-hidden>
            <svg viewBox="0 0 32 32" width="30" height="30">
              <defs>
                <linearGradient id="logo-g" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#4f8cff" />
                  <stop offset="1" stopColor="#9b6bff" />
                </linearGradient>
              </defs>
              <rect width="32" height="32" rx="9" fill="url(#logo-g)" />
              <path d="M10.5 15v-3a5.5 5.5 0 0 1 11 0v3" stroke="white" strokeWidth="2.4" fill="none" strokeLinecap="round" />
              <rect x="8" y="15" width="16" height="11" rx="3" fill="white" />
              <circle cx="16" cy="20.5" r="1.8" fill="#4f8cff" />
            </svg>
          </span>
          <span className="brand-name">FXLock</span>
          <span className="pill pill-net">Testnet</span>
        </a>
        <nav className="tabs">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? "active" : ""} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="top-right">
          {spot !== null && (
            <span className="rate-chip" title="EUR/USD from the Reflector FX oracle">
              <i className="pulse" />
              EUR/USD <b className="mono">{spot.toFixed(5)}</b>
            </span>
          )}
          {wallet.address ? (
            <button className="wallet-chip" onClick={wallet.disconnect} title="Disconnect">
              <span className="avatar" aria-hidden />
              <span className="mono">{shortAddr(wallet.address)}</span>
              <span className="wallet-x" aria-hidden>
                ⏏
              </span>
            </button>
          ) : (
            <Button onClick={connect} disabled={wallet.installed === false}>
              Connect Freighter
            </Button>
          )}
        </div>
      </header>

      <main>
        {offline && (
          <div className="banner banner-warn">
            The FXLock service is not reachable. Check that the API is running and that its CORS settings allow this
            site.
          </div>
        )}
        {wallet.installed === false && (
          <div className="banner">
            Freighter is not installed.{" "}
            <a href="https://www.freighter.app/" target="_blank" rel="noreferrer">
              Install the extension
            </a>{" "}
            and switch it to <b>Testnet</b> to hedge or provide liquidity. You can still browse the market and vault.
          </div>
        )}
        {wallet.wrongNetwork && (
          <div className="banner banner-warn">Freighter is not on Testnet. Switch the network in the extension.</div>
        )}
        {connectError && <div className="banner banner-warn">{connectError}</div>}

        {wallet.address && (
          <AccountBar
            address={wallet.address}
            account={account.data}
            reload={reload}
            patch={(fn) => account.mutate((a) => (a ? fn(a) : a))}
            notify={setToast}
          />
        )}

        {tab === "hedge" && (
          <HedgePanel
            address={wallet.address}
            account={account.data}
            market={market.data}
            reloadAccount={reload}
            notify={setToast}
            connect={() => void connect()}
          />
        )}
        {tab === "lp" && (
          <LpPanel
            address={wallet.address}
            account={account.data}
            vault={vault.data}
            reload={reload}
            notify={setToast}
            connect={() => void connect()}
          />
        )}
        {tab === "activity" && (
          <Card title="All positions" aside={<span className="muted">indexed from contract events</span>}>
            <PositionsTable rows={all.data} now={now} empty="No positions indexed yet." showHedger />
          </Card>
        )}
      </main>

      <footer className="footer">
        <span>FXLock · capped, fully collateralized EUR/USD forwards on Stellar</span>
        <span>Testnet demo · no real funds</span>
        <a href="https://github.com/FXLockLabs" target="_blank" rel="noreferrer">
          GitHub
        </a>
      </footer>

      <ToastView toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
