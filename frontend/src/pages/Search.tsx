import { useEffect, useState } from "react";
import { Item, Programme, pic, stream } from "../api/stream";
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

function Body() {
  const m = useMetrics();
  const query = useApp((s) => s.query);
  const stamp = useCatalog((s) => `${activeAccount(s.state)?.id}:${s.version}`);
  const [res, setRes] = useState<{ q: string; data: Results } | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<Found | null>(null);
  const q = query.trim();

  // results as you type: asked 180 ms after the last key, an answer to an older text is ignored
  useEffect(() => {
    if (q.length < 2) return;
    let alive = true;
    const t = window.setTimeout(() => {
      stream.search(q).then((data) => alive && (setRes({ q, data }), setFailed(false))).catch(() => alive && setFailed(true));
    }, 180);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [q, stamp]);

  if (q.length < 2)
    return (
      <div className="sr-hint">
        <h1>Recherche</h1>
        <p className="muted">Tape un titre, une chaîne, un acteur ou un genre. Les fautes de frappe sont tolérées.</p>
      </div>
    );
  const d = res?.data;
  const total = d ? d.live.length + d.movie.length + d.series.length + d.programmes.length : 0;
  const stale = !res || res.q !== q;
  if (!d)
    return failed ? <div className="sr-hint"><h1>La recherche n'a pas abouti</h1><p className="muted">Réessaie dans un instant.</p></div> : (
      <div className="sr-grid" style={{ gap: GAP }} aria-busy="true">
        {Array.from({ length: m.poster.per * 2 }, (_, i) => <div key={i} className="skeleton" style={{ width: m.poster.w, height: m.poster.h, borderRadius: 6 }} />)}
      </div>
    );
  if (!total && !stale)
    return (
      <div className="sr-hint">
        <h1>Aucun résultat pour « {q} »</h1>
        <p className="muted">Essaie un autre mot, le nom d'un acteur ou un genre (« comédie », « policier »…).</p>
      </div>
    );
  const cell = (shape: "poster" | "wide") => ({ width: m[shape].w, height: m[shape].h });
  return (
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
