import { RefreshCw, Search, Settings, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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

/** The search field: an icon that opens into a field, results as you type. « / » or Ctrl+K from anywhere. */
function SearchBox() {
  const query = useApp((s) => s.query);
  const setQuery = useApp((s) => s.setQuery);
  const page = useApp((s) => s.page);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const shown = open || !!query || page === "search";
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName ?? "");
      if (document.documentElement.classList.contains("watching")) return;
      if ((e.key === "/" && !typing) || (e.key.toLowerCase() === "k" && e.ctrlKey)) {
        e.preventDefault();
        setOpen(true);
        requestAnimationFrame(() => input.current?.focus());
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const close = () => {
    setQuery("");
    setOpen(false);
    input.current?.blur();
  };
  return (
    <div className={`search ${shown ? "is-open" : ""}`} role="search">
      <button className="icon-btn" aria-label="Rechercher" tabIndex={shown ? -1 : 0} onClick={() => { setOpen(true); requestAnimationFrame(() => input.current?.focus()); }}>
        <Search size={20} />
      </button>
      <input ref={input} value={query} placeholder="Titres, chaînes, acteurs, genres" aria-label="Rechercher dans le catalogue" tabIndex={shown ? 0 : -1}
        spellCheck={false} autoComplete="off"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), close())}
        onBlur={() => !query && setOpen(false)} />
      {query && <button className="icon-btn search-clear" aria-label="Effacer la recherche" onClick={close}><X size={18} /></button>}
    </div>
  );
}

/** LB / RB on the gamepad (PageUp / PageDown on the keyboard): the previous / next section, like a console's tabs. */
function useSectionKeys(page: Page, go: (p: Page) => void) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "PageUp" && e.key !== "PageDown") return;
      if (document.documentElement.classList.contains("watching")) return; // the player zaps with them
      if (document.querySelector(".dialog-back, .dt-back")) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName ?? "")) return;
      e.preventDefault();
      const i = NAV.findIndex((n) => n.page === page);
      const step = e.key === "PageDown" ? 1 : -1;
      const next = NAV[((i < 0 ? (step > 0 ? -1 : 0) : i) + step + NAV.length) % NAV.length];
      go(next.page);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [page, go]);
}

/** Top bar: see-through over the banner, solid once the page scrolls. */
export function Header() {
  const page = useApp((s) => s.page);
  const go = useApp((s) => s.go);
  useSectionKeys(page, go);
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
        <span className="key" aria-hidden="true" title="Rubrique précédente (Page préc.)">LB</span>
        {NAV.map((n) => (
          <button key={n.page} className="nav-link" aria-current={page === n.page ? "page" : undefined} onClick={() => go(n.page)}>
            {n.label}
          </button>
        ))}
        <span className="key" aria-hidden="true" title="Rubrique suivante (Page suiv.)">RB</span>
      </nav>
      <span className="header-spacer" />
      <div className="header-tools">
        {busy && (
          <span className="header-sync" title={sync.label}>
            <RefreshCw size={15} className="spin" />
            <span className="num">Mise à jour {Math.round(sync.percent)} %</span>
          </span>
        )}
        <SearchBox />
        <button className="icon-btn" aria-label="Paramètres" aria-current={page === "settings" ? "page" : undefined} onClick={() => go("settings")}>
          <Settings size={20} />
        </button>
      </div>
    </header>
  );
}
