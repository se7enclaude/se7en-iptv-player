import { RefObject, startTransition, useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";

/** Long vertical list scrolled by the window: which rows are near the screen. The container must be
 * ``count * rowH`` tall and position its rows itself (``top: i * rowH``). */
export function useWindowRows(count: number, rowH: number, overscan = 6): { ref: RefObject<HTMLDivElement | null>; first: number; last: number } {
  const ref = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState({ first: 0, last: Math.min(count, 30) });
  const sync = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top;
    const first = Math.max(0, Math.floor(-top / rowH) - overscan);
    const last = Math.min(count, Math.ceil((window.innerHeight - top) / rowH) + overscan);
    setRange((r) => (r.first === first && r.last === last ? r : { first, last }));
  }, [count, rowH, overscan]);
  useLayoutEffect(sync, [sync]);
  useEffect(() => {
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(sync);
    };
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
      cancelAnimationFrame(raf);
    };
  }, [sync]);
  return { ref, first: range.first, last: Math.max(range.first, range.last) };
}

interface Paged<T> {
  items: (T | undefined)[];
  total: number;
  pending: Set<number>;
}
const store = new Map<string, Paged<unknown>>();

/** A list loaded page by page, only where it is looked at. ``key`` names the list: another key is another list
 * (what was loaded under a key is kept, coming back to it is instant). */
export function usePaged<T>(key: string, fetchPage: (offset: number, limit: number) => Promise<{ items: T[]; total: number | null }>, size = 60) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const fetcher = useRef(fetchPage);
  fetcher.current = fetchPage;
  let data = store.get(key) as Paged<T> | undefined;
  if (!data) {
    data = { items: [], total: -1, pending: new Set() };
    store.set(key, data as Paged<unknown>);
    if (store.size > 60) store.delete(store.keys().next().value as string);
  }
  const load = useCallback((page: number) => {
    const d = store.get(key) as Paged<T> | undefined;
    if (!d || d.pending.has(page) || d.items[page * size] !== undefined) return;
    d.pending.add(page);
    fetcher.current(page * size, size)
      .then((r) => {
        r.items.forEach((it, i) => (d.items[page * size + i] = it));
        d.total = r.total ?? (r.items.length < size ? page * size + r.items.length : Math.max(d.total, (page + 1) * size + 1));
      })
      .catch(() => {
        if (d.total < 0) d.total = 0;
      })
      .finally(() => {
        d.pending.delete(page);
        startTransition(redraw);
      });
  }, [key, size]);
  useEffect(() => load(0), [load]);
  const need = useCallback((first: number, last: number) => {
    const d = store.get(key) as Paged<T> | undefined;
    if (!d) return;
    for (let p = Math.floor(first / size); p <= Math.floor(Math.max(first, last - 1) / size); p++) if (d.total < 0 || p * size < d.total) load(p);
  }, [key, size, load]);
  return { items: data.items, total: data.total, need };
}

export function forgetPaged(prefix = ""): void {
  for (const k of [...store.keys()]) if (k.startsWith(prefix)) store.delete(k);
}
