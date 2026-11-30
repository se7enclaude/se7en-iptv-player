import { api as client, mediaUrl } from "./client";

/* Affiches et logos passent par le moteur : téléchargés une fois, réduits à la taille affichée et gardés sur le disque
 * (stream/images.py). Le défilement ne décode plus d'images de 1000 × 1500 et rien n'est retéléchargé au lancement. */
const PIC_SIZES = [64, 96, 128, 192, 256, 384, 512, 768, 1280, 1920, 2560];
export type Stage = "quick" | "provider" | "full";
const STAGE: Record<Stage, string> = { quick: "?quick=1", provider: "?extras=0", full: "" };

/** The image each artwork already shows on screen (a card): a sheet or the hero draws it at once while the sharp,
 * bigger one loads. */
export const shownPics = new Map<string, string>();

export function pic(src: string | null | undefined, cssWidth: number): string | undefined {
  if (!src) return undefined;
  if (!/^https?:\/\//i.test(src)) return src;
  const px = Math.round(cssWidth * Math.min(2, window.devicePixelRatio || 1));
  const w = PIC_SIZES.find((s) => s >= px) ?? PIC_SIZES[PIC_SIZES.length - 1];
  return mediaUrl(`/api/stream/img?w=${w}&u=${encodeURIComponent(src)}`);
}

/* Lists (catalogue, categories, guide, home) are kept a short while: going back to a page shows it at once instead of
 * asking the engine again. Any change (POST / PATCH / DELETE, a catalogue update, a profile switch) empties the memo,
 * except the writes that change no list (player commands, video rectangle, account test…): see `quiet`. */
const memo = new Map<string, { t: number; p: Promise<unknown> }>();
export function clearCache(): void {
  memo.clear();
}
function cached<T>(url: string, ttl = 120_000): Promise<T> {
  const hit = memo.get(url);
  if (hit && Date.now() - hit.t < ttl) return hit.p as Promise<T>;
  const p = client.get<T>(url);
  memo.set(url, { t: Date.now(), p });
  p.catch(() => memo.delete(url));
  return p;
}
const api = {
  get: client.get,
  post: <T = any>(...a: Parameters<typeof client.post>) => (clearCache(), client.post<T>(...a)),
  patch: <T = any>(...a: Parameters<typeof client.patch>) => (clearCache(), client.patch<T>(...a)),
  del: <T = any>(...a: Parameters<typeof client.del>) => (clearCache(), client.del<T>(...a)),
  put: <T = any>(...a: Parameters<typeof client.put>) => (clearCache(), client.put<T>(...a)),
};
/** Writes that change no cached list: the memo is kept (a seek or a volume step no longer reloads the pages). */
const quiet = { post: client.post, put: client.put };

export type Kind = "live" | "movie" | "series";

export interface Account {
  id: string;
  kind: "xtream" | "m3u";
  name: string;
  server?: string;
  username?: string;
  m3u_url?: string;
  epg_url?: string;
  output?: string;
  user_agent?: string;
  synced?: number | null;
  epg_synced?: number | null;
  counts?: Record<string, number>;
  has_password?: boolean;
  status?: { expires?: number | null; max?: number | null; active?: number | null; problem?: string | null };
}

export interface Profile {
  id: string;
  name: string;
  kids: number | boolean;
  color?: string;
  locked?: boolean;
}

export interface StreamSettings {
  auto_next?: boolean;
  smooth?: boolean;
  hdr?: boolean;
  sub_scale?: number;
  sub_style?: "clean" | "outline" | "box";
  quality?: "high" | "standard";
  auto_sync?: boolean;
  interpolation?: boolean;
  output: string;
  hwdec: string;
  buffer_s: number;
  buffer_mb: number;
  audio_lang: string;
  sub_lang: string;
  record_folder: string;
  record_default?: string;
  margin_before: number;
  margin_after: number;
  refresh_hours: number;
  refresh_on_start: boolean;
  hide_adult: boolean;
  parental_pin: boolean;
  volume: number;
  user_agent: string;
  group_quality: boolean;
  quality_pref: "best" | "fhd" | "hd" | "sd";
  instant_zap: boolean;
  tmdb?: boolean;
}

export interface StreamState {
  accounts: Account[];
  account: string | null;
  profiles: Profile[];
  profile: string;
  adult: boolean;
  settings: StreamSettings;
  mpv: boolean;
}

export interface Programme {
  channel?: string;
  start: number;
  stop: number;
  title: string;
  descr?: string;
  category?: string;
}

export interface Category {
  id: string;
  name: string;
  n?: number;
  adult?: number;
}

export interface Item {
  id: string;
  name: string;
  logo?: string;
  category?: string;
  fav?: boolean;
  // live
  num?: number;
  epg_id?: string;
  archive?: number;
  archive_days?: number;
  now?: Programme | null;
  next?: Programme | null;
  programmes?: Programme[];
  // vod / series
  rating?: number | null;
  year?: number | null;
  added?: number;
  plot?: string;
  progress?: number;
  // the same channel / film in other qualities (SD / HD / FHD / 4K), best first; empty when there is only one
  quality?: string;
  variants?: Variant[];
  // search: why it came up (« Avec Jean Reno », « Genre : comédie »…)
  why?: string;
}

export interface Variant {
  id: string;
  quality: string;
  name: string;
}

/** Is ``id`` this item or one of its other qualities? */
export const isOf = (it: Item | null | undefined, id: string | null | undefined) =>
  !!it && !!id && (it.id === id || !!it.variants?.some((v) => v.id === id));

export interface Page<T> {
  total: number;
  items: T[];
}

export interface Episode {
  id: string;
  episode: number | null;
  title: string;
  ext: string;
  plot?: string;
  duration?: string;
  image?: string;
  progress: number;
  watched: boolean;
}

export interface RemoteInfo {
  enabled: boolean;
  url: string;
  port: number;
  error: string;
}

export interface CastMember {
  name: string;
  role: string;
  photo: string;
}

export interface SimilarItem {
  id: string;
  name: string;
  logo?: string;
  year?: number | null;
  rating?: number | null;
  progress?: number | null;
}

/** What every film / series sheet gets on top of the provider's data (catalog.enrich). */
interface Rich {
  /** False for the quick sheet (only what is already on this PC), true once the provider and TMDB answered. */
  complete?: boolean;
  cast?: string;
  director?: string;
  genre?: string;
  backdrop?: string;
  trailer?: string;
  tagline?: string;
  genres?: string[];
  cast_list?: CastMember[];
  similar?: SimilarItem[];
  tmdb?: boolean;
  tmdb_error?: string;
  imdb?: string;
  imdb_rating?: number;
  imdb_votes?: number;
}

export interface SeriesInfo extends Item, Rich {
  seasons: { season: string; episodes: Episode[] }[];
}

/** Une version d'un film / d'une série : langue, qualité, marques (Blu-ray, HEVC, Light, VOST…). */
export interface WorkVersion {
  id: string;
  name: string;
  logo?: string | null;
  year?: number | null;
  category?: string | null;
  lang: string;
  lang_label: string;
  quality: string;
  rank: number;
  tags: string[];
  video: string;
  current: boolean;
  verified: boolean;
  fav: boolean;
}

export interface VodInfo extends Item, Rich {
  duration?: string;
  release?: string;
  poster?: string;
  resume: number;
}

export interface HistoryRow {
  type: "movie" | "episode" | "live";
  watched?: boolean;
  updated?: number;
  item: string;
  title: string;
  logo?: string;
  position: number;
  duration: number;
  progress: number;
  extra: { series?: string };
}

export interface Home {
  continue: HistoryRow[];
  recent: { id: string; name: string; logo?: string }[];
  favorites: Item[];
  movies: Item[];
  series: Item[];
}

export interface Recording {
  id: string;
  account: string;
  channel: string;
  channel_name: string;
  title: string;
  start: number;
  stop: number;
  source: "live" | "replay";
  status: "scheduled" | "recording" | "done" | "failed" | "missed" | "canceled" | "interrupted";
  file?: string | null;
  size?: number;
  error?: string | null;
}

export interface Track {
  id: number;
  type: "audio" | "sub" | "video";
  lang?: string;
  title?: string;
  codec?: string;
  selected?: boolean;
  external?: boolean;
  forced?: boolean;
  label?: string;
}

export interface PlayerState {
  playing: boolean;
  item?: { kind: string; id: string; title?: string; subtitle?: string; display_title?: string; display_subtitle?: string; badge?: string; logo?: string; number?: number; now?: Programme; next?: Programme; series?: string };
  paused?: boolean;
  buffering?: boolean;
  position?: number;
  duration?: number;
  volume?: number;
  muted?: boolean;
  tracks?: Track[];
  connections?: number;
  speed?: number;
  width?: number;
  height?: number;
  fps?: number;
  video_codec?: string;
  audio_codec?: string;
  hwdec?: string;
  video_bitrate?: number;
  audio_bitrate?: number;
  dropped?: number;
  cache_s?: number;
  aspect?: string;
  sub_delay?: number;
  sub_scale?: number;
  /** Seconds of the film already downloaded ahead (drawn on the bar). */
  cached?: number;
  /** Controls drawn by the interface over the picture (always, inside the app window). */
  web?: boolean;
  /** Reconnecting: which try (0 when the stream is fine). */
  retry?: number;
  retries?: number;
  message?: string | null;
  skip_intro?: boolean;
  next_card?: { title: string; left: number; paused: boolean } | null;
}

export interface TestResult {
  kind: "xtream" | "m3u";
  server?: string;
  status?: string;
  expires?: number | null;
  trial?: boolean;
  active?: number | null;
  max?: number | null;
  formats?: string[];
  timezone?: string;
  counts: Record<string, number | null>;
  problem?: string | null;
}

export interface AccountForm {
  kind: "xtream" | "m3u";
  name: string;
  server: string;
  username: string;
  password: string;
  m3u_url: string;
  epg_url: string;
  output: string;
  user_agent: string;
}

const S = "/api/stream";
const enc = encodeURIComponent;

export const stream = {
  state: () => api.get<StreamState>(`${S}/state`),
  home: () => cached<Home>(`${S}/home`, 30_000),
  testAccount: (f: Partial<AccountForm>) => quiet.post<TestResult>(`${S}/accounts/test`, f),
  addAccount: (f: Partial<AccountForm>) => api.post<{ account: Account; summary: TestResult }>(`${S}/accounts`, f),
  editAccount: (id: string, f: Partial<AccountForm>) => api.patch<Account>(`${S}/accounts/${id}`, f),
  deleteAccount: (id: string) => api.del(`${S}/accounts/${id}`),
  selectAccount: (id: string) => api.post(`${S}/accounts/${id}/select`),
  syncAccount: (id: string, what = "all") => api.post(`${S}/accounts/${id}/sync?what=${what}`),
  categories: (k: Kind) => cached<{ categories: Category[] }>(`${S}/categories/${k}`),
  // channels carry « what's on now »: kept 30 s only
  items: (k: Kind, p: { category?: string; q?: string; offset?: number; limit?: number; sort?: string }) =>
    cached<Page<Item>>(
      `${S}/items/${k}?category=${enc(p.category ?? "__all")}&q=${enc(p.q ?? "")}&offset=${p.offset ?? 0}&limit=${p.limit ?? 200}&sort=${p.sort ?? "default"}`,
      k === "live" ? 30_000 : 120_000,
    ),
  guide: (p: { category: string; start: number; hours: number; offset: number; limit: number }) =>
    cached<{ start: number; end: number; total: number; channels: Item[] }>(
      `${S}/guide?category=${enc(p.category)}&start=${p.start}&hours=${p.hours}&offset=${p.offset}&limit=${p.limit}`,
      60_000,
    ),
  channelEpg: (id: string) => cached<{ programmes: Programme[] }>(`${S}/channel/${enc(id)}/epg`, 60_000),
  search: (q: string, kind: "" | Kind = "") => api.get<{ live: Item[]; movie: Item[]; series: Item[]; programmes: (Programme & { channel_id: string; channel_name: string; logo?: string; archive?: number; archive_days?: number })[] }>(`${S}/search?q=${enc(q)}${kind ? `&kind=${kind}` : ""}`),
  /** ``stage`` : "quick" ce qui est sur le PC, "provider" + la fiche du fournisseur, "full" + TMDB, Wikidata, IMDb. */
  vod: (id: string, stage: Stage = "full") => client.get<VodInfo>(`${S}/vod/${enc(id)}${STAGE[stage]}`),
  versions: (type: "movie" | "series", id: string) =>
    api.get<{ tmdb: string | null; imdb?: string | null; versions: WorkVersion[] }>(`${S}/versions/${type}/${enc(id)}`),
  tmdbKey: (key: string) => api.post<{ tmdb: boolean }>(`${S}/tmdb`, { key }),
  remote: () => api.get<RemoteInfo>(`${S}/remote`),
  setRemote: (enabled: boolean, reset = false) => quiet.post<RemoteInfo>(`${S}/remote`, { enabled, reset }),
  series: (id: string, refresh = false, stage: Stage = "full") =>
    client.get<SeriesInfo>(`${S}/series/${enc(id)}?refresh=${refresh}${STAGE[stage].replace("?", "&")}`),
  favorite: (type: string, item: string, on: boolean) => api.post(`${S}/favorite`, { type, item, on }),
  hide: (type: string, item: string, on: boolean) => api.post(`${S}/hidden`, { type, item, on }),
  hidden: () => api.get<{ items: { type: string; item: string; name: string }[] }>(`${S}/hidden`),
  watched: (type: string, item: string, on: boolean) => api.post(`${S}/watched`, { type, item, on }),
  history: (limit = 80) => api.get<{ items: HistoryRow[] }>(`${S}/history?limit=${limit}`),
  clearHistory: () => api.del(`${S}/history`),
  play: (b: { type: string; id: string; start?: number; stop?: number; title?: string; series?: string; resume?: boolean }) =>
    api.post<{ item: PlayerState["item"]; resumed_at?: number }>(`${S}/play`, b),
  rect: (r: { x: number; y: number; w: number; h: number; dpr: number; visible: boolean; radius: number }) => quiet.put(`${S}/player/rect`, r),
  player: () => api.get<PlayerState>(`${S}/player`),
  cmd: (cmd: string, value?: unknown) => quiet.post<{ ok?: boolean; on?: boolean; folder?: string }>(`${S}/player`, { cmd, value }),
  recordings: () => api.get<{ recordings: Recording[]; folder: string }>(`${S}/recordings`),
  record: (b: { channel: string; title?: string; start?: number; stop?: number; minutes?: number; source?: string }) => api.post<Recording>(`${S}/recordings`, b),
  stopRecording: (id: string) => api.post(`${S}/recordings/${id}/stop`),
  deleteRecording: (id: string, file: boolean) => api.del(`${S}/recordings/${id}?file=${file}`),
  playRecording: (id: string) => api.post(`${S}/recordings/${id}/play`),
  reminders: () => api.get<{ reminders: { id: string; channel: string; channel_name: string; title: string; start: number }[] }>(`${S}/reminders`),
  remind: (channel: string, title: string, start: number) => api.post<{ id: string }>(`${S}/reminders`, { channel, title, start }),
  unremind: (id: string) => api.del(`${S}/reminders/${id}`),
  addProfile: (b: { name: string; kids: boolean; color?: string; pin?: string }) => api.post<Profile>(`${S}/profiles`, b),
  editProfile: (id: string, b: { name?: string; kids?: boolean; color?: string }) => api.patch(`${S}/profiles/${id}`, b),
  deleteProfile: (id: string) => api.del(`${S}/profiles/${id}`),
  selectProfile: (id: string, pin = "") => api.post(`${S}/profiles/${id}/select`, { pin }),
  profilePin: (id: string, pin: string, new_pin: string) => api.post(`${S}/profiles/${id}/pin`, { pin, new_pin }),
  unlock: (pin: string) => api.post(`${S}/parental/unlock`, { pin }),
  lock: () => api.post(`${S}/parental/lock`),
  parentalPin: (pin: string, new_pin: string) => api.post(`${S}/parental/pin`, { pin, new_pin }),
  settings: () => api.get<StreamSettings>(`${S}/settings`),
  interp: () => api.get<{ installed: boolean; installing: boolean; error: string | null; progress: number }>(`${S}/interp`),
  trailer: (id: string, title?: string) => api.post<{ ok: boolean; window: boolean }>(`${S}/trailer`, { id, title }),
  saveSettings: (p: Partial<StreamSettings>) => api.patch<StreamSettings>(`${S}/settings`, p),
  exportBackup: (path: string, password: string) => quiet.post<{ path: string; accounts: number }>(`${S}/backup/export`, { path, password }),
  importBackup: (path: string, password: string) => api.post<{ accounts: number }>(`${S}/backup/import`, { path, password }),
};
