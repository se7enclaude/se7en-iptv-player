import { create } from "zustand";
import { stream } from "../api/stream";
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

/* The sheet of a film or a series, shown over the current page. */
export const useDetails = create<{ target: Target | null }>(() => ({ target: null }));

export function openDetails(t: Target): void {
  if (t.kind === "movie" || t.kind === "series") useDetails.setState({ target: t });
  else play(t); // a channel or an episode has no sheet of its own
}

window.addEventListener("se7en:page", () => useDetails.setState({ target: null }));

export function closeDetails(): void {
  useDetails.setState({ target: null });
}
