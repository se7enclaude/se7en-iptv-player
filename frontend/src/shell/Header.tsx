import { RefreshCw, Search, Settings } from "lucide-react";
import { useEffect, useState } from "react";
import { Page, useApp } from "../store/app";
import { activeAccount, useCatalog } from "../store/catalog";
import { Brand } from "../ui/kit";

const NAV: { page: Page; label: string }[] = [
  { page: "home", label: "Accueil" },
  { page: "live", label: "Direct" },
  { page: "movies", label: "Films" },
  { page: "series", label: "Séries" },
  { page: "mylist", label: "Ma liste" },
];

/** Top bar: see-through over the banner, solid once the page scrolls. */
export function Header() {
  const page = useApp((s) => s.page);
  const go = useApp((s) => s.go);
  const account = useCatalog((s) => activeAccount(s.state));
  const sync = useCatalog((s) => (account ? s.sync[account.id] : undefined));
  const [solid, setSolid] = useState(false);
  useEffect(() => {
    const onScroll = () => setSolid(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  const busy = sync && !sync.error;
  return (
    <header className={`header ${solid ? "is-solid" : ""}`}>
      <button className="header-brand" onClick={() => go("home")} aria-label="Accueil">
        <Brand size={26} />
      </button>
      <nav className="header-nav" aria-label="Rubriques">
        {NAV.map((n) => (
          <button key={n.page} className="nav-link" aria-current={page === n.page ? "page" : undefined} onClick={() => go(n.page)}>
            {n.label}
          </button>
        ))}
      </nav>
      <div className="header-tools">
        {busy && (
          <span className="header-sync" title={sync.label}>
            <RefreshCw size={15} className="spin" />
            <span className="num">Mise à jour {Math.round(sync.percent)} %</span>
          </span>
        )}
        <button className="icon-btn" aria-label="Rechercher" aria-current={page === "search" ? "page" : undefined} onClick={() => go("search")}>
          <Search size={20} />
        </button>
        <button className="icon-btn" aria-label="Paramètres" aria-current={page === "settings" ? "page" : undefined} onClick={() => go("settings")}>
          <Settings size={20} />
        </button>
      </div>
    </header>
  );
}
