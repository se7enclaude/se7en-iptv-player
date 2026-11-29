import { create } from "zustand";
import { Account, StreamState, clearCache, stream } from "../api/stream";
import { events } from "../api/ws";
import { useApp } from "./app";

export interface SyncState {
  percent: number;
  label: string;
  warning?: string;
  /** The import stopped on an error (shown until the next try). */
  error?: { title: string; body?: string };
}

interface CatalogStore {
  state: StreamState | null;
  loaded: boolean;
  /** Import / refresh in progress, per source. */
  sync: Record<string, SyncState>;
  /** Bumped after an import, so lists reload. */
  version: number;
  load: () => Promise<void>;
  refresh: (id: string, what?: "all" | "catalog" | "epg") => Promise<void>;
}

export const useCatalog = create<CatalogStore>((set, get) => ({
  state: null,
  loaded: false,
  sync: {},
  version: 0,
  load: async () => {
    const state = await stream.state();
    set({ state, loaded: true });
  },
  refresh: async (id, what = "all") => {
    set({ sync: { ...get().sync, [id]: { percent: 0, label: "Connexion au serveur" } } });
    try {
      await stream.syncAccount(id, what);
    } catch (e: any) {
      set({ sync: { ...get().sync, [id]: { percent: 0, label: "", error: { title: e?.message ?? String(e), body: e?.hint } } } });
    }
  },
}));

/** The source shown everywhere (the one selected in the engine). */
export function activeAccount(s: StreamState | null): Account | null {
  if (!s) return null;
  return s.accounts.find((a) => a.id === s.account) ?? s.accounts[0] ?? null;
}

export function total(a: Account | null): number {
  const c = a?.counts ?? {};
  return (c.live ?? 0) + (c.movie ?? 0) + (c.series ?? 0);
}

let opening = false;

events.on((ev) => {
  const d = ev.data;
  if (ev.type === "stream_sync") {
    const s = useCatalog.getState();
    const sync = { ...s.sync };
    if (d.done) {
      if (d.failed) sync[d.account] = { percent: 0, label: "", error: sync[d.account]?.error ?? { title: "L'import s'est arrêté.", body: "Vérifie ta connexion puis réessaie." } };
      else delete sync[d.account];
      clearCache();
      useCatalog.setState({ sync, version: s.version + 1 });
      s.load().catch(() => undefined);
    } else if (d.warning) {
      sync[d.account] = { ...(sync[d.account] ?? { percent: 0, label: "" }), warning: d.warning };
      useCatalog.setState({ sync });
    } else {
      sync[d.account] = { ...sync[d.account], percent: d.percent ?? 0, label: d.label ?? "", error: undefined };
      useCatalog.setState({ sync });
      // first import: the catalogue is saved at 60 %, only the programme guide is left. Open the app now.
      const a = s.state?.accounts.find((x) => x.id === d.account);
      if (a && !a.synced && (d.percent ?? 0) >= 60 && !opening) {
        opening = true;
        s.load().catch(() => undefined).finally(() => (opening = false));
      }
    }
  } else if (ev.type === "notify" && d?.job_kind === "stream_sync" && d.kind === "error") {
    // the reason of a failed import (wrong password, server down…) arrives here, just before « done »
    const s = useCatalog.getState();
    const running = Object.keys(s.sync);
    const err = { title: d.error?.message ?? "L'import a échoué.", body: d.error?.hint };
    if (running.length) useCatalog.setState({ sync: Object.fromEntries(running.map((k) => [k, { ...s.sync[k], error: err }])) });
    else useApp.getState().toast({ kind: "error", ...err });
  }
});
