import { useEffect, useState } from "react";
import { Category, Item, stream } from "../api/stream";
import { activeAccount, useCatalog } from "../store/catalog";
import { PosterCard } from "../ui/Card";
import { GAP, RailMetrics, useMetrics } from "../ui/Rail";
import { num } from "../ui/kit";
import { usePaged, useWindowRows } from "../ui/virtual";

type VodKind = "movie" | "series";
const SORTS: { id: string; label: string }[] = [
  { id: "default", label: "Ordre de la source" },
  { id: "recent", label: "Ajouts récents" },
  { id: "name", label: "Titre (A → Z)" },
  { id: "rating", label: "Mieux notés" },
  { id: "year", label: "Plus récents" },
];
const ROW_GAP = 22;

function Grid({ kind, stamp, category, sort }: { kind: VodKind; stamp: string; category: string; sort: string }) {
  const m = useMetrics();
  const c = m.poster;
  const { items, total, need } = usePaged<Item>(`vod:${stamp}:${kind}:${category}:${sort}`, (offset, limit) => stream.items(kind, { category, sort, offset, limit }), 120);
  const count = total < 0 ? c.per * 4 : total;
  const rowH = c.h + ROW_GAP;
  const rowsN = Math.ceil(count / c.per);
  const { ref, first, last } = useWindowRows(rowsN, rowH, 3);
  useEffect(() => need(first * c.per, last * c.per), [need, first, last, c.per]);
  if (total === 0) return <p className="muted live-empty">{category === "__fav" ? "Rien dans Ma liste pour l'instant : le « + » d'une affiche l'ajoute ici." : "Aucun titre dans cette catégorie."}</p>;
  const rows = [];
  for (let r = first; r < Math.min(last, rowsN); r++) {
    const cells = [];
    for (let i = r * c.per; i < Math.min(count, (r + 1) * c.per); i++) {
      const it = items[i];
      cells.push(
        <div key={i} className="grid-cell" style={{ width: c.w, height: c.h }}>
          {it ? <PosterCard item={it} kind={kind} width={c.w} /> : <div className="skeleton card-skeleton" />}
        </div>,
      );
    }
    rows.push(<div key={r} className="v-row grid-row" style={{ transform: `translateY(${r * rowH}px)`, height: rowH, gap: GAP }}>{cells}</div>);
  }
  return <div ref={ref} className="v-list" style={{ height: rowsN * rowH }}>{rows}</div>;
}

function Browse({ kind }: { kind: VodKind }) {
  const account = useCatalog((s) => activeAccount(s.state));
  const version = useCatalog((s) => s.version);
  const stamp = `${account?.id}:${version}`;
  const [cats, setCats] = useState<Category[]>([]);
  const [category, setCategory] = useState("__all");
  const [sort, setSort] = useState("default");
  useEffect(() => {
    let alive = true;
    setCategory("__all");
    stream.categories(kind).then((r) => alive && setCats(r.categories)).catch(() => alive && setCats([]));
    return () => {
      alive = false;
    };
  }, [kind, stamp]);
  const current = cats.find((x) => x.id === category);
  return (
    <div className="page page-top vod">
      <div className="vod-head">
        <h1>{kind === "movie" ? "Films" : "Séries"}</h1>
        <select className="g-select vod-select" aria-label="Catégorie" value={category} onChange={(e) => { setCategory(e.target.value); window.scrollTo({ top: 0 }); }}>
          {cats.map((c) => <option key={c.id} value={c.id}>{c.id === "__all" ? "Toutes les catégories" : c.id === "__fav" ? "Ma liste" : c.name} ({num(c.n)})</option>)}
        </select>
        <span className="vod-count num muted">{current ? `${num(current.n)} titre${(current.n ?? 0) > 1 ? "s" : ""}` : ""}</span>
        <select className="g-select" aria-label="Tri" value={category === "__recent" ? "recent" : sort} disabled={category === "__recent"} onChange={(e) => setSort(e.target.value)}>
          {SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </div>
      <Grid kind={kind} stamp={stamp} category={category} sort={sort} />
    </div>
  );
}

export function Vod({ kind }: { kind: VodKind }) {
  return (
    <RailMetrics>
      <Browse key={kind} kind={kind} />
    </RailMetrics>
  );
}
