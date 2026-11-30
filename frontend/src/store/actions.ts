import { create } from "zustand";
import { Item, SeriesInfo, Stage, VodInfo, stream } from "../api/stream";
import { Target, usePlayer } from "./player";
import { toastError, useApp } from "./app";

export type { Target } from "./player";

/* Favorites changed during this session, on top of what the lists said when they were loaded: a card flips at once,
 * wherever it is shown, without reloading every row. */
interface FavStore {
  over: Record<string, boolean>;
  /** Bumped at each change: « Ma liste » reloads. */
  version: number;
}
export const useFavs = create<FavStore>(() => ({ over: {}, version: 0 }));

export const favKey = (kind: string, id: string) => `${kind}:${id}`;

export function useFav(kind: string, id: string, initial?: boolean): boolean {
  return useFavs((s) => s.over[favKey(kind, id)] ?? !!initial);
}

export async function toggleFav(t: Target, on: boolean): Promise<void> {
  const key = favKey(t.kind, t.id);
  const before = useFavs.getState().over[key];
  useFavs.setState((s) => ({ over: { ...s.over, [key]: on } }));
  try {
    await stream.favorite(t.kind, t.id, on);
    useFavs.setState((s) => ({ version: s.version + 1 }));
    useApp.getState().toast({ kind: "success", title: on ? "Ajouté à Ma liste" : "Retiré de Ma liste", body: t.title, timeout: 2500 });
  } catch (e) {
    useFavs.setState((s) => {
      const over = { ...s.over };
      if (before === undefined) delete over[key];
      else over[key] = before;
      return { over };
    });
    toastError(e);
  }
}

/** Starts it in the player (a film or an episode resumes where it stopped). */
export function play(t: Target): void {
  usePlayer.getState().open(t);
}

/* The sheet of a film or a series, shown over the current page. ``seed``: what the card already knows (poster,
 * year, rating…), drawn at once while the sheet loads. */
export const useDetails = create<{ target: Target | null; seed: Partial<Item> | null }>(() => ({ target: null, seed: null }));

export function openDetails(t: Target, seed?: Partial<Item>): void {
  if (t.kind === "movie" || t.kind === "series") {
    useDetails.setState({ target: t, seed: seed ?? null });
    prefetchDetails(t);
  } else play(t); // a channel or an episode has no sheet of its own
}

type Sheet = VodInfo | SeriesInfo;
interface Loading {
  at: number;
  quick?: Promise<Sheet>;
  /** The provider's sheet (episodes, plot) without TMDB / Wikidata / IMDb: often seconds before the full one. */
  provider?: Promise<Sheet>;
  full?: Promise<Sheet>;
  /** The best answer received so far (full when it is there). */
  best?: Sheet;
}
const sheets = new Map<string, Loading>();
const SHEET_TTL = 5 * 60_000;

function sheetKey(t: Target): string {
  return `${t.kind}:${t.id}`;
}

/** Starts loading a sheet (both stages) if it is not loaded or loading already. */
export function prefetchDetails(t: Target): Loading {
  const key = sheetKey(t);
  let l = sheets.get(key);
  if (l && Date.now() - l.at < SHEET_TTL) return l;
  l = { at: Date.now() };
  const one = (stage: Stage) => (t.kind === "series" ? stream.series(t.id, false, stage) : stream.vod(t.id, stage)) as Promise<Sheet>;
  const entry = l;
  entry.quick = one("quick").then((r) => (entry.best ??= r, r));
  entry.provider = one("provider").then((r) => (entry.best?.complete ? entry.best : (entry.best = r), r));
  // after the provider's answer (kept on the PC by then): the provider is not asked twice at the same time
  entry.full = entry.provider.catch(() => undefined).then(() => one("full")).then((r) => (entry.best = r, r));
  entry.quick.catch(() => undefined);
  entry.provider.catch(() => undefined);
  entry.full.catch(() => sheets.delete(key)); // an error is not kept: the next opening asks again
  sheets.set(key, entry);
  if (sheets.size > 80) sheets.delete(sheets.keys().next().value as string);
  return entry;
}

/** A change made from the sheet (vu / non vu, the player closed): the next reading asks again. */
export function forgetDetails(t: Target): void {
  sheets.delete(sheetKey(t));
}

let hoverTimer = 0;
/** On a card: its sheet is prepared after a short hover (not while sweeping across a row). */
export function hoverDetails(t: Target | null): void {
  window.clearTimeout(hoverTimer);
  if (t) hoverTimer = window.setTimeout(() => prefetchDetails(t), 260);
}

window.addEventListener("se7en:page", () => useDetails.setState({ target: null }));

export function closeDetails(): void {
  useDetails.setState({ target: null });
}
