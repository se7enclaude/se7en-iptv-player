import { useEffect, useState } from "react";
import { Item, Kind, Programme, pic, stream } from "../api/stream";
import { useApp } from "../store/app";
import { activeAccount, useCatalog } from "../store/catalog";
import { ChannelCard, PosterCard } from "../ui/Card";
import { GAP, RailMetrics, useMetrics } from "../ui/Rail";
import { ProgrammeDialog } from "./Live";

type Results = Awaited<ReturnType<typeof stream.search>>;
type Found = Results["programmes"][number];

const when = (p: Programme) => {
  const d = new Date(p.start * 1000);
  const today = new Date().toDateString() === d.toDateString();
  const hm = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const now = Date.now() / 1000;
  if (p.start <= now && now < p.stop) return "En ce moment";
  return today ? `Aujourd'hui à ${hm}` : `${d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })} à ${hm}`;
};

function Section({ title, n, children }: { title: string; n: number; children: React.ReactNode }) {
  if (!n) return null;
  return (
    <section className="sr-section">
      <h2>{title} <span className="num dim">{n}</span></h2>
      {children}
    </section>
  );
}

type Filter = "" | Kind;
const FILTERS: { v: Filter; label: string }[] = [
  { v: "", label: "Tout" }, { v: "live", label: "Chaînes" }, { v: "movie", label: "Films" }, { v: "series", label: "Séries" },
];
const FILTER_KEY = "se7en.search.filter";
const savedFilter = (): Filter => {
  try {
    const v = localStorage.getItem(FILTER_KEY) ?? "";
    return FILTERS.some((f) => f.v === v) ? (v as Filter) : "";
  } catch {
    return "";
  }
};

function Filters({ value, onChange }: { value: Filter; onChange: (f: Filter) => void }) {
  return (
    <div className="tabs sr-filters" role="tablist" aria-label="Chercher dans">
      {FILTERS.map((f) => (
        <button key={f.v || "all"} role="tab" className="tab" aria-selected={value === f.v} onClick={() => onChange(f.v)}>{f.label}</button>
      ))}
    </div>
  );
}

function Body() {
  const m = useMetrics();
  const query = useApp((s) => s.query);
  const stamp = useCatalog((s) => `${activeAccount(s.state)?.id}:${s.version}`);
  const [filter, setFilterState] = useState<Filter>(savedFilter);
  const setFilter = (f: Filter) => {
    setFilterState(f);
    try {
      localStorage.setItem(FILTER_KEY, f);
    } catch {
      /* pas de mémoire : le filtre vaut pour cette fois */
    }
  };
  const [res, setRes] = useState<{ q: string; f: Filter; data: Results } | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<Found | null>(null);
  const q = query.trim();

  // results as you type: asked 110 ms after the last key, an answer to an older text is ignored
  useEffect(() => {
    if (q.length < 2) return;
    let alive = true;
    const t = window.setTimeout(() => {
      stream.search(q, filter).then((data) => alive && (setRes({ q, f: filter, data }), setFailed(false))).catch(() => alive && setFailed(true));
    }, 110);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [q, stamp, filter]);

  const bar = <Filters value={filter} onChange={setFilter} />;
  if (q.length < 2)
    return (
      <div className="sr-hint">
        <h1>Recherche</h1>
        <p className="muted">Tape un titre, une chaîne, un acteur ou un genre. Les fautes de frappe sont tolérées.</p>
        {bar}
      </div>
    );
  const raw = res?.data;
  // le résultat précédent reste affiché (atténué) en attendant le nouveau, mais seulement pour le type choisi
  const d = raw && (filter ? {
    ...raw, live: filter === "live" ? raw.live : [], movie: filter === "movie" ? raw.movie : [],
    series: filter === "series" ? raw.series : [], programmes: filter === "live" ? raw.programmes : [],
  } : raw);
  const total = d ? d.live.length + d.movie.length + d.series.length + d.programmes.length : 0;
  const stale = !res || res.q !== q || res.f !== filter;
  const where = filter ? ` dans les ${FILTERS.find((f) => f.v === filter)!.label.toLowerCase()}` : "";
  if (!d)
    return failed ? <div className="sr-hint"><h1>La recherche n'a pas abouti</h1><p className="muted">Réessaie dans un instant.</p></div> : (
      <div className="sr-page">
        {bar}
        <div className="sr-grid" style={{ gap: GAP }} aria-busy="true">
          {Array.from({ length: m.poster.per * 2 }, (_, i) => <div key={i} className="skeleton" style={{ width: m.poster.w, height: m.poster.h, borderRadius: 6 }} />)}
        </div>
      </div>
    );
  if (!total && !stale)
    return (
      <div className="sr-hint">
        <h1>Aucun résultat pour « {q} »{where}</h1>
        <p className="muted">{filter ? "Essaie « Tout », un autre mot ou le nom d'un acteur." : "Essaie un autre mot, le nom d'un acteur ou un genre (« comédie », « policier »…)."}</p>
        {bar}
      </div>
    );
  const cell = (shape: "poster" | "wide") => ({ width: m[shape].w, height: m[shape].h });
  return (
    <div className="sr-page">
      {bar}
      <div className={stale ? "sr is-stale" : "sr"} aria-live="polite">
        <Section title="Chaînes" n={d.live.length}>
          <div className="sr-grid" style={{ gap: GAP }}>
            {d.live.map((it: Item) => <div key={it.id} className="grid-cell" style={cell("wide")}><ChannelCard item={it} width={m.wide.w} /></div>)}
          </div>
        </Section>
        <Section title="Films" n={d.movie.length}>
          <div className="sr-grid" style={{ gap: GAP }}>
            {d.movie.map((it: Item) => <div key={it.id} className="grid-cell" style={cell("poster")}><PosterCard item={it} kind="movie" width={m.poster.w} /></div>)}
          </div>
        </Section>
        <Section title="Séries" n={d.series.length}>
          <div className="sr-grid" style={{ gap: GAP }}>
            {d.series.map((it: Item) => <div key={it.id} className="grid-cell" style={cell("poster")}><PosterCard item={it} kind="series" width={m.poster.w} /></div>)}
          </div>
        </Section>
        <Section title="Au programme" n={d.programmes.length}>
          <ul className="sr-progs">
            {d.programmes.map((p) => (
              <li key={`${p.channel_id}:${p.start}`}>
                <button onClick={() => setPicked(p)}>
                  <span className="ch-logo">{p.logo ? <img src={pic(p.logo, 96)} alt="" loading="lazy" draggable={false} /> : <b>{p.channel_name.slice(0, 2)}</b>}</span>
                  <span className="sr-prog-text"><strong>{p.title}</strong><span className="muted">{p.channel_name}</span></span>
                  <span className="num muted sr-prog-when">{when(p)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
        {picked && <ProgrammeDialog ch={{ id: picked.channel_id, name: picked.channel_name, logo: picked.logo, archive: picked.archive, archive_days: picked.archive_days }} p={picked} onClose={() => setPicked(null)} />}
      </div>
    </div>
  );
}

export function SearchPage() {
  return (
    <div className="page page-top">
      <RailMetrics>
        <Body />
      </RailMetrics>
    </div>
  );
}
