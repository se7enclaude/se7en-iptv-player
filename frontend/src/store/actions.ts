import { create } from "zustand";
import { Kind, stream } from "../api/stream";
import { toastError, useApp } from "./app";

/** What a card or a button points at. */
export interface Target {
  kind: Kind | "episode";
  id: string;
  title: string;
  series?: string;
}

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

/** Étape 3 : le lecteur. D'ici là, le bouton dit simplement où on en est. */
export function play(t: Target): void {
  useApp.getState().toast({ kind: "info", title: "Le lecteur arrive à l'étape 3", body: t.title, timeout: 2500 });
}

/** Étape 5 : la fiche détaillée. */
export function openDetails(t: Target): void {
  useApp.getState().toast({ kind: "info", title: "Les fiches arrivent à l'étape 5", body: t.title, timeout: 2500 });
}
