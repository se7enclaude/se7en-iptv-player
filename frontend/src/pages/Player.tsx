import {
  AlertCircle, ArrowLeft, Check, ChevronDown, ChevronUp, Gauge, Languages, Maximize, Minimize, Pause, PictureInPicture2, Play,
  RotateCcw, RotateCw, SkipForward, Volume1, Volume2, VolumeX, X,
} from "lucide-react";
import { MouseEvent as RMouseEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { PlayerState, Track, pic, stream } from "../api/stream";
import { useApp } from "../store/app";
import { nextEpisode, usePlayer } from "../store/player";
import { Button, Spinner } from "../ui/kit";

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const HIDE_AFTER = 3000;

function clock(s: number): string {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}
const hm = (ts: number) => new Date(ts * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const cmd = (c: string, v?: unknown) => stream.cmd(c, v).catch(() => undefined);

/** Position that keeps moving between two answers of the engine (asked twice a second). */
function useLivePosition(st: PlayerState | null): number {
  const base = useRef({ pos: 0, at: 0 });
  const [, tick] = useState(0);
  if (st && st.position !== undefined) base.current = { pos: st.position, at: performance.now() };
  const running = !!st?.playing && !st.paused && !st.buffering;
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => tick((n) => n + 1), 250);
    return () => window.clearInterval(t);
  }, [running]);
  if (!st) return 0;
  const moved = running ? ((performance.now() - base.current.at) / 1000) * (st.speed ?? 1) : 0;
  const pos = base.current.pos + Math.min(moved, 1.5);
  return st.duration ? Math.min(pos, st.duration) : pos;
}

/* ------------------------------------------------------------------ barre de lecture */
function SeekBar({ position, duration, cached }: { position: number; duration: number; cached?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [sent, setSent] = useState<{ to: number; at: number } | null>(null);
  const at = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * duration;
  };
  const down = (e: RMouseEvent) => {
    if (e.button !== 0 || !duration) return;
    e.preventDefault();
    setDrag(at(e.clientX));
    const move = (ev: MouseEvent) => setDrag(at(ev.clientX));
    const up = (ev: MouseEvent) => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      const to = at(ev.clientX);
      setDrag(null);
      setSent({ to, at: performance.now() }); // the thumb stays where it was dropped until the engine catches up
      usePlayer.getState().act("seek_to", to, { position: to });
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };
  const waiting = sent && performance.now() - sent.at < 1500 && Math.abs(position - sent.to) > 3;
  const shown = drag ?? (waiting ? sent!.to : position);
  const pct = (v: number) => `${duration ? Math.max(0, Math.min(100, (v / duration) * 100)) : 0}%`;
  return (
    <div className={`seek ${drag !== null ? "is-drag" : ""}`} ref={ref} onMouseDown={down}
      onMouseMove={(e) => setHover(at(e.clientX))} onMouseLeave={() => setHover(null)}
      role="slider" aria-label="Position" aria-valuemin={0} aria-valuemax={Math.round(duration)} aria-valuenow={Math.round(shown)} aria-valuetext={clock(shown)}>
      <div className="seek-track">
        {cached ? <i className="seek-cached" style={{ width: pct(cached) }} /> : null}
        <i className="seek-played" style={{ width: pct(shown) }} />
        <b className="seek-thumb" style={{ left: pct(shown) }} />
      </div>
      {(hover !== null || drag !== null) && duration > 0 && (
        <span className="seek-tip num" style={{ left: pct(drag ?? hover!) }}>{clock(drag ?? hover!)}</span>
      )}
    </div>
  );
}

function Volume({ st }: { st: PlayerState }) {
  const v = st.muted ? 0 : Math.round(Math.min(100, st.volume ?? 100));
  const Icon = v === 0 ? VolumeX : v < 50 ? Volume1 : Volume2;
  return (
    <div className="pl-volume">
      <button className="pl-btn" onClick={() => usePlayer.getState().act("mute", undefined, { muted: !st.muted })} aria-label={st.muted ? "Rétablir le son" : "Couper le son"} title="Son (M)">
        <Icon size={26} />
      </button>
      <input type="range" min={0} max={100} value={v} aria-label="Volume" style={{ "--v": `${v}%` } as React.CSSProperties}
        onChange={(e) => usePlayer.getState().act("volume", Number(e.target.value), { volume: Number(e.target.value), muted: false })} />
    </div>
  );
}

