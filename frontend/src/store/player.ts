import { create } from "zustand";
import { PlayerState, clearCache, stream } from "../api/stream";
import { events } from "../api/ws";
import { errorText, toastError, useApp } from "./app";

export type Playing = NonNullable<PlayerState["item"]>;

/** What a card or a button points at. */
export interface Target {
  kind: "live" | "movie" | "series" | "episode" | "replay";
  id: string;
  title: string;
  series?: string;
  /** Replay: the programme's start and end (seconds since 1970). */
  start?: number;
  stop?: number;
}

interface PlayerStore {
  /** What was asked for: the player screen is open as long as this is set. */
  target: Target | null;
  item: Playing | null;
  state: PlayerState | null;
  opening: boolean;
  error: { title: string; body?: string } | null;
  /** A short note over the picture (« Reprise à 42 min »). */
  note: string | null;
  fullscreen: boolean;
  pip: boolean;
  /** Bumped when the player closes: what depends on the history (« Reprendre la lecture ») reloads. */
  watched: number;
  /** Sends a command and shows its effect at once (``patch``), without waiting for the engine's answer. */
  act: (c: string, v?: unknown, patch?: Partial<PlayerState>) => void;
  open: (t: Target, opts?: { resume?: boolean }) => Promise<void>;
  close: () => Promise<void>;
  refresh: () => Promise<void>;
  setFullscreen: (on?: boolean) => void;
  setPip: (on: boolean) => void;
}

