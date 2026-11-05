import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { AccountBar } from "./components/AccountBar";
import { HedgePanel } from "./components/HedgePanel";
import { LpPanel } from "./components/LpPanel";
import { PositionsTable } from "./components/PositionsTable";
import { Button, Card, ToastView, type Toast } from "./components/ui";
import { useNow, usePoll } from "./hooks";
import { useWallet } from "./wallet";

type Tab = "hedge" | "lp" | "activity";
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "hedge", label: "Hedge" },
  { id: "lp", label: "Provide liquidity" },
  { id: "activity", label: "Activity" },
];

export function App() {
  const wallet = useWallet();
  const now = useNow();
  const [tab, setTab] = useState<Tab>(() => {
    const h = location.hash.slice(1) as Tab;
    return TABS.some((x) => x.id === h) ? h : "hedge";
  });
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

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden>
            <svg viewBox="0 0 32 32" width="28" height="28">
              <rect width="32" height="32" rx="8" fill="var(--accent)" />
              <path d="M10 15v-3a6 6 0 0 1 12 0v3" stroke="white" strokeWidth="2.5" fill="none" />
              <rect x="8" y="15" width="16" height="11" rx="2.5" fill="white" />
            </svg>
          </span>
          <span>FXLock</span>
          <span className="pill pill-net">Testnet</span>
        </div>
        <nav className="tabs">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? "active" : ""} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="wallet">
          {wallet.address ? (
            <Button variant="ghost" onClick={wallet.disconnect}>
              Disconnect
            </Button>
          ) : (
            <Button onClick={connect} disabled={wallet.installed === false}>
              Connect Freighter
            </Button>
          )}
        </div>
      </header>

      <main>
        {wallet.installed === false && (
          <div className="banner">
            Freighter is not installed.{" "}
            <a href="https://www.freighter.app/" target="_blank" rel="noreferrer">
              Install the extension
            </a>{" "}
            and switch it to <b>Testnet</b> to hedge or provide liquidity. You can still browse the vault and activity.
          </div>
        )}
        {wallet.wrongNetwork && (
          <div className="banner banner-warn">Freighter is not on Testnet. Switch the network in the extension.</div>
        )}
        {connectError && <div className="banner banner-warn">{connectError}</div>}

        {wallet.address && (
          <AccountBar address={wallet.address} account={account.data} reload={reload} notify={setToast} />
        )}

        {tab === "hedge" && (
          <HedgePanel address={wallet.address} account={account.data} reloadAccount={reload} notify={setToast} />
        )}
        {tab === "lp" && (
          <LpPanel
            address={wallet.address}
            account={account.data}
            vault={vault.data}
            contractId={vault.data?.contract ?? null}
            reload={reload}
            notify={setToast}
          />
        )}
        {tab === "activity" && (
          <Card title="All positions">
            <PositionsTable rows={all.data} now={now} empty="No positions indexed yet." showHedger />
          </Card>
        )}
      </main>

      <footer className="footer">
        FXLock · capped, fully collateralized EUR/USD forwards on Stellar · Testnet demo, no real funds ·{" "}
        <a href="https://github.com/FXLockLabs" target="_blank" rel="noreferrer">
          GitHub
        </a>
      </footer>

      <ToastView toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
