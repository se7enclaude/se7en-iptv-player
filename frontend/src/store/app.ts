import { create } from "zustand";
import { ApiError, api } from "../api/client";
import type { AppSettings, SystemInfo } from "../api/types";
import { events } from "../api/ws";

export type Page = "home" | "live" | "movies" | "series" | "mylist" | "search" | "settings";
export const PAGES: Page[] = ["home", "live", "movies", "series", "mylist", "search", "settings"];

export interface Toast {
  id: number;
  kind: "success" | "error" | "info";
  title: string;
  body?: string;
  action?: { label: string; run: () => void };
  timeout?: number;
}

interface AppState {
  ready: boolean;
  bootError: string | null;
  connected: boolean;
  page: Page;
  info: SystemInfo | null;
  settings: AppSettings | null;
  toasts: Toast[];
  /** Text typed in the search field of the top bar. */
  query: string;
  setQuery: (q: string) => void;
  go: (p: Page) => void;
  toast: (t: Omit<Toast, "id">) => void;
  dismiss: (id: number) => void;
}

function pageFromHash(): Page {
  const p = location.hash.replace(/^#\/?/, "").split("?")[0] as Page;
  return PAGES.includes(p) ? p : "home";
}

let toastId = 0;
/** Where the search was started from: clearing the field goes back there. */
let before: Page = "home";

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  bootError: null,
  connected: false,
  page: pageFromHash(),
  info: null,
  settings: null,
  toasts: [],
  query: "",
  setQuery: (q) => {
    const { page } = get();
    set({ query: q });
    if (q.trim() && page !== "search") {
      before = page;
      location.hash = "/search";
    } else if (!q.trim() && page === "search") location.hash = `/${before}`;
  },
  go: (p) => {
    if (p === get().page) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    location.hash = `/${p}`;
  },
  toast: (t) => {
    const id = ++toastId;
    set({ toasts: [...get().toasts.slice(-3), { ...t, id }] });
    window.setTimeout(() => get().dismiss(id), t.timeout ?? (t.kind === "error" ? 8000 : 4500));
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}));

window.addEventListener("hashchange", () => {
  window.dispatchEvent(new Event("se7en:page"));
  useApp.setState({ page: pageFromHash() });
  window.scrollTo(0, 0);
});

export function errorText(e: unknown): { title: string; body?: string } {
  if (e instanceof ApiError) return { title: e.message, body: e.hint };
  return { title: String((e as Error)?.message ?? e) };
}

export function toastError(e: unknown): void {
  useApp.getState().toast({ kind: "error", ...errorText(e) });
}

let booted = false;
/** Reads what the shell needs (version, settings) and opens the event stream. The engine may still be starting:
 * a few quick retries before giving up. */
export async function boot(): Promise<void> {
  if (booted) return;
  booted = true;
  events.onStatus((connected) => useApp.setState({ connected }));
  events.on((ev) => {
    if (ev.type === "settings") useApp.setState({ settings: ev.data as AppSettings });
  });
  events.connect();
  for (let attempt = 0; ; attempt++) {
    try {
      const [info, settings] = await Promise.all([api.get<SystemInfo>("/api/system/info"), api.get<AppSettings>("/api/settings")]);
      useApp.setState({ info, settings, ready: true });
      return;
    } catch (e) {
      if (attempt >= 20 || (e instanceof ApiError && e.status !== 0)) {
        useApp.setState({ bootError: errorText(e).title });
        booted = false;
        return;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
  }
}
