/* Navigation sans souris : les flèches (ou la croix / le stick de la manette) vont à l'élément le plus proche dans la
 * direction demandée, Entrée (A) valide, Échap (B) revient en arrière.
 *
 * Tout ce qui se clique est un vrai bouton : il n'y a donc rien à déclarer page par page. On cherche parmi les éléments
 * visibles de la couche du dessus (fenêtre de dialogue, fiche, lecteur, page). */

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex="0"]';
type Dir = "up" | "down" | "left" | "right";

/** The layer the keys act on: what is drawn on top of the rest. */
function scope(): HTMLElement {
  const layers = [...document.querySelectorAll<HTMLElement>(".dialog-back")];
  if (layers.length) return layers[layers.length - 1];
  if (document.documentElement.classList.contains("watching")) return document.querySelector<HTMLElement>(".player") ?? document.body;
  return document.querySelector<HTMLElement>(".dt-back") ?? document.querySelector<HTMLElement>(".shell") ?? document.body;
}

function candidates(root: HTMLElement): HTMLElement[] {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => {
    if (el.tabIndex < 0) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    // far outside the window (several screens away): not a neighbour
    return r.bottom > -vh && r.top < vh * 2 && r.right > -vw && r.left < vw * 2;
  });
}

function pick(from: DOMRect, dir: Dir, list: HTMLElement[], self: Element | null): HTMLElement | null {
  const cx = from.left + from.width / 2;
  const cy = from.top + from.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of list) {
    if (el === self) continue;
    const r = el.getBoundingClientRect();
    const ex = r.left + r.width / 2;
    const ey = r.top + r.height / 2;
    let along: number;
    let across: number;
    if (dir === "left" || dir === "right") {
      along = dir === "right" ? r.left - from.right : from.left - r.right;
      if ((dir === "right" ? ex <= cx : ex >= cx)) continue;
      // overlap on the other axis counts as « in line »
      // left and right stay on the line: a row that ends does not send to the row below
      if (r.bottom <= from.top + 4 || r.top >= from.bottom - 4) continue;
      across = Math.abs(ey - cy) * 0.05;
    } else {
      along = dir === "down" ? r.top - from.bottom : from.top - r.bottom;
      if ((dir === "down" ? ey <= cy : ey >= cy)) continue;
      across = r.right < from.left ? from.left - r.right : r.left > from.right ? r.left - from.right : 0;
      if (across > 0) across += Math.abs(ex - cx) * 0.3;
      else across = Math.abs(ex - cx) * 0.08; // in the same column: the one straight below first
    }
    const score = Math.max(0, along) + across * 3;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

function focus(el: HTMLElement): void {
  document.documentElement.dataset.nav = "keys";
  // focusVisible: the ring shows even when the move came from the gamepad
  el.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
  el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
}

export function move(dir: Dir): boolean {
  const root = scope();
  const list = candidates(root);
  if (!list.length) return false;
  const active = document.activeElement as HTMLElement | null;
  if (!active || active === document.body || !root.contains(active)) {
    // nothing focused yet: the first thing on screen, below the top bar when there is something there
    const main = list.filter((el) => !el.closest(".header"));
    const visible = (main.length ? main : list).find((el) => {
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight;
    });
    focus(visible ?? list[0]);
    return true;
  }
  const next = pick(active.getBoundingClientRect(), dir, list, active);
  if (next) focus(next);
  return !!next;
}

const ARROWS: Record<string, Dir> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };

function onKey(e: KeyboardEvent): void {
  const dir = ARROWS[e.key];
  if (!dir || e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented) return;
  const t = e.target as HTMLElement | null;
  const tag = t?.tagName ?? "";
  if (tag === "SELECT" || tag === "TEXTAREA") return;
  if (tag === "INPUT") {
    const type = (t as HTMLInputElement).type;
    if (type === "range") return;
    if (dir === "left" || dir === "right") return; // the caret
  }
  // in the player the arrows seek, zap and set the volume, unless a menu is open (see Player)
  if (document.documentElement.classList.contains("watching") && !document.querySelector(".pl-menu, .dialog-back, .pl-error")) return;
  if (move(dir)) e.preventDefault();
}

/* ------------------------------------------------------------------ manette */
const REPEAT_FIRST = 380;
const REPEAT_NEXT = 130;
/* standard mapping: 0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 9 Start, 12-15 the cross */
const BUTTON_KEYS: Record<number, string> = { 1: "Escape", 2: "s", 3: "f", 4: "PageUp", 5: "PageDown", 9: " ", 12: "ArrowUp", 13: "ArrowDown", 14: "ArrowLeft", 15: "ArrowRight" };
const held = new Map<string, number>();
let away = false;
let raf = 0;

function press(key: string): void {
  document.documentElement.dataset.nav = "keys";
  const target = (document.activeElement as HTMLElement | null) ?? document.body;
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

function confirm(): void {
  const el = document.activeElement as HTMLElement | null;
  const root = scope();
  if (el && el !== document.body && root.contains(el)) el.click();
  else if (document.documentElement.classList.contains("watching")) press(" ");
  else move("down");
}

function poll(): void {
  raf = requestAnimationFrame(poll);
  // the app is not in front (a game, another window): the gamepad is not ours
  if (document.hidden || !document.hasFocus()) {
    away = true;
    return;
  }
  const now = performance.now();
  const down = new Set<string>();
  for (const pad of navigator.getGamepads()) {
    if (!pad) continue;
    pad.buttons.forEach((b, i) => {
      if (!b.pressed) return;
      if (i === 0) down.add("confirm");
      else if (BUTTON_KEYS[i]) down.add(BUTTON_KEYS[i]);
    });
    const [x, y] = pad.axes;
    if (Math.abs(x) > 0.55 && Math.abs(x) > Math.abs(y)) down.add(x > 0 ? "ArrowRight" : "ArrowLeft");
    else if (Math.abs(y) > 0.55) down.add(y > 0 ? "ArrowDown" : "ArrowUp");
  }
  for (const k of [...held.keys()]) if (!down.has(k)) held.delete(k);
  if (away) {
    // back in front: a button still held from the game acts only once released and pressed again
    away = false;
    for (const k of down) held.set(k, Infinity);
  }
  for (const k of down) {
    const next = held.get(k);
    if (next !== undefined && now < next) continue;
    const repeats = k.startsWith("Arrow");
    if (next !== undefined && !repeats) continue; // a button acts once per press
    held.set(k, now + (next === undefined ? REPEAT_FIRST : REPEAT_NEXT));
    if (k === "confirm") confirm();
    else press(k);
  }
}

let started = false;
export function startNavigation(): void {
  if (started) return;
  started = true;
  // after the pages' own handlers (the player uses the arrows itself)
  window.addEventListener("keydown", onKey);
  window.addEventListener("mousemove", () => delete document.documentElement.dataset.nav, { passive: true });
  const watch = () => {
    const any = [...navigator.getGamepads()].some(Boolean);
    if (any && !raf) raf = requestAnimationFrame(poll);
    else if (!any && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
      held.clear();
    }
  };
  window.addEventListener("gamepadconnected", watch);
  window.addEventListener("gamepaddisconnected", watch);
  watch();
}
