import type { ReactNode } from "react";
import { txUrl } from "../config";
import { shortHash } from "../format";

export function Card({ title, aside, children }: { title?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      {(title || aside) && (
        <header className="card-head">
          {title && <h2>{title}</h2>}
          {aside}
        </header>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {hint && <span className="stat-hint">{hint}</span>}
    </div>
  );
}

export function TxLink({ hash, label }: { hash: string | null | undefined; label?: string }) {
  if (!hash) return <span className="muted">—</span>;
  return (
    <a className="mono" href={txUrl(hash)} target="_blank" rel="noreferrer" title={hash}>
      {label ? `${label} ↗` : shortHash(hash)}
    </a>
  );
}

export function Button(props: {
  children: ReactNode;
  onClick?: () => void;
  busy?: boolean;
  disabled?: boolean;
  variant?: "primary" | "ghost" | "danger";
  type?: "button" | "submit";
}) {
  const { children, onClick, busy, disabled, variant = "primary", type = "button" } = props;
  return (
    <button type={type} className={`btn btn-${variant}`} onClick={onClick} disabled={disabled || busy}>
      {busy && <span className="spinner" aria-hidden />}
      {children}
    </button>
  );
}

export function Segmented<T extends string | number>(props: {
  value: T;
  options: Array<{ value: T; label: ReactNode }>;
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup">
      {props.options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === props.value}
          className={o.value === props.value ? "active" : ""}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function StatusPill({ status, hold }: { status: string; hold?: boolean }) {
  return (
    <span className={`pill pill-${status.toLowerCase()}`}>
      {status.toLowerCase()}
      {hold && " · hold"}
    </span>
  );
}

export interface Toast {
  kind: "ok" | "error";
  title: string;
  detail?: string;
  hash?: string;
}

export function ToastView({ toast, onClose }: { toast: Toast | null; onClose: () => void }) {
  if (!toast) return null;
  return (
    <div className={`toast toast-${toast.kind}`} role="status">
      <div>
        <strong>{toast.title}</strong>
        {toast.detail && <p>{toast.detail}</p>}
        {toast.hash && (
          <p>
            <TxLink hash={toast.hash} /> on Stellar Expert
          </p>
        )}
      </div>
      <button className="toast-close" onClick={onClose} aria-label="Dismiss">
        ×
      </button>
    </div>
  );
}

/** Shimmering placeholder block shown while data loads. */
export function Sk({ w = "100%", h = 14, r = 6, className = "" }: { w?: number | string; h?: number | string; r?: number; className?: string }) {
  return <span className={`sk ${className}`} style={{ width: w, height: h, borderRadius: r }} aria-hidden />;
}