/* ------------------------------------------------------------------ menus */
const SIZES = [{ v: 0.8, label: "Petit" }, { v: 1, label: "Moyen" }, { v: 1.25, label: "Grand" }, { v: 1.55, label: "Très grand" }];
const STYLES: { v: "clean" | "outline" | "box"; label: string }[] = [
  { v: "clean", label: "Ombré" }, { v: "outline", label: "Contour" }, { v: "box", label: "Fond noir" },
];

/** How subtitles look (saved for every film) and their timing for this one. */
function SubLook({ delay }: { delay: number }) {
  const [s, setS] = useState<{ sub_scale?: number; sub_style?: string } | null>(null);
  useEffect(() => {
    stream.settings().then(setS).catch(() => undefined);
  }, []);
  const save = (p: { sub_scale?: number; sub_style?: "clean" | "outline" | "box" }) => {
    setS((cur) => ({ ...cur, ...p }));
    stream.saveSettings(p).catch(() => undefined);
  };
  const scale = s?.sub_scale ?? 1;
  const style = s?.sub_style ?? "clean";
  const shift = (d: number) => {
    const to = d === 0 ? 0 : Math.round((delay + d) * 10) / 10;
    usePlayer.getState().act("sub-delay", to, { sub_delay: to });
  };
  return (
    <div className="pl-menu-col pl-look">
      <h3>Apparence</h3>
      <div className="pl-look-group" role="group" aria-label="Taille des sous-titres">
        {SIZES.map((o) => (
          <button key={o.v} aria-pressed={Math.abs(scale - o.v) < 0.05} onClick={() => save({ sub_scale: o.v })}>{o.label}</button>
        ))}
      </div>
      <div className="pl-look-group" role="group" aria-label="Style des sous-titres">
        {STYLES.map((o) => (
          <button key={o.v} aria-pressed={style === o.v} onClick={() => save({ sub_style: o.v })}>{o.label}</button>
        ))}
      </div>
      <h3 className="pl-look-sub">Synchronisation</h3>
      <div className="pl-look-sync">
        <button onClick={() => shift(-0.5)} aria-label="Sous-titres plus tôt">− 0,5 s</button>
        <span className="num">{delay === 0 ? "Calés" : `${delay > 0 ? "+" : ""}${String(delay).replace(".", ",")} s`}</span>
        <button onClick={() => shift(0.5)} aria-label="Sous-titres plus tard">+ 0,5 s</button>
        {delay !== 0 && <button className="pl-look-reset" onClick={() => shift(0)}>Remettre</button>}
      </div>
    </div>
  );
}

