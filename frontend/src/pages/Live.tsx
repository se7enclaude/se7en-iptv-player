import { Bell, BellOff, ChevronLeft, ChevronRight, Disc, History, Play, Star } from "lucide-react";
import { memo, useEffect, useMemo, useState } from "react";
import { Category, Item, Programme, pic, stream } from "../api/stream";
import { play, toggleFav, useFav } from "../store/actions";
import { toastError, useApp } from "../store/app";
import { activeAccount, useCatalog } from "../store/catalog";
import { usePlayer } from "../store/player";
import { Button, Dialog, num } from "../ui/kit";
import { usePaged, useWindowRows } from "../ui/virtual";

const hm = (ts: number) => new Date(ts * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const nowS = () => Date.now() / 1000;

function useNow(every = 30_000): number {
  const [t, setT] = useState(nowS);
  useEffect(() => {
    const i = window.setInterval(() => setT(nowS()), every);
    return () => window.clearInterval(i);
  }, [every]);
  return t;
}

function remember(key: string, fallback: string): [string, (v: string) => void] {
  let v = fallback;
  try {
    v = localStorage.getItem(key) || fallback;
  } catch {
    /* ignore */
  }
  return [v, (x) => {
    try {
      localStorage.setItem(key, x);
    } catch {
      /* ignore */
    }
  }];
}

/* ------------------------------------------------------------------ liste des chaînes */
const ROW = 84;

const ChannelRow = memo(function ChannelRow({ ch, now }: { ch: Item; now: number }) {
  const fav = useFav("live", ch.id, ch.fav);
  const t = { kind: "live" as const, id: ch.id, title: ch.name };
  const p = ch.now && ch.now.stop > now ? ch.now : null;
  const pct = p ? Math.max(0, Math.min(100, ((now - p.start) / Math.max(1, p.stop - p.start)) * 100)) : 0;
  return (
    <div className="ch-row" role="listitem">
      <button className="ch-main" onClick={() => play(t)} aria-label={`Regarder ${ch.name}${p ? `, en ce moment : ${p.title}` : ""}`}>
        <span className="ch-num num">{ch.num ?? ""}</span>
        <span className="ch-logo">{ch.logo ? <img src={pic(ch.logo, 96)} alt="" loading="lazy" decoding="async" draggable={false} /> : <b>{ch.name.slice(0, 2)}</b>}</span>
        <span className="ch-name">
          <strong>{ch.name}</strong>
          {ch.archive ? <span className="chip"><History size={12} /> Replay</span> : null}
        </span>
        <span className="ch-now">
          {p ? (
            <>
              <span className="ch-now-title"><span className="num dim">{hm(p.start)}</span> {p.title}</span>
              <span className="ch-bar"><i style={{ width: `${pct}%` }} /></span>
              {ch.next && <span className="ch-next num">{hm(ch.next.start)} · {ch.next.title}</span>}
            </>
          ) : (
            <span className="dim">Pas de programme connu</span>
          )}
        </span>
        <span className="ch-play"><Play size={20} fill="currentColor" /></span>
      </button>
      <button className={`icon-btn ch-fav ${fav ? "is-on" : ""}`} onClick={() => toggleFav(t, !fav)} aria-label={fav ? `Retirer ${ch.name} des favoris` : `Ajouter ${ch.name} aux favoris`} aria-pressed={fav}>
        <Star size={20} fill={fav ? "currentColor" : "none"} />
      </button>
    </div>
  );
});

function Channels({ stamp, category }: { stamp: string; category: string }) {
  const now = useNow();
  // « what's on now » ages: the list is asked again every 5 minutes
  const slot = Math.floor(now / 300);
  const { items, total, need } = usePaged<Item>(`live:${stamp}:${category}:${slot}`, (offset, limit) => stream.items("live", { category, offset, limit }));
  const { ref, first, last } = useWindowRows(Math.max(0, total), ROW);
  useEffect(() => need(first, last), [need, first, last]);
  if (total === 0) return <p className="muted live-empty">{category === "__fav" ? "Aucune chaîne favorite pour l'instant : l'étoile d'une chaîne l'ajoute ici." : "Aucune chaîne dans cette catégorie."}</p>;
  const rows = [];
  const count = total < 0 ? 12 : total;
  for (let i = first; i < Math.min(last, count); i++) {
    const ch = items[i];
    rows.push(
      <div key={i} className="v-row" style={{ transform: `translateY(${i * ROW}px)`, height: ROW }}>
        {ch ? <ChannelRow ch={ch} now={now} /> : <div className="skeleton ch-skeleton" />}
      </div>,
    );
  }
  return <div ref={ref} className="v-list" role="list" style={{ height: count * ROW }}>{rows}</div>;
}

/* ------------------------------------------------------------------ guide en grille */
const GROW = 72;
const CH_W = 220;

export function ProgrammeDialog({ ch, p, onClose }: { ch: Item; p: Programme; onClose: () => void }) {
  const toast = useApp((s) => s.toast);
  const [reminder, setReminder] = useState<string | null | undefined>(undefined);
  const t = nowS();
  const airing = p.start <= t && t < p.stop;
  const past = p.stop <= t;
  const canReplay = past && !!ch.archive && p.start > t - (ch.archive_days || 7) * 86400;
  useEffect(() => {
    if (past || airing) return;
    stream.reminders().then((r) => setReminder(r.reminders.find((x) => x.channel === ch.id && Math.abs(x.start - p.start) < 60)?.id ?? null)).catch(() => setReminder(null));
  }, [ch.id, p.start, past, airing]);
  const day = new Date(p.start * 1000).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  const remind = async () => {
    try {
      if (reminder) {
        await stream.unremind(reminder);
        setReminder(null);
        toast({ kind: "info", title: "Rappel annulé", body: p.title, timeout: 2500 });
      } else {
        const r = await stream.remind(ch.id, p.title, p.start);
        setReminder(r.id);
        toast({ kind: "success", title: "Rappel enregistré", body: `${p.title}, ${day} à ${hm(p.start)}` });
      }
    } catch (e) {
      toastError(e);
    }
  };
  return (
    <Dialog title={p.title} onClose={onClose}
      actions={<>
        <Button variant="ghost" onClick={onClose}>Fermer</Button>
        {!past && (
          <Button onClick={() => stream.record({ channel: ch.id, title: p.title, start: p.start, stop: p.stop, source: "live" })
            .then(() => { toast({ kind: "success", title: airing ? "Enregistrement lancé" : "Enregistrement programmé", body: p.title }); onClose(); }).catch(toastError)}>
            <Disc size={18} /> Enregistrer
          </Button>
        )}
        {!past && !airing && reminder !== undefined && (
          <Button onClick={remind}>{reminder ? <><BellOff size={18} /> Annuler le rappel</> : <><Bell size={18} /> Me le rappeler</>}</Button>
        )}
        {canReplay && (
          <Button variant="light" onClick={() => { onClose(); usePlayer.getState().open({ kind: "replay", id: ch.id, title: p.title, start: p.start, stop: p.stop }); }}>
            <History size={18} /> Revoir
          </Button>
        )}
        {(airing || (!past && !canReplay)) && (
          <Button variant={airing ? "light" : "soft"} onClick={() => { onClose(); play({ kind: "live", id: ch.id, title: ch.name }); }}>
            <Play size={18} fill="currentColor" /> {airing ? "Regarder" : `Regarder ${ch.name}`}
          </Button>
        )}
      </>}>
      <p className="muted num">{ch.name} · {day}, {hm(p.start)} – {hm(p.stop)}{airing ? " · en ce moment" : ""}</p>
      {p.descr && <p className="prog-descr">{p.descr}</p>}
      {past && !canReplay && <p className="dim" style={{ marginTop: 12 }}>Ce programme est terminé et cette chaîne n'a pas de replay.</p>}
    </Dialog>
  );
}

const GuideRow = memo(function GuideRow({ ch, start, span, now, onPick }: { ch: Item; start: number; span: number; now: number; onPick: (ch: Item, p: Programme) => void }) {
  const progs = ch.programmes ?? [];
  return (
    <div className="g-row">
      <button className="g-ch" onClick={() => play({ kind: "live", id: ch.id, title: ch.name })} aria-label={`Regarder ${ch.name}`}>
        <span className="ch-logo">{ch.logo ? <img src={pic(ch.logo, 96)} alt="" loading="lazy" decoding="async" draggable={false} /> : <b>{ch.name.slice(0, 2)}</b>}</span>
        <strong>{ch.name}</strong>
      </button>
      <div className="g-line">
        {progs.length === 0 && <span className="g-none">Pas de programme connu</span>}
        {progs.map((p) => {
          const a = Math.max(0, (p.start - start) / span);
          const b = Math.min(1, (p.stop - start) / span);
          if (b <= a) return null;
          const state = p.stop <= now ? "is-past" : p.start <= now ? "is-now" : "";
          return (
            <button key={p.start} className={`g-prog ${state}`} style={{ left: `${a * 100}%`, width: `${(b - a) * 100}%` }} onClick={() => onPick(ch, p)}
              aria-label={`${p.title}, ${hm(p.start)} à ${hm(p.stop)}`} title={`${p.title} · ${hm(p.start)} – ${hm(p.stop)}`}>
              <span className="g-title">{p.title}</span>
              <span className="g-time num">{hm(p.start)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
});

function Guide({ stamp, category }: { stamp: string; category: string }) {
  const now = useNow();
  const [hours, setHours] = useState(() => (window.innerWidth < 1400 ? 3 : 4));
  useEffect(() => {
    const on = () => setHours(window.innerWidth < 1400 ? 3 : 4);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  const base = () => Math.floor(nowS() / 1800) * 1800 - 1800;
  const [start, setStart] = useState(base);
  const [picked, setPicked] = useState<{ ch: Item; p: Programme } | null>(null);
  const span = hours * 3600;
  const { items, total, need } = usePaged<Item>(`guide:${stamp}:${category}:${start}:${hours}`,
    (offset, limit) => stream.guide({ category, start, hours, offset, limit }).then((r) => ({ items: r.channels, total: r.total })), 40);
  const { ref, first, last } = useWindowRows(Math.max(0, total), GROW);
  useEffect(() => need(first, last), [need, first, last]);
  const ticks = useMemo(() => Array.from({ length: hours * 2 }, (_, i) => start + i * 1800), [start, hours]);
  const day = new Date(start * 1000).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  const nowPct = (now - start) / span;
  const days = useMemo(() => Array.from({ length: 10 }, (_, i) => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + i - 7);
    return d;
  }), []);
  const count = total < 0 ? 10 : total;
  const rows = [];
  for (let i = first; i < Math.min(last, count); i++) {
    const ch = items[i];
    rows.push(
      <div key={i} className="v-row" style={{ transform: `translateY(${i * GROW}px)`, height: GROW }}>
        {ch ? <GuideRow ch={ch} start={start} span={span} now={now} onPick={(c, p) => setPicked({ ch: c, p })} /> : <div className="skeleton ch-skeleton" />}
      </div>,
    );
  }
  return (
    <div className="guide" style={{ "--ch-w": `${CH_W}px` } as React.CSSProperties}>
      <div className="g-bar">
        <button className="icon-btn" onClick={() => setStart(start - (hours - 1) * 3600)} aria-label="Plus tôt"><ChevronLeft size={22} /></button>
        <button className="icon-btn" onClick={() => setStart(start + (hours - 1) * 3600)} aria-label="Plus tard"><ChevronRight size={22} /></button>
        <strong className="g-day">{day}</strong>
        <Button size="sm" onClick={() => setStart(base())}>Maintenant</Button>
        <select className="g-select" aria-label="Jour" value={new Date(start * 1000).toDateString()}
          onChange={(e) => {
            const d = new Date(e.target.value);
            const cur = new Date(start * 1000);
            d.setHours(cur.getHours(), cur.getMinutes(), 0, 0);
            setStart(Math.floor(d.getTime() / 1000));
          }}>
          {days.map((d) => <option key={d.toDateString()} value={d.toDateString()}>{d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })}</option>)}
        </select>
      </div>
      <div className="g-head">
        <div className="g-times">
          {ticks.map((t) => <span key={t} className="num">{hm(t)}</span>)}
          {nowPct > 0 && nowPct < 1 && <i className="g-now-tag" style={{ left: `${nowPct * 100}%` }}>{hm(now)}</i>}
        </div>
      </div>
      {total === 0 ? <p className="muted live-empty">Aucune chaîne dans cette catégorie.</p> : (
        <div className="g-body">
          <div ref={ref} className="v-list" style={{ height: count * GROW }}>{rows}</div>
          {nowPct > 0 && nowPct < 1 && <div className="g-now" style={{ left: `calc(var(--ch-w) + (100% - var(--ch-w)) * ${nowPct})` }} />}
        </div>
      )}
      {picked && <ProgrammeDialog ch={picked.ch} p={picked.p} onClose={() => setPicked(null)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ la page */
export function Live() {
  const account = useCatalog((s) => activeAccount(s.state));
  const version = useCatalog((s) => s.version);
  const stamp = `${account?.id}:${version}`;
  const [cats, setCats] = useState<Category[] | null>(null);
  const [savedCat, saveCat] = remember("se7eniptv.live.category", "__all");
  const [savedView, saveView] = remember("se7eniptv.live.view", "channels");
  const [category, setCategory] = useState(savedCat);
  const [view, setView] = useState(savedView === "guide" ? "guide" : "channels");
  useEffect(() => {
    let alive = true;
    stream.categories("live").then((r) => {
      if (!alive) return;
      setCats(r.categories);
      setCategory((c) => (r.categories.some((x) => x.id === c) ? c : "__all"));
    }).catch(() => alive && setCats([]));
    return () => {
      alive = false;
    };
  }, [stamp]);
  const pick = (id: string) => {
    setCategory(id);
    saveCat(id);
    window.scrollTo({ top: 0 });
  };
  const current = cats?.find((c) => c.id === category);
  return (
    <div className="page page-top live">
      <aside className="cats" aria-label="Catégories">
        {cats === null ? Array.from({ length: 10 }, (_, i) => <div key={i} className="skeleton cat-skeleton" />) : cats.map((c) => (
          <button key={c.id} className="cat" aria-current={c.id === category ? "true" : undefined} onClick={() => pick(c.id)}>
            <span>{c.name}</span>
            <span className="num dim">{num(c.n)}</span>
          </button>
        ))}
      </aside>
      <section className="live-main">
        <div className="live-head">
          <h1>{current && current.id !== "__all" ? current.name : "Direct"}</h1>
          <div className="tabs live-tabs" role="tablist" aria-label="Affichage">
            <button role="tab" className="tab" aria-selected={view === "channels"} onClick={() => { setView("channels"); saveView("channels"); }}>Chaînes</button>
            <button role="tab" className="tab" aria-selected={view === "guide"} onClick={() => { setView("guide"); saveView("guide"); }}>Guide</button>
          </div>
        </div>
        {view === "channels" ? <Channels stamp={stamp} category={category} /> : <Guide stamp={stamp} category={category} />}
      </section>
    </div>
  );
}
