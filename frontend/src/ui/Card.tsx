import { Check, Play, Plus, Star } from "lucide-react";
import { MouseEvent, memo, useState } from "react";
import { HistoryRow, Item, Kind, pic, shownPics } from "../api/stream";
import { Target, hoverDetails, openDetails, play, toggleFav, useFav } from "../store/actions";

/** Artwork that fades in once decoded; a quiet tile with the title when there is none (or it fails). */
function Art({ src, width, title, fit = "cover" }: { src?: string | null; width: number; title: string; fit?: "cover" | "contain" }) {
  const [state, setState] = useState<"load" | "ok" | "fail">(src ? "load" : "fail");
  const url = pic(src, width);
  if (!url || state === "fail") return <div className="art art-none"><span>{title}</span></div>;
  return (
    <img className={`art art-${fit} ${state === "ok" ? "is-in" : ""}`} src={url} alt="" loading="lazy" decoding="async" draggable={false}
      onLoad={() => {
        setState("ok");
        if (src) shownPics.set(src, url);
      }} onError={() => setState("fail")} />
  );
}

/** A big artwork drawn at once from the copy already on screen (a card's), the sharp one fading in over it. */
export function Sharp({ src, width, className, blurOnly }: { src?: string | null; width: number; className: string; blurOnly?: boolean }) {
  const [ready, setReady] = useState<string | null>(null);
  if (!src) return null;
  const low = shownPics.get(src);
  const high = pic(src, width);
  if (blurOnly && low) return <img className={className} src={low} alt="" draggable={false} />;
  return (
    <>
      {low && ready !== high && <img className={className} src={low} alt="" draggable={false} />}
      <img className={`${className} sharp ${ready === high || !low ? "is-in" : ""}`} src={high} alt="" draggable={false}
        decoding="async" onLoad={() => setReady(high ?? null)} />
    </>
  );
}

function stop(e: MouseEvent, run: () => void) {
  e.stopPropagation();
  run();
}

function ListButton({ t, fav }: { t: Target; fav?: boolean }) {
  const on = useFav(t.kind, t.id, fav);
  return (
    <span role="button" tabIndex={-1} className="card-act" title={on ? "Retirer de Ma liste" : "Ajouter à Ma liste"}
      aria-label={on ? "Retirer de Ma liste" : "Ajouter à Ma liste"} onClick={(e) => stop(e, () => toggleFav(t, !on))}>
      {on ? <Check size={18} /> : <Plus size={18} />}
    </span>
  );
}

const PlayButton = ({ t }: { t: Target }) => (
  <span role="button" tabIndex={-1} className="card-act card-act-play" title="Lecture" aria-label="Lecture" onClick={(e) => stop(e, () => play(t))}>
    <Play size={18} fill="currentColor" />
  </span>
);

/** Film or series: 2:3 poster. The click opens the sheet, the round buttons act at once. */
export const PosterCard = memo(function PosterCard({ item, kind, width }: { item: Item; kind: Kind; width: number }) {
  const t: Target = { kind, id: item.id, title: item.name };
  const meta = [item.year, item.quality].filter(Boolean).join(" · ");
  return (
    <button className="card card-poster" onClick={() => openDetails(t, item)} aria-label={item.name}
      onMouseEnter={() => hoverDetails(t)} onMouseLeave={() => hoverDetails(null)} onFocus={() => hoverDetails(t)}>
      <Art src={item.logo} width={width} title={item.name} />
      {!!item.progress && item.progress > 0.02 && <span className="card-progress"><i style={{ width: `${Math.min(100, item.progress * 100)}%` }} /></span>}
      <span className="card-info">
        <span className="card-acts">
          <PlayButton t={t} />
          <ListButton t={t} fav={item.fav} />
        </span>
        <span className="card-title">{item.name}</span>
        <span className="card-meta num">
          {item.rating ? <><Star size={12} fill="currentColor" /> {Number(item.rating).toFixed(1)}</> : null}
          {item.rating && meta ? " · " : ""}{meta}
        </span>
        {item.why && <span className="card-meta dim">{item.why}</span>}
      </span>
    </button>
  );
});

function hm(ts: number): string {
  return new Date(ts * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

/** Channel: 16:9 tile with its logo, what is on now and how far it is. The click starts it. */
export const ChannelCard = memo(function ChannelCard({ item, width }: { item: Item; width: number }) {
  const t: Target = { kind: "live", id: item.id, title: item.name };
  const now = item.now;
  const pct = now ? Math.max(0, Math.min(100, ((Date.now() / 1000 - now.start) / Math.max(1, now.stop - now.start)) * 100)) : 0;
  return (
    <button className="card card-wide card-channel" onClick={() => play(t)} aria-label={`${item.name}${now ? `, en ce moment : ${now.title}` : ""}`}>
      <span className="channel-logo"><Art src={item.logo} width={Math.round(width * 0.45)} title={item.name} fit="contain" /></span>
      <span className="card-foot">
        <span className="card-title">{item.name}</span>
        <span className="card-meta">{now ? now.title : "Direct"}</span>
      </span>
      {now && <span className="card-progress"><i style={{ width: `${pct}%` }} /></span>}
      <span className="card-info">
        <span className="card-acts">
          <PlayButton t={t} />
          <ListButton t={t} fav={item.fav} />
        </span>
        <span className="card-title">{item.name}</span>
        <span className="card-meta num">{now ? `${hm(now.start)} – ${hm(now.stop)} · ${now.title}` : "En direct"}</span>
        {item.next && <span className="card-meta dim num">Ensuite : {item.next.title}</span>}
      </span>
    </button>
  );
});

function left(r: HistoryRow): string {
  const s = Math.max(0, r.duration - r.position);
  const m = Math.round(s / 60);
  return m >= 60 ? `Reste ${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `Reste ${Math.max(1, m)} min`;
}

/** « Reprendre la lecture »: the click resumes where it stopped. */
export const ResumeCard = memo(function ResumeCard({ row, width }: { row: HistoryRow; width: number }) {
  const t: Target = { kind: row.type === "episode" ? "episode" : "movie", id: row.item, title: row.title, series: row.extra?.series };
  return (
    <button className="card card-wide card-resume" onClick={() => play(t)} aria-label={`Reprendre ${row.title}`}>
      <Art src={row.logo} width={width} title={row.title} />
      <span className="card-shade" />
      <span className="card-foot">
        <span className="card-title">{row.title}</span>
        <span className="card-meta num">{left(row)}</span>
      </span>
      <span className="card-progress"><i style={{ width: `${Math.min(100, row.progress * 100)}%` }} /></span>
      <span className="card-center"><Play size={26} fill="currentColor" /></span>
    </button>
  );
});
