import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { ButtonHTMLAttributes, ReactNode, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useApp } from "../store/app";

/** The wordmark: « se7en » with its red 7. */
export function Brand({ size = 26, tag = true }: { size?: number; tag?: boolean }) {
  return (
    <span className="brand" style={{ fontSize: size }} aria-label="se7en IPTV Player">
      se<b>7</b>en{tag && <small>IPTV</small>}
    </span>
  );
}

type Variant = "primary" | "light" | "soft" | "ghost" | "danger";
export function Button({ variant = "soft", size, block, busy, className = "", children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: "sm" | "lg";
  block?: boolean;
  busy?: boolean;
}) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || busy}
      className={`btn btn-${variant} ${size ? `btn-${size}` : ""} ${block ? "btn-block" : ""} ${className}`}>
      {busy && <Spinner />}
      {children}
    </button>
  );
}

export function Spinner({ size = 18 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} role="progressbar" aria-label="Chargement" />;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Bar({ value }: { value: number }) {
  return (
    <div className="bar" role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

/** Modal dialog: Escape closes it, focus goes in and comes back to where it was. */
export function Dialog({ title, children, actions, onClose }: { title: string; children?: ReactNode; actions?: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    (ref.current?.querySelector<HTMLElement>("[autofocus], input, button") ?? ref.current)?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close.current();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      before?.focus?.();
    };
  }, []);
  // in <body>: a transformed or animated ancestor must never trap the dialog inside itself
  return createPortal(
    <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && close.current()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title} ref={ref} tabIndex={-1}>
        <h2>{title}</h2>
        {children}
        {actions && <div className="dialog-actions">{actions}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  const dismiss = useApp((s) => s.dismiss);
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast is-${t.kind}`}>
          <span className="toast-icon">
            {t.kind === "error" ? <AlertCircle size={20} /> : t.kind === "success" ? <CheckCircle2 size={20} /> : <Info size={20} />}
          </span>
          <div>
            <div className="toast-title">{t.title}</div>
            {t.body && <div className="toast-body">{t.body}</div>}
            {t.action && (
              <button className="toast-action" onClick={() => { t.action!.run(); dismiss(t.id); }}>
                {t.action.label}
              </button>
            )}
          </div>
          <button className="icon-btn" onClick={() => dismiss(t.id)} aria-label="Fermer">
            <X size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}

const nf = new Intl.NumberFormat("fr-FR");
export const num = (n?: number | null) => (n == null ? "—" : nf.format(n));

export function dateLong(ts?: number | null): string {
  if (!ts) return "sans limite";
  return new Date(ts * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

export function ago(ts?: number | null): string {
  if (!ts) return "jamais";
  const s = Math.max(0, Date.now() / 1000 - ts);
  if (s < 90) return "à l'instant";
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  const d = Math.round(s / 86400);
  return d === 1 ? "hier" : `il y a ${d} jours`;
}
