import { Check, CheckCircle2, Circle, Clapperboard, Play, Plus, RotateCcw, Star, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Episode, SeriesInfo, VodInfo, WorkVersion, pic, stream } from "../api/stream";
import { Target, closeDetails, forgetDetails, openDetails, play, prefetchDetails, toggleFav, useDetails, useFav } from "../store/actions";
import { toastError } from "../store/app";
import { usePlayer } from "../store/player";
import { Sharp } from "../ui/Card";
import { Button } from "../ui/kit";

type Info = (VodInfo | SeriesInfo) & { seasons?: SeriesInfo["seasons"] };

function minutes(d?: string, secs?: number): string | null {
  let s = secs ?? 0;
  const m = d?.match(/^(\d+):(\d+)(?::(\d+))?$/);
  if (!s && m) s = Number(m[1]) * 3600 + Number(m[2]) * 60;
  if (!s && d && /^\d+$/.test(d)) s = Number(d) * 60;
  if (!s) return null;
  const min = Math.round(s / 60);
  return min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}` : `${min} min`;
}

const epLabel = (season: string, e: Episode) => `S${season} E${e.episode ?? "?"}`;

/** Which episode « Lecture » starts: the one in progress, else the first not seen, else the first. */
function upNext(info: Info): { season: string; e: Episode; resume: boolean } | null {
  const all = (info.seasons ?? []).flatMap((s) => s.episodes.map((e) => ({ season: s.season, e })));
  if (!all.length) return null;
  const going = all.find((x) => x.e.progress > 0.02 && !x.e.watched);
  if (going) return { ...going, resume: true };
  const next = all.find((x) => !x.e.watched) ?? all[0];
  return { ...next, resume: false };
}

function EpisodeRow({ e, season, series, onChanged }: { e: Episode; season: string; series: string; onChanged: () => void }) {
  const start = () => play({ kind: "episode", id: e.id, series, title: `${epLabel(season, e)} · ${e.title}` });
  const mark = async () => {
    try {
      await stream.watched("episode", e.id, !e.watched);
      onChanged();
    } catch (err) {
      toastError(err);
    }
  };
  return (
    <li className={`ep ${e.watched ? "is-seen" : ""}`}>
      <button className="ep-main" onClick={start} aria-label={`Lire ${epLabel(season, e)}, ${e.title}`}>
        <span className="ep-num num">{e.episode ?? "?"}</span>
        <span className="ep-still">
          {e.image ? <img src={pic(e.image, 192)} alt="" loading="lazy" decoding="async" draggable={false} /> : null}
          <span className="ep-play"><Play size={22} fill="currentColor" /></span>
          {e.progress > 0.02 && !e.watched && <span className="card-progress"><i style={{ width: `${Math.min(100, e.progress * 100)}%` }} /></span>}
        </span>
        <span className="ep-text">
          <span className="ep-head">
            <strong>{e.title || `Épisode ${e.episode ?? ""}`}</strong>
            <span className="num dim">{minutes(e.duration) ?? ""}</span>
          </span>
          {e.plot && <span className="ep-plot">{e.plot}</span>}
        </span>
      </button>
      <button className="icon-btn ep-seen" onClick={mark} aria-pressed={e.watched} title={e.watched ? "Marquer comme non vu" : "Marquer comme vu"}
        aria-label={e.watched ? `Marquer ${epLabel(season, e)} comme non vu` : `Marquer ${epLabel(season, e)} comme vu`}>
        {e.watched ? <CheckCircle2 size={22} /> : <Circle size={22} />}
      </button>
    </li>
  );
}

function Versions({ t, onPick }: { t: Target; onPick: (v: WorkVersion) => void }) {
  const [list, setList] = useState<WorkVersion[]>([]);
  useEffect(() => {
    let alive = true;
    setList([]);
    stream.versions(t.kind === "series" ? "series" : "movie", t.id).then((r) => alive && setList(r.versions)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [t.kind, t.id]);
  if (list.length < 2) return null;
  return (
    <section className="dt-block">
      <h3>Versions</h3>
      <div className="dt-versions">
        {list.map((v) => (
          <button key={v.id} className="version" aria-current={v.current ? "true" : undefined} onClick={() => !v.current && onPick(v)}>
            <strong>{[v.lang_label, v.quality].filter(Boolean).join(" · ") || v.name}</strong>
            {v.tags.length > 0 && <span>{v.tags.join(" · ")}</span>}
          </button>
        ))}
      </div>
    </section>
  );
}

function Sheet({ t }: { t: Target }) {
  const series = t.kind === "series";
  const seed = useDetails((s) => s.seed);
  // drawn at once: the best sheet already loaded, else what the card knew
  const [info, setInfo] = useState<Info | null>(() => (prefetchDetails(t).best as Info | undefined) ?? (seed ? ({ ...seed, id: t.id, name: seed.name ?? t.title } as Info) : null));
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [season, setSeason] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const watched = usePlayer((s) => s.watched); // the player closed: progress and « vu » changed
  const fav = useFav(t.kind, t.id, info?.fav);
  const scroller = useRef<HTMLDivElement>(null);

  const first = useRef(true);
  useEffect(() => {
    let alive = true;
    // something changed since it was loaded (the player closed, « vu » ticked): ask again, keep showing the old one
    if (!first.current) forgetDetails(t);
    first.current = false;
    const l = prefetchDetails(t);
    l.quick?.then((r) => alive && !l.best?.complete && setInfo((cur) => (cur?.complete ? cur : (r as Info)))).catch(() => undefined);
    // the provider's answer: episodes and plot, without waiting for TMDB / Wikidata / IMDb
    l.provider?.then((r) => alive && setInfo((cur) => (cur?.complete ? cur : (r as Info)))).catch(() => undefined);
    l.full
      ?.then((r) => alive && (setInfo(r as Info), setComplete(true), setError(null)))
      .catch((e) => alive && (setComplete(true), setError(e?.message ?? String(e))));
    return () => {
      alive = false;
    };
  }, [t, watched, reload]);
  useEffect(() => {
    setSeason(null);
    scroller.current?.scrollTo(0, 0);
  }, [t.id]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !usePlayer.getState().target) {
        e.stopPropagation();
        closeDetails();
      }
    };
    window.addEventListener("keydown", key);
    document.documentElement.classList.add("no-scroll");
    return () => {
      window.removeEventListener("keydown", key);
      document.documentElement.classList.remove("no-scroll");
    };
  }, []);

  const next = useMemo(() => (info && series ? upNext(info) : null), [info, series]);
  const seasons = info?.seasons ?? [];
  const shownSeason = season ?? next?.season ?? seasons[0]?.season ?? null;
  const episodes = seasons.find((s) => s.season === shownSeason)?.episodes ?? [];
  const resume = !series && (info as VodInfo | null)?.resume ? (info as VodInfo).resume : 0;
  const name = info?.name ?? t.title;
  const backdrop = info?.backdrop;
  const poster = info?.logo || (info as VodInfo | null)?.poster;
  const facts = [info?.year ?? (info as VodInfo | null)?.release?.slice(0, 4), !series ? minutes((info as VodInfo | null)?.duration, (info as any)?.duration_s) : seasons.length ? `${seasons.length} saison${seasons.length > 1 ? "s" : ""}` : null, info?.quality].filter(Boolean);
  const genres = (info?.genres?.length ? info.genres : info?.genre?.split(/[,/]/) ?? []).map((g) => g.trim()).filter(Boolean);
  const cast = info?.cast_list?.length ? info.cast_list.map((c) => c.name) : info?.cast?.split(",").map((c) => c.trim()).filter(Boolean) ?? [];

  const start = (fromStart = false) => {
    if (series) {
      if (next) play({ kind: "episode", id: next.e.id, series: t.id, title: `${epLabel(next.season, next.e)} · ${next.e.title}` });
    } else if (fromStart) usePlayer.getState().open({ kind: "movie", id: t.id, title: name }, { resume: false });
    else play({ kind: "movie", id: t.id, title: name });
  };

  return createPortal(
    <div className="dt-back" ref={scroller} onMouseDown={(e) => e.target === e.currentTarget && closeDetails()}>
      <article className="dt" role="dialog" aria-modal="true" aria-label={name}>
        <button className="icon-btn dt-close" onClick={closeDetails} aria-label="Fermer"><X size={22} /></button>
        <header className={`dt-hero ${backdrop ? "" : "dt-hero-poster"}`}>
          {/* the poster the card already shows, blurred, at once; the wide artwork fades in over it once loaded */}
          {poster && <Sharp src={poster} width={256} className="dt-art dt-art-blur" blurOnly />}
          {backdrop && <Sharp src={backdrop} width={Math.min(1280, window.innerWidth)} className="dt-art" />}
          {!backdrop && poster && <Sharp src={poster} width={384} className="dt-poster" />}
          <div className="dt-hero-text">
            <h2>{name}</h2>
            {info?.tagline && <p className="dt-tagline">{info.tagline}</p>}
            <div className="dt-actions">
              {series ? (
                <Button variant="light" size="lg" disabled={!next} onClick={() => start()}>
                  <Play size={20} fill="currentColor" /> {next ? `${next.resume ? "Reprendre" : "Lecture"} ${epLabel(next.season, next.e)}` : "Lecture"}
                </Button>
              ) : (
                <Button variant="light" size="lg" onClick={() => start()}>
                  <Play size={20} fill="currentColor" /> {resume > 30 ? "Reprendre" : "Lecture"}
                </Button>
              )}
              {!series && resume > 30 && <Button size="lg" onClick={() => start(true)}><RotateCcw size={18} /> Depuis le début</Button>}
              <Button size="lg" onClick={() => toggleFav({ ...t, title: name }, !fav)} aria-pressed={fav}>
                {fav ? <Check size={20} /> : <Plus size={20} />} Ma liste
              </Button>
              {info?.trailer && (
                <Button size="lg" variant="ghost" onClick={() => stream.trailer(info.trailer!, name).catch(toastError)}><Clapperboard size={18} /> Bande-annonce</Button>
              )}
            </div>
          </div>
        </header>

        <div className="dt-body">
          {error && !info ? <p className="muted">{error}</p> : !info ? (
            <div className="dt-wait"><span className="skeleton" /><span className="skeleton" /><span className="skeleton" /></div>
          ) : (
            <>
              <div className="dt-cols">
                <div>
                  <p className="dt-facts num">
                    {info.rating ? <span className="hero-rating"><Star size={15} fill="currentColor" /> {Number(info.rating).toFixed(1)}</span> : null}
                    {facts.map((f, i) => <span key={i}>{f}</span>)}
                  </p>
                  {info.plot ? <p className="dt-plot">{info.plot}</p>
                    : !complete ? <div className="dt-wait"><span className="skeleton" /><span className="skeleton" /></div>
                    : <p className="dt-plot dim">Pas de synopsis pour ce titre.</p>}
                </div>
                <dl className="dt-side">
                  {cast.length > 0 && <><dt>Distribution</dt><dd>{cast.slice(0, 6).join(", ")}</dd></>}
                  {genres.length > 0 && <><dt>Genres</dt><dd>{genres.slice(0, 5).join(", ")}</dd></>}
                  {info.director && <><dt>Réalisation</dt><dd>{info.director}</dd></>}
                </dl>
              </div>

              {series && (
                <section className="dt-block">
                  <div className="dt-block-head">
                    <h3>Épisodes</h3>
                    {seasons.length > 1 && (
                      <select className="g-select" aria-label="Saison" value={shownSeason ?? ""} onChange={(e) => setSeason(e.target.value)}>
                        {seasons.map((s) => <option key={s.season} value={s.season}>Saison {s.season} · {s.episodes.length} épisodes</option>)}
                      </select>
                    )}
                  </div>
                  {episodes.length === 0 ? (complete ? <p className="muted">Aucun épisode disponible pour l'instant.</p> : <div className="dt-wait"><span className="skeleton" /><span className="skeleton" /></div>) : (
                    <ul className="eps">
                      {episodes.map((e) => <EpisodeRow key={e.id} e={e} season={shownSeason!} series={t.id} onChanged={() => setReload((n) => n + 1)} />)}
                    </ul>
                  )}
                </section>
              )}

              <Versions t={t} onPick={(v) => openDetails({ kind: t.kind, id: v.id, title: v.name })} />

              {!!info.similar?.length && (
                <section className="dt-block">
                  <h3>Titres similaires</h3>
                  <div className="dt-similar">
                    {info.similar.slice(0, 12).map((s) => (
                      <button key={s.id} className="similar" onClick={() => openDetails({ kind: t.kind, id: s.id, title: s.name })} aria-label={s.name}>
                        {s.logo ? <img src={pic(s.logo, 160)} alt="" loading="lazy" decoding="async" draggable={false} /> : <span>{s.name}</span>}
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </article>
    </div>,
    document.body,
  );
}

/** The sheet of a film or a series, over whatever page is open. */
export function Details() {
  const t = useDetails((s) => s.target);
  return t ? <Sheet t={t} /> : null;
}
