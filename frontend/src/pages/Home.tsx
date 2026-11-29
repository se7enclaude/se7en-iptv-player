import { Info, Play, Star } from "lucide-react";
import { startTransition, useCallback, useEffect, useMemo, useReducer, useState } from "react";
import { Home as HomeData, Item, Kind, VodInfo, pic, stream } from "../api/stream";
import { openDetails, play, useFavs } from "../store/actions";
import { activeAccount, useCatalog } from "../store/catalog";
import { usePlayer } from "../store/player";
import { ChannelCard, PosterCard, ResumeCard } from "../ui/Card";
import { Near, Rail, RailMetrics, RailSkeleton, Shape, useMetrics } from "../ui/Rail";
import { Button } from "../ui/kit";

const KIND_LABEL: Record<Kind, string> = { live: "Direct", movie: "Films", series: "Séries" };
const shapeOf = (k: Kind): Shape => (k === "live" ? "wide" : "poster");

/* ------------------------------------------------------------------ à la une */
function duration(d?: string): string | null {
  const m = d?.match(/^(\d+):(\d+)/);
  if (!m) return null;
  const h = Number(m[1]);
  return h ? `${h} h ${m[2]}` : `${Number(m[2])} min`;
}

function Hero({ item }: { item: Item }) {
  const [info, setInfo] = useState<VodInfo | null>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let alive = true;
    setInfo(null);
    setShown(false);
    stream.vod(item.id).then((v) => alive && setInfo(v)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [item.id]);
  const t = { kind: "movie" as const, id: item.id, title: item.name };
  const backdrop = info?.backdrop;
  // the wide artwork when the source has one; otherwise the poster, blurred as a backdrop and sharp on the side
  const bg = pic(backdrop || item.logo, backdrop ? 1280 : 256);
  const plot = info?.plot || item.plot;
  const facts = [info?.year ?? item.year, duration(info?.duration), info?.genre?.split(",")[0]?.trim()].filter(Boolean);
  const rating = info?.rating ?? item.rating;
  return (
    <section className={`hero ${backdrop ? "" : "hero-poster"}`} aria-label="À la une">
      <div className="hero-art" aria-hidden="true">
        {bg && <img src={bg} alt="" className={shown ? "is-in" : ""} onLoad={() => setShown(true)} draggable={false} />}
      </div>
      {!backdrop && item.logo && (
        <img className="hero-sheet" src={pic(item.logo, 384)} alt="" aria-hidden="true" draggable={false} />
      )}
      <div className="hero-text">
        <p className="eyebrow">À la une · Film</p>
        <h1>{item.name}</h1>
        <p className="hero-facts num">
          {rating ? <span className="hero-rating"><Star size={15} fill="currentColor" /> {Number(rating).toFixed(1)}</span> : null}
          {facts.map((f, i) => <span key={i}>{f}</span>)}
        </p>
        {plot ? <p className="hero-plot">{plot}</p> : info ? null : <p className="hero-plot hero-plot-wait"><span className="skeleton" /><span className="skeleton" /></p>}
        <div className="hero-actions">
          <Button variant="light" size="lg" onClick={() => play(t)}><Play size={20} fill="currentColor" /> Lecture</Button>
          <Button size="lg" onClick={() => openDetails(t)}><Info size={20} /> Plus d'infos</Button>
        </div>
      </div>
    </section>
  );
}