function TrackList({ title, tracks, prop, off }: { title: string; tracks: Track[]; prop: "aid" | "sid"; off?: boolean }) {
  const all = usePlayer((s) => s.state?.tracks ?? []);
  const kind = prop === "aid" ? "audio" : "sub";
  const pick = (v: number | "no") =>
    usePlayer.getState().act(prop, v, { tracks: all.map((t) => (t.type === kind ? { ...t, selected: t.id === v } : t)) });
  const none = !tracks.some((t) => t.selected);
  return (
    <div className="pl-menu-col">
      <h3>{title}</h3>
      <ul role="listbox" aria-label={title}>
        {off && (
          <li><button role="option" aria-selected={none} onClick={() => pick("no")}>{none ? <Check size={18} /> : <i />}Désactivés</button></li>
        )}
        {tracks.map((t) => (
          <li key={t.id}>
            <button role="option" aria-selected={!!t.selected} onClick={() => pick(t.id)}>
              {t.selected ? <Check size={18} /> : <i />}{t.label || t.title || t.lang || `Piste ${t.id}`}
            </button>
          </li>
        ))}
        {!tracks.length && !off && <li className="pl-menu-none">Une seule piste</li>}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ l'écran */
export function Player() {
  const target = usePlayer((s) => s.target);
  const item = usePlayer((s) => s.item);
  const st = usePlayer((s) => s.state);
  const opening = usePlayer((s) => s.opening);
  const error = usePlayer((s) => s.error);
  const note = usePlayer((s) => s.note);
  const fullscreen = usePlayer((s) => s.fullscreen);
  const pip = usePlayer((s) => s.pip);
  const { close, refresh, open, setFullscreen, setPip, act } = usePlayer.getState();
  const shell = useApp((s) => s.info?.shell);
  const [active, setActive] = useState(true);
  const [menu, setMenu] = useState<"" | "tracks" | "speed">("");
  const hideTimer = useRef(0);
  const overControls = useRef(false);

  const position = useLivePosition(st);
  const togglePause = useCallback(() => {
    const s = usePlayer.getState().state;
    usePlayer.getState().act("pause", undefined, { paused: !s?.paused });
  }, []);
  const seekBy = useCallback((d: number) => {
    const s = usePlayer.getState().state;
    const to = Math.max(0, Math.min(s?.duration || Infinity, (s?.position ?? 0) + d));
    usePlayer.getState().act("seek", d, { position: to });
  }, []);
  const setVolume = useCallback((v: number) => {
    const to = Math.max(0, Math.min(100, Math.round(v)));
    usePlayer.getState().act("volume", to, { volume: to, muted: false });
  }, []);

  const kind = item?.kind ?? target?.kind ?? "movie";
  const live = kind === "live";
  const seekable = !live && !!st?.duration;
  const playing = !!st?.playing;
  const paused = !!st?.paused;
  const waiting = opening || (!error && (!playing || st?.buffering || (position < 0.2 && !paused && !live && !st?.duration)));

  // the page is see-through while the player is open: the picture is drawn under it
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("watching");
    root.classList.toggle("watching-window", !shell);
    return () => root.classList.remove("watching", "watching-window");
  }, [shell]);

  // where the picture goes: the whole window
  useEffect(() => {
    const place = (visible: boolean) =>
      stream.rect({ x: 0, y: 0, w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1, visible, radius: 0 }).catch(() => undefined);
    const on = () => place(true);
    on();
    window.addEventListener("resize", on);
    return () => {
      window.removeEventListener("resize", on);
      place(false);
    };
  }, []);

  useEffect(() => {
    refresh();
    const t = window.setInterval(refresh, 500);
    return () => window.clearInterval(t);
  }, [refresh]);

  const wake = useCallback(() => {
    setActive(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      if (!overControls.current) setActive(false);
    }, HIDE_AFTER);
  }, []);
  useEffect(() => {
    wake();
    return () => window.clearTimeout(hideTimer.current);
  }, [wake]);
  const visible = active || paused || !!menu || !!error || waiting;

  // subtitles step up while the controls are shown, so the bar never covers them
  const lifted = visible && !pip;
  useEffect(() => {
    if (playing) cmd("sub-pos", lifted ? 84 : 100);
  }, [lifted, playing]);

  const back = useCallback(() => {
    if (menu) setMenu("");
    else if (pip) setPip(false);
    else if (fullscreen) setFullscreen(false);
    else close();
  }, [menu, pip, fullscreen, close, setPip, setFullscreen]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || (e.target as HTMLElement)?.tagName === "INPUT" && e.key !== "Escape") return;
      const k = e.key;
      // a menu is open: the arrows walk through it (ui/nav), Enter picks
      if (menu && (k.startsWith("Arrow") || k === " ")) return;
      let done = true;
      if (k === " " || k === "k" || k === "K") togglePause();
      else if (k === "ArrowLeft") live ? cmd("zap", -1) : seekBy(-10);
      else if (k === "ArrowRight") live ? cmd("zap", 1) : seekBy(10);
      else if (k === "ArrowUp" || k === "PageUp") live ? cmd("zap", -1) : setVolume((st?.volume ?? 100) + 5);
      else if (k === "ArrowDown" || k === "PageDown") live ? cmd("zap", 1) : setVolume((st?.volume ?? 100) - 5);
      else if (k === "m" || k === "M") act("mute", undefined, { muted: !st?.muted });
      else if (k === "s" || k === "S") setMenu((cur) => (cur === "tracks" ? "" : "tracks"));
      else if (k === "f" || k === "F") setFullscreen();
      else if (k === "p" || k === "P") setPip(!pip);
      else if (k === "Escape") back();
      else if (k === "Backspace") live ? cmd("previous") : back();
      else if (/^\d$/.test(k) && live) cmd("digit", k);
      else if (/^\d$/.test(k) && seekable) act("seek_to", (st!.duration! * Number(k)) / 10, { position: (st!.duration! * Number(k)) / 10 });
      else done = false;
      if (done) {
        e.preventDefault();
        wake();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [live, seekable, st, pip, menu, back, wake, setFullscreen, setPip, togglePause, seekBy, setVolume, act]);

  // a menu opened from the keyboard or the gamepad: its current choice takes the focus
  useEffect(() => {
    if (menu) requestAnimationFrame(() => document.querySelector<HTMLElement>('.pl-menu [aria-selected="true"], .pl-menu button')?.focus());
  }, [menu]);

  // click on the picture: pause / play at once; a double click (full screen) brings the pause back as it was
  const surfaceClick = () => {
    wake();
    if (menu) return setMenu("");
    if (!live) togglePause();
  };

  const title = item?.display_title || item?.title || target?.title || "";
  const subtitle = item?.display_subtitle || item?.subtitle || "";
  const audio = (st?.tracks ?? []).filter((t) => t.type === "audio");
  const subs = (st?.tracks ?? []).filter((t) => t.type === "sub");
  const now = item?.now;
  const nowPct = now ? Math.max(0, Math.min(100, ((Date.now() / 1000 - now.start) / Math.max(1, now.stop - now.start)) * 100)) : 0;
  const keep = { onMouseEnter: () => (overControls.current = true), onMouseLeave: () => (overControls.current = false) };

  if (pip)
    return (
      <div className={`player player-pip ${visible ? "is-active" : ""}`} onMouseMove={wake}
        onMouseDown={(e) => (e.target as HTMLElement).closest("button") || cmd("drag")}>
        <div className="pip-bar">
          <button className="pl-btn" onClick={() => setPip(false)} aria-label="Revenir à la fenêtre" title="Agrandir (P)"><Maximize size={20} /></button>
          <span className="pip-title">{title}</span>
          <button className="pl-btn" onClick={close} aria-label="Arrêter" title="Arrêter"><X size={20} /></button>
        </div>
        {!live && (
          <button className="pip-play" onClick={togglePause} aria-label={paused ? "Lecture" : "Pause"}>
            {waiting && !paused ? <Spinner size={30} /> : paused ? <Play size={34} fill="currentColor" /> : <Pause size={34} fill="currentColor" />}
          </button>
        )}
        {seekable && <div className="pip-progress"><i style={{ width: `${(position / st!.duration!) * 100}%` }} /></div>}
      </div>
    );

  return (
    <div className={`player ${visible ? "is-active" : "is-idle"}`} onMouseMove={wake} onPointerDown={wake}
      onWheel={(e) => { wake(); setVolume((st?.volume ?? 100) + (e.deltaY < 0 ? 5 : -5)); }}>
      <div className="pl-surface" onClick={surfaceClick} onDoubleClick={() => setFullscreen()} />
      {!shell && <p className="pl-window-note">Mode navigateur : l'image est dans une fenêtre à part.</p>}

      {waiting && !error && (
        <div className="pl-center" aria-live="polite">
          <Spinner size={56} />
          {st?.retry ? <p>Reconnexion… essai {st.retry} sur {st.retries ?? 6}</p> : null}
        </div>
      )}
      {(st?.message || note) && !error && <div className="pl-note">{st?.message || note}</div>}

      {error && (
        <div className="pl-error" role="alert">
          <AlertCircle size={44} />
          <h2>{error.title}</h2>
          {error.body && <p>{error.body}</p>}
          <div className="pl-error-actions">
            <Button variant="light" size="lg" onClick={() => target && open(target)}>Réessayer</Button>
            <Button size="lg" onClick={close}>Retour</Button>
          </div>
        </div>
      )}

      <header className="pl-top" {...keep}>
        <button className="pl-btn" onClick={close} aria-label="Retour" title="Retour"><ArrowLeft size={30} /></button>
        <div className="pl-heading">
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {live && <span className="pl-live"><i />Direct</span>}
      </header>

      {!error && st?.skip_intro && <Button className="pl-skip" variant="soft" size="lg" onClick={() => cmd("skip_intro")}>Passer l'intro</Button>}
      {!error && st?.next_card && (
        <div className="pl-next" {...keep}>
          <p className="dim">Épisode suivant dans {Math.max(1, Math.ceil(st.next_card.left))} s</p>
          <strong>{st.next_card.title}</strong>
          <div>
            <Button variant="light" onClick={() => cmd("next_choice", true)}><Play size={18} fill="currentColor" /> Lancer</Button>
            <Button onClick={() => cmd("next_choice", false)}>Rester</Button>
          </div>
        </div>
      )}

      {!error && (
        <footer className="pl-bottom" {...keep}>
          {menu === "tracks" && (
            <div className="pl-menu pl-menu-tracks">
              <TrackList title="Audio" tracks={audio} prop="aid" />
              <TrackList title="Sous-titres" tracks={subs} prop="sid" off />
              <SubLook delay={st?.sub_delay ?? 0} />
            </div>
          )}
          {menu === "speed" && (
            <div className="pl-menu pl-menu-speed">
              <div className="pl-menu-col">
                <h3>Vitesse</h3>
                <ul role="listbox" aria-label="Vitesse de lecture">
                  {SPEEDS.map((v) => {
                    const on = Math.abs((st?.speed ?? 1) - v) < 0.01;
                    return <li key={v}><button role="option" aria-selected={on} onClick={() => act("speed", v, { speed: v })}>{on ? <Check size={18} /> : <i />}{v === 1 ? "Normale" : `× ${String(v).replace(".", ",")}`}</button></li>;
                  })}
                </ul>
              </div>
            </div>
          )}

          {live ? (
            <div className="pl-prog">
              {item?.logo && <img src={pic(item.logo, 96)} alt="" draggable={false} />}
              <div className="pl-prog-text">
                <strong>{now ? now.title : title}</strong>
                {now && <span className="num">{hm(now.start)} – {hm(now.stop)}{item?.next ? ` · Ensuite : ${item.next.title}` : ""}</span>}
                {now && <div className="pl-prog-bar"><i style={{ width: `${nowPct}%` }} /></div>}
              </div>
            </div>
          ) : (
            <div className="pl-seek-row">
              <SeekBar position={position} duration={st?.duration ?? 0} cached={st?.cached} />
              <span className="pl-time num">{st?.duration ? `-${clock(st.duration - position)}` : clock(position)}</span>
            </div>
          )}

          <div className="pl-row">
            <Ctl label={paused ? "Lecture (Espace)" : "Pause (Espace)"} onClick={togglePause}>
              {paused ? <Play size={30} fill="currentColor" /> : <Pause size={30} fill="currentColor" />}
            </Ctl>
            {live ? (
              <>
                <Ctl label="Chaîne précédente (↑)" onClick={() => cmd("zap", -1)}><ChevronUp size={30} /></Ctl>
                <Ctl label="Chaîne suivante (↓)" onClick={() => cmd("zap", 1)}><ChevronDown size={30} /></Ctl>
              </>
            ) : (
              <>
                <Ctl label="Reculer de 10 s (←)" onClick={() => seekBy(-10)}><RotateCcw size={26} /></Ctl>
                <Ctl label="Avancer de 10 s (→)" onClick={() => seekBy(10)}><RotateCw size={26} /></Ctl>
              </>
            )}
            {st && <Volume st={st} />}
            {seekable && <span className="pl-time pl-time-full num">{clock(position)} / {clock(st!.duration!)}</span>}
            <span className="pl-spacer" />
            {kind === "episode" && item?.series && (
              <Ctl label="Épisode suivant" onClick={() => nextEpisode(item).catch(() => undefined)}><SkipForward size={26} /></Ctl>
            )}
            <Ctl label="Audio et sous-titres" on={menu === "tracks"} onClick={() => setMenu(menu === "tracks" ? "" : "tracks")}><Languages size={26} /></Ctl>
            {!live && <Ctl label="Vitesse" on={menu === "speed"} onClick={() => setMenu(menu === "speed" ? "" : "speed")}><Gauge size={26} /></Ctl>}
            {shell && <Ctl label="Image dans l'image (P)" onClick={() => setPip(true)}><PictureInPicture2 size={26} /></Ctl>}
            <Ctl label={fullscreen ? "Quitter le plein écran (F)" : "Plein écran (F)"} onClick={() => setFullscreen()}>
              {fullscreen ? <Minimize size={26} /> : <Maximize size={26} />}
            </Ctl>
          </div>
        </footer>
      )}
    </div>
  );
}

function Ctl({ label, on, onClick, children }: { label: string; on?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button className={`pl-btn ${on ? "is-on" : ""}`} onClick={onClick} aria-label={label} title={label} aria-pressed={on}>
      {children}
    </button>
  );
}