function clock(s: number): string {
  const m = Math.floor(s / 60);
  return Math.floor(m / 60) ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m} min`;
}

let noteTimer = 0;
/** Keys of the state changed by a click, kept as shown until this time (the engine's next answers catch up). */
const held: Record<string, number> = {};
const HOLD_MS = 1500;
function note(text: string, ms = 3500): void {
  usePlayer.setState({ note: text });
  window.clearTimeout(noteTimer);
  noteTimer = window.setTimeout(() => usePlayer.setState({ note: null }), ms);
}

/** A series card says « play »: the episode in progress, else the first one not seen yet, else the very first. */
async function episodeOf(seriesId: string): Promise<Target> {
  // the episodes already on this PC answer at once; the provider is asked only when there are none yet
  let info = await stream.series(seriesId, false, "quick").catch(() => null);
  if (!info?.seasons.some((s) => s.episodes.length)) info = await stream.series(seriesId, false, "provider");
  const all = info.seasons.flatMap((s) => s.episodes.map((e) => ({ ...e, season: s.season })));
  if (!all.length) throw new Error("Cette série n'a pas encore d'épisode.");
  const e = all.find((x) => x.progress > 0.02 && !x.watched) ?? all.find((x) => !x.watched) ?? all[0];
  return { kind: "episode", id: e.id, series: seriesId, title: `S${e.season} E${e.episode ?? "?"} · ${e.title}` };
}

export const usePlayer = create<PlayerStore>((set, get) => ({
  target: null,
  item: null,
  state: null,
  opening: false,
  error: null,
  note: null,
  fullscreen: false,
  pip: false,
  watched: 0,

  act: (c, v, patch) => {
    if (patch) {
      const until = performance.now() + HOLD_MS;
      for (const k of Object.keys(patch)) held[k] = until;
      set((s) => ({ state: s.state ? { ...s.state, ...patch } : s.state }));
    }
    stream.cmd(c, v).catch((e) => {
      for (const k of Object.keys(patch ?? {})) delete held[k];
      get().refresh();
      toastError(e);
    });
  },

  open: async (t, opts) => {
    set({ target: t, opening: true, error: null, state: null, item: null });
    try {
      const real = t.kind === "series" ? await episodeOf(t.id) : t;
      if (get().target !== t) return; // closed, or something else asked meanwhile
      const r = await stream.play({ type: real.kind, id: real.id, series: real.series, title: real.title, start: real.start, stop: real.stop, resume: opts?.resume ?? true });
      if (get().target !== t) return;
      set({ item: r.item ?? null, target: real, opening: false });
      if (r.resumed_at && r.resumed_at > 30) note(`Reprise à ${clock(r.resumed_at)}`);
    } catch (e) {
      if (get().target === t) set({ opening: false, error: errorText(e) });
    }
  },
  close: async () => {
    if (!get().target) return;
    set({ target: null, item: null, state: null, opening: false, error: null, note: null, fullscreen: false, pip: false });
    await stream.cmd("stop").catch(() => undefined); // the engine saves the position as it stops
    clearCache();
    set({ watched: get().watched + 1 });
  },
  refresh: async () => {
    if (!get().target) return;
    try {
      const st = await stream.player();
      if (!get().target) return;
      // a value just changed here wins over an answer that left the engine before the change
      const now = performance.now();
      const cur = get().state as Record<string, unknown> | null;
      for (const [k, until] of Object.entries(held)) {
        if (until < now) delete held[k];
        else if (cur && k in cur) (st as unknown as Record<string, unknown>)[k] = cur[k];
      }
      set(st.playing && st.item ? { state: st, item: st.item } : { state: st });
    } catch {
      /* the engine is restarting, or the app is closing */
    }
  },
  setFullscreen: (on) => {
    stream.cmd("fullscreen", on ?? !get().fullscreen).then((r) => set({ fullscreen: !!r.on })).catch(() => undefined);
  },
  setPip: (on) => {
    stream.cmd("pip", on).then((r) => set({ pip: !!r.on, fullscreen: r.on ? false : get().fullscreen })).catch(() => undefined);
  },
}));

export async function nextEpisode(item: Playing): Promise<void> {
  const p = usePlayer.getState();
  if (!item.series) return p.close();
  const s = await stream.settings().catch(() => null);
  if (s && s.auto_next === false) return p.close();
  const info = await stream.series(item.series, false, "provider");
  const all = info.seasons.flatMap((x) => x.episodes.map((e) => ({ ...e, season: x.season })));
  const i = all.findIndex((e) => e.id === item.id);
  const next = i >= 0 ? all[i + 1] : undefined;
  if (!next) {
    useApp.getState().toast({ kind: "success", title: `Tu as fini ${info.name}` });
    return p.close();
  }
  await p.open({ kind: "episode", id: next.id, series: item.series, title: `S${next.season} E${next.episode ?? "?"} · ${next.title}` }, { resume: false });
}

events.on((ev) => {
  if (ev.type === "stream_reminder") {
    const d = ev.data;
    useApp.getState().toast({
      kind: "info", title: `Ça commence : ${d.title}`, body: d.channel_name, timeout: 20000,
      action: { label: "Regarder", run: () => usePlayer.getState().open({ kind: "live", id: d.channel, title: d.channel_name ?? "" }) },
    });
    return;
  }
  if (ev.type !== "player") return;
  const d = ev.data;
  const p = usePlayer.getState();
  switch (d.event) {
    case "started":
    case "play":
      // also when the engine starts something by itself (next episode at the credits, the phone remote)
      if (d.item) usePlayer.setState(p.target ? { item: d.item, opening: false, error: null } : { target: { kind: d.item.kind, id: d.item.id, title: d.item.title ?? "" }, item: d.item });
      break;
    case "zapped":
      p.refresh();
      break;
    case "stop":
    case "closed":
      if (p.target && !p.opening) {
        clearCache();
        usePlayer.setState({ target: null, item: null, state: null, error: null, fullscreen: false, pip: false, watched: p.watched + 1 });
      }
      break;
    case "ended":
      if (d.item?.kind === "episode") nextEpisode(d.item).catch(() => p.close());
      else p.close();
      break;
    case "error":
      usePlayer.setState({ error: { title: d.message ?? "La lecture a échoué." } });
      break;
    case "fullscreen":
      usePlayer.setState({ fullscreen: !!d.on });
      break;
    case "pip":
      usePlayer.setState({ pip: !!d.on });
      break;
  }
});