function HeroSkeleton() {
  return (
    <section className="hero" aria-hidden="true">
      <div className="hero-text">
        <span className="skeleton" style={{ width: 120, height: 14 }} />
        <span className="skeleton" style={{ width: "min(520px, 60vw)", height: 56 }} />
        <span className="skeleton" style={{ width: "min(440px, 50vw)", height: 18 }} />
        <span className="skeleton" style={{ width: 260, height: 52 }} />
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ rangées */
const PAGE = 40;
interface Paged {
  items: (Item | undefined)[];
  total: number;
  pending: Set<number>;
}
/** Rows keep what they loaded while the home page lives (a row that scrolls back in shows at once). */
const pages = new Map<string, Paged>();

function CategoryRail({ kind, category, title, known, stamp }: { kind: Kind; category: string; title: string; known?: number; stamp: string }) {
  const m = useMetrics();
  const key = `${stamp}:${kind}:${category}`;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  let data = pages.get(key);
  if (!data) {
    data = { items: [], total: known ?? -1, pending: new Set() };
    pages.set(key, data);
  }
  const load = useCallback((page: number) => {
    const d = pages.get(key)!;
    if (d.pending.has(page) || d.items[page * PAGE] !== undefined) return;
    d.pending.add(page);
    stream.items(kind, { category, offset: page * PAGE, limit: PAGE })
      .then((r) => {
        d.total = r.total ?? d.total;
        r.items.forEach((it, i) => (d.items[page * PAGE + i] = it));
        if (r.items.length < PAGE && d.total < 0) d.total = page * PAGE + r.items.length;
      })
      .catch(() => undefined)
      .finally(() => {
        d.pending.delete(page);
        startTransition(redraw);
      });
  }, [key, kind, category]);
  useEffect(() => load(0), [load]);
  const need = useCallback((first: number, last: number) => {
    const d = pages.get(key)!;
    // a jump far into the row (arrow held, scrollbar): every page under the window, not only the last one
    for (let page = Math.floor(first / PAGE); page <= Math.floor(Math.max(first, last - 1) / PAGE); page++)
      if (d.total < 0 || page * PAGE < d.total) load(page);
  }, [key, load]);

  const shape = shapeOf(kind);
  if (data.total === 0) return null;
  if (data.total < 0) return <RailSkeleton shape={shape} />;
  const w = m[shape].w;
  const items = data.items;
  return (
    <Rail title={title} eyebrow={KIND_LABEL[kind]} shape={shape} count={data.total} onNeed={need}
      render={(i) => {
        const it = items[i];
        if (!it) return null;
        return kind === "live" ? <ChannelCard item={it} width={w} /> : <PosterCard item={it} kind={kind} width={w} />;
      }} />
  );
}

function StaticRail({ title, items, kind }: { title: string; items: Item[]; kind: Kind | "mixed" }) {
  const m = useMetrics();
  if (!items.length) return null;
  const shape: Shape = kind === "live" ? "wide" : "poster";
  const w = m[shape].w;
  return (
    <Rail title={title} shape={shape} count={items.length}
      render={(i) => {
        const it = items[i];
        if (kind === "live") return <ChannelCard item={it} width={w} />;
        return <PosterCard item={it} kind={kind === "mixed" ? ((it as Item & { _kind: Kind })._kind) : kind} width={w} />;
      }} />
  );
}

interface Cat {
  kind: Kind;
  id: string;
  name: string;
  n: number;
}

/** Films, series and channels take turns, each in the order of the source. */
function interleave(lists: Cat[][]): Cat[] {
  const out: Cat[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i]);
  return out;
}

function Feed() {
  const m = useMetrics();
  const account = useCatalog((s) => activeAccount(s.state));
  const version = useCatalog((s) => s.version);
  const favVersion = useFavs((s) => s.version);
  const watched = usePlayer((s) => s.watched);
  const [home, setHome] = useState<HomeData | null>(null);
  const [cats, setCats] = useState<Cat[] | null>(null);
  const [mine, setMine] = useState<Item[]>([]);
  const stamp = `${account?.id}:${version}`;

  // « Reprendre la lecture » and the recent channels change each time the player closes: reloaded in place, the
  // rest of the page does not move
  useEffect(() => {
    let alive = true;
    stream.home().then((h) => alive && setHome(h)).catch(() => alive && setHome((cur) => cur ?? { continue: [], recent: [], favorites: [], movies: [], series: [] }));
    return () => {
      alive = false;
    };
  }, [stamp, watched]);

  useEffect(() => {
    let alive = true;
    pages.clear();
    setHome(null);
    setCats(null);
    Promise.all((["movie", "series", "live"] as Kind[]).map((k) =>
      stream.categories(k).then((r) => r.categories.filter((c) => !c.id.startsWith("__") && (c.n ?? 0) > 0).map((c) => ({ kind: k, id: c.id, name: c.name, n: c.n ?? 0 }))).catch(() => [] as Cat[]),
    )).then((lists) => alive && setCats(interleave(lists)));
    return () => {
      alive = false;
    };
  }, [stamp]);

  useEffect(() => {
    let alive = true;
    Promise.all((["movie", "series"] as Kind[]).map((k) =>
      stream.items(k, { category: "__fav", limit: 60 }).then((r) => r.items.map((it) => ({ ...it, _kind: k }))).catch(() => []),
    )).then((l) => alive && setMine(l.flat()));
    return () => {
      alive = false;
    };
  }, [stamp, favVersion]);

  // one film among the latest additions, the same all day
  const featured = useMemo(() => {
    const pool = (home?.movies ?? []).filter((x) => x.logo).slice(0, 10);
    return pool.length ? pool[Math.floor(Date.now() / 86_400_000) % pool.length] : null;
  }, [home]);
  const recent = useMemo(() => (home?.recent ?? []).map((r) => ({ ...r } as Item)), [home]);

  if (!home)
    return (
      <>
        <HeroSkeleton />
        <div className="feed feed-over">
          <RailSkeleton shape="wide" />
          <RailSkeleton shape="poster" />
        </div>
      </>
    );
  const wideW = m.wide.w;
  return (
    <>
      {featured ? <Hero item={featured} /> : <div className="hero-none" />}
      <div className={`feed ${featured ? "feed-over" : ""}`}>
        {home.continue.length > 0 && (
          <Rail title="Reprendre la lecture" shape="wide" count={home.continue.length} render={(i) => <ResumeCard row={home.continue[i]} width={wideW} />} />
        )}
        <StaticRail title="Ma liste" items={mine} kind="mixed" />
        <StaticRail title="Mes chaînes" items={home.favorites} kind="live" />
        <StaticRail title="Chaînes regardées récemment" items={recent} kind="live" />
        <StaticRail title="Films ajoutés récemment" items={home.movies} kind="movie" />
        <StaticRail title="Séries ajoutées récemment" items={home.series} kind="series" />
        {cats === null ? <RailSkeleton shape="poster" /> : cats.map((c) => (
          <Near key={`${c.kind}:${c.id}`} shape={shapeOf(c.kind)}>
            <CategoryRail kind={c.kind} category={c.id} title={c.name} known={c.n} stamp={stamp} />
          </Near>
        ))}
      </div>
    </>
  );
}

export function Home() {
  return (
    <div className="home">
      <RailMetrics>
        <Feed />
      </RailMetrics>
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
