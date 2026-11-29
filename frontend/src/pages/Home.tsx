import { RefreshCw, Settings } from "lucide-react";
import { useApp } from "../store/app";
import { activeAccount, total, useCatalog } from "../store/catalog";
import { Button, ago, num } from "../ui/kit";

/** Étape 1 : l'accueil confirme l'import (les carrousels arrivent à l'étape 2). */
export function Home() {
  const account = useCatalog((s) => activeAccount(s.state));
  const sync = useCatalog((s) => (account ? s.sync[account.id] : undefined));
  const refresh = useCatalog((s) => s.refresh);
  const go = useApp((s) => s.go);
  if (!account) return null;
  const c = account.counts ?? {};
  const busy = !!sync && !sync.error;
  return (
    <div className="page enter">
      <section className="ready">
        <p className="eyebrow">{account.name}</p>
        <h1>Ton catalogue est prêt.</h1>
        <p className="muted ready-sub">
          <span className="num">{num(total(account))}</span> titres importés, mis à jour {ago(account.synced)}.
        </p>
        <div className="stats">
          <div className="stat"><b className="num">{num(c.live)}</b><span>chaînes</span></div>
          <div className="stat"><b className="num">{num(c.movie)}</b><span>films</span></div>
          <div className="stat"><b className="num">{num(c.series)}</b><span>séries</span></div>
        </div>
        <div className="ready-actions">
          <Button variant="light" size="lg" busy={busy} onClick={() => refresh(account.id)}>
            {!busy && <RefreshCw size={18} />} {busy ? "Mise à jour…" : "Mettre à jour"}
          </Button>
          <Button size="lg" onClick={() => go("settings")}>
            <Settings size={18} /> Gérer mes sources
          </Button>
        </div>
        {sync?.error && <p className="ready-error" role="alert">{sync.error.title}</p>}
      </section>
      <section className="rows-soon" aria-hidden="true">
        {[0, 1].map((r) => (
          <div key={r} className="row-soon">
            <div className="skeleton row-soon-title" />
            <div className="row-soon-cards">
              {Array.from({ length: 8 }, (_, i) => <div key={i} className="skeleton row-soon-card" />)}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}

const SOON: Record<string, { title: string; step: string }> = {
  live: { title: "Direct", step: "Les chaînes et le guide arrivent à l'étape 4." },
  movies: { title: "Films", step: "Les films arrivent à l'étape 5." },
  series: { title: "Séries", step: "Les séries arrivent à l'étape 5." },
  mylist: { title: "Ma liste", step: "Ma liste et l'historique arrivent à l'étape 6." },
  search: { title: "Recherche", step: "La recherche arrive à l'étape 6." },
};

export function Soon({ page }: { page: string }) {
  const s = SOON[page];
  return (
    <div className="page page-top enter">
      <h1>{s?.title}</h1>
      <p className="muted" style={{ marginTop: 12 }}>{s?.step}</p>
    </div>
  );
}
