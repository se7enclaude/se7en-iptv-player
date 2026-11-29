import { CheckCircle2, Play, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { HistoryRow, Item, Kind, pic, stream } from "../api/stream";
import { play, useFavs } from "../store/actions";
import { toastError, useApp } from "../store/app";
import { activeAccount, useCatalog } from "../store/catalog";
import { Target, usePlayer } from "../store/player";
import { ChannelCard, PosterCard, ResumeCard } from "../ui/Card";
import { Rail, RailMetrics, RailSkeleton, useMetrics } from "../ui/Rail";
import { Button, Dialog } from "../ui/kit";

const KIND: Record<HistoryRow["type"], string> = { movie: "Film", episode: "Épisode", live: "Chaîne" };

function day(ts?: number): string {
  if (!ts) return "";
  const d = new Date(ts * 1000);
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(ts * 1000).setHours(0, 0, 0, 0)) / 86_400_000);
  const hm = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  if (days <= 0) return `Aujourd'hui, ${hm}`;
  if (days === 1) return `Hier, ${hm}`;
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
}

function targetOf(r: HistoryRow): Target {
  if (r.type === "episode") return { kind: "episode", id: r.item, title: r.title, series: r.extra?.series };
  return { kind: r.type, id: r.item, title: r.title };
}

function Body() {
  const m = useMetrics();
  const stamp = useCatalog((s) => `${activeAccount(s.state)?.id}:${s.version}`);
  const favVersion = useFavs((s) => s.version);
  const watched = usePlayer((s) => s.watched);
  const toast = useApp((s) => s.toast);
  const [favs, setFavs] = useState<Record<Kind, Item[]> | null>(null);
  const [history, setHistory] = useState<HistoryRow[] | null>(null);
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all((["movie", "series", "live"] as Kind[]).map((k) => stream.items(k, { category: "__fav", limit: 300 }).then((r) => r.items).catch(() => [] as Item[])))
      .then(([movie, series, live]) => alive && setFavs({ movie, series, live }));
    return () => {
      alive = false;
    };
  }, [stamp, favVersion]);
  const loadHistory = useCallback(() => stream.history().then((r) => setHistory(r.items)).catch(() => setHistory([])), []);
  useEffect(() => {
    loadHistory();
  }, [loadHistory, stamp, watched]);

  const forget = async (r: HistoryRow) => {
    try {
      await stream.watched(r.type, r.item, false);
      setHistory((h) => h?.filter((x) => !(x.type === r.type && x.item === r.item)) ?? null);
    } catch (e) {
      toastError(e);
    }
  };
  const clear = async () => {
    try {
      await stream.clearHistory();
      setHistory([]);
      usePlayer.setState((s) => ({ watched: s.watched + 1 }));
      toast({ kind: "success", title: "Historique effacé" });
    } catch (e) {
      toastError(e);
    } finally {
      setConfirm(false);
    }
  };

  const going = (history ?? []).filter((r) => r.type !== "live" && !r.watched && r.position >= 30);
  const empty = favs && !favs.movie.length && !favs.series.length && !favs.live.length;
  return (
    <div className="mylist">
      <h1 className="mylist-title">Ma liste</h1>
      {!favs ? <RailSkeleton shape="poster" /> : (
        <>
          {empty && <p className="muted mylist-empty">Ta liste est vide. Le « + » d'une affiche ou l'étoile d'une chaîne l'ajoute ici.</p>}
          {going.length > 0 && <Rail title="Reprendre la lecture" shape="wide" count={going.length} render={(i) => <ResumeCard row={going[i]} width={m.wide.w} />} />}
          {favs.movie.length > 0 && <Rail title="Films" shape="poster" count={favs.movie.length} render={(i) => <PosterCard item={favs.movie[i]} kind="movie" width={m.poster.w} />} />}
          {favs.series.length > 0 && <Rail title="Séries" shape="poster" count={favs.series.length} render={(i) => <PosterCard item={favs.series[i]} kind="series" width={m.poster.w} />} />}
          {favs.live.length > 0 && <Rail title="Chaînes favorites" shape="wide" count={favs.live.length} render={(i) => <ChannelCard item={favs.live[i]} width={m.wide.w} />} />}
        </>
      )}

      <section className="history">
        <div className="history-head">
          <h2>Historique</h2>
          {!!history?.length && <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}><Trash2 size={15} /> Tout effacer</Button>}
        </div>
        {history === null ? <div className="skeleton" style={{ height: 68 }} /> : history.length === 0 ? (
          <p className="muted">Rien de regardé pour l'instant.</p>
        ) : (
          <ul className="history-list">
            {history.map((r) => (
              <li key={`${r.type}:${r.item}`}>
                <button className="history-main" onClick={() => play(targetOf(r))} aria-label={`Lire ${r.title}`}>
                  <span className={`history-thumb ${r.type === "live" ? "is-logo" : ""}`}>
                    {r.logo ? <img src={pic(r.logo, 128)} alt="" loading="lazy" decoding="async" draggable={false} /> : null}
                    <span className="ep-play"><Play size={18} fill="currentColor" /></span>
                  </span>
                  <span className="history-text">
                    <strong>{r.title}</strong>
                    <span className="muted">{KIND[r.type]} · {day(r.updated)}</span>
                  </span>
                  <span className="history-state num">
                    {r.type === "live" ? null : r.watched ? <span className="history-seen"><CheckCircle2 size={16} /> Vu</span>
                      : r.duration > 0 ? <><span className="ch-bar"><i style={{ width: `${Math.min(100, r.progress * 100)}%` }} /></span>{Math.round(r.progress * 100)} %</> : null}
                  </span>
                </button>
                <button className="icon-btn" onClick={() => forget(r)} aria-label={`Retirer ${r.title} de l'historique`} title="Retirer de l'historique"><X size={18} /></button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {confirm && (
        <Dialog title="Effacer tout l'historique ?" onClose={() => setConfirm(false)}
          actions={<><Button variant="ghost" onClick={() => setConfirm(false)}>Annuler</Button><Button variant="danger" onClick={clear}>Tout effacer</Button></>}>
          <p className="muted">Les positions de reprise et les marques « vu » de ce profil seront effacées aussi. Ta liste et tes favoris ne changent pas. C'est définitif.</p>
        </Dialog>
      )}
    </div>
  );
}

export function MyList() {
  return (
    <RailMetrics>
      <Body />
    </RailMetrics>
  );
}
