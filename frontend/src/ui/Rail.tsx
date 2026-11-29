import { ChevronLeft, ChevronRight } from "lucide-react";
import { ReactNode, createContext, startTransition, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";

export type Shape = "poster" | "wide";

export interface Metric {
  /** Cards fully visible at once. */
  per: number;
  /** Card width and height, in CSS pixels. */
  w: number;
  h: number;
  /** Distance between the left edges of two neighbours. */
  step: number;
}
export interface Metrics {
  gutter: number;
  poster: Metric;
  wide: Metric;
}

export const GAP = 8;
const TITLE_H = 40;
const PAD_Y = 18; // room for the hover zoom: the scroller clips what goes beyond

function metric(inner: number, target: number, min: number, max: number, ratio: number): Metric {
  const per = Math.max(min, Math.min(max, Math.round(inner / target)));
  const w = Math.floor((inner - GAP * (per - 1)) / per);
  return { per, w, h: Math.round(w * ratio), step: w + GAP };
}

export function measure(): Metrics {
  const vw = document.documentElement.clientWidth;
  const gutter = Math.round(Math.max(24, Math.min(60, vw * 0.04)));
  const inner = vw - gutter * 2;
  return { gutter, poster: metric(inner, 190, 3, 10, 1.5), wide: metric(inner, 300, 2, 7, 9 / 16) };
}

const Ctx = createContext<Metrics | null>(null);

/** Card sizes follow the window: computed once here, shared by every row (they all line up). */
export function RailMetrics({ children }: { children: ReactNode }) {
  const [m, setM] = useState(measure);
  useEffect(() => {
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setM((cur) => {
        const next = measure();
        return next.poster.w === cur.poster.w && next.wide.w === cur.wide.w && next.gutter === cur.gutter ? cur : next;
      }));
    };
    window.addEventListener("resize", on);
    return () => {
      window.removeEventListener("resize", on);
      cancelAnimationFrame(raf);
    };
  }, []);
  return <Ctx.Provider value={m}>{children}</Ctx.Provider>;
}

export function useMetrics(): Metrics {
  const m = useContext(Ctx);
  if (!m) throw new Error("RailMetrics missing");
  return m;
}

/** Height of a whole row (title + cards), known before anything is loaded: nothing ever jumps. */
export function rowHeight(m: Metrics, shape: Shape): number {
  return TITLE_H + m[shape].h + PAD_Y * 2;
}

interface RailProps {
  title: string;
  eyebrow?: string;
  shape: Shape;
  /** Number of cards (known ones plus the ones not loaded yet). */
  count: number;
  /** Draws card ``i``; returns null while its data is not there (a skeleton takes its place). */
  render: (i: number) => ReactNode;
  /** Called with the range of cards about to be shown (last excluded): load the pages that hold them. */
  onNeed?: (first: number, last: number) => void;
}

/** One horizontal carousel. Only the cards near the window exist in the page: a category of 3 000 films costs the
 * same as one of 20. Native scrolling (wheel, trackpad, touch), arrows page by a full screen. */
export function Rail({ title, eyebrow, shape, count, render, onNeed }: RailProps) {
  const m = useMetrics();
  const c = m[shape];
  const scroller = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0); // index of the card at the left edge
  const [edge, setEdge] = useState({ left: false, right: count > c.per });
  const need = useRef(onNeed);
  need.current = onNeed;

  const sync = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const x = el.scrollLeft;
    setAt(Math.floor(x / c.step));
    const left = x > 4;
    const right = x + el.clientWidth < el.scrollWidth - 4;
    setEdge((e) => (e.left === left && e.right === right ? e : { left, right }));
  }, [c.step, c.per]);

  useLayoutEffect(sync, [sync, count]);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(sync);
    };
    el.addEventListener("scroll", on, { passive: true });
    return () => {
      el.removeEventListener("scroll", on);
      cancelAnimationFrame(raf);
    };
  }, [sync]);

  // one screen of cards before and after the visible one, nothing more
  const first = Math.max(0, at - c.per);
  const last = Math.min(count, at + c.per * 2 + 1);
  useEffect(() => {
    need.current?.(first, last);
  }, [first, last]);

  const page = (dir: 1 | -1) => scroller.current?.scrollBy({ left: dir * c.per * c.step, behavior: "smooth" });
  const cards: ReactNode[] = [];
  for (let i = first; i < last; i++) {
    cards.push(
      <div key={i} className="rail-cell" style={{ transform: `translate3d(${i * c.step}px,0,0)`, width: c.w, height: c.h }}>
        {render(i) ?? <div className="skeleton card-skeleton" />}
      </div>,
    );
  }
  return (
    <section className={`rail rail-${shape}`} style={{ height: rowHeight(m, shape) }} aria-label={title}>
      <h2 className="rail-title">
        {eyebrow && <span className="rail-eyebrow">{eyebrow}</span>}
        {title}
      </h2>
      <div className="rail-body">
        <div className="rail-scroller" ref={scroller} style={{ height: c.h + PAD_Y * 2 }}>
          <div className="rail-track" style={{ width: Math.max(0, count * c.step - GAP), height: c.h }}>
            {cards}
          </div>
        </div>
        {edge.left && (
          <button className="rail-arrow rail-arrow-left" tabIndex={-1} aria-label="Précédents" onClick={() => page(-1)} style={{ height: c.h }}>
            <ChevronLeft size={34} />
          </button>
        )}
        {edge.right && (
          <button className="rail-arrow rail-arrow-right" tabIndex={-1} aria-label="Suivants" onClick={() => page(1)} style={{ height: c.h }}>
            <ChevronRight size={34} />
          </button>
        )}
      </div>
    </section>
  );
}

/** Placeholder of a row that is far from the window, or still loading: same height, skeleton cards. */
export function RailSkeleton({ shape, bare }: { shape: Shape; bare?: boolean }) {
  const m = useMetrics();
  const c = m[shape];
  return (
    <div className="rail" style={{ height: rowHeight(m, shape) }} aria-hidden="true">
      {!bare && (
        <>
          <div className="rail-title"><span className="skeleton rail-title-skeleton" /></div>
          <div className="rail-fake" style={{ gap: GAP, paddingBlock: PAD_Y }}>
            {Array.from({ length: c.per + 1 }, (_, i) => <div key={i} className="skeleton" style={{ width: c.w, height: c.h, flex: "none" }} />)}
          </div>
        </>
      )}
    </div>
  );
}

/** Mounts its children only when the row comes near the window, and lets go of them when it is far again. */
export function Near({ shape, children }: { shape: Shape; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // as a transition: React builds the row in slices, a fast scroll never waits for it
    const io = new IntersectionObserver(([e]) => startTransition(() => setNear(e.isIntersecting)), { rootMargin: "900px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref}>{near ? children : <RailSkeleton shape={shape} bare />}</div>;
}
