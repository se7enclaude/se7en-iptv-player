import { AlertCircle, Check, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { ReactNode, useCallback, useEffect, useState } from "react";
import { api } from "../api/client";
import { Account, StreamSettings, stream } from "../api/stream";
import type { AppSettings } from "../api/types";
import { toastError, useApp } from "../store/app";
import { activeAccount, useCatalog } from "../store/catalog";
import { Bar, Button, Dialog, ago, dateLong, num } from "../ui/kit";
import { Backup, Parental, Profiles, Recordings, Remote } from "./SettingsMore";
import { SourceForm } from "./SourceForm";

/* ------------------------------------------------------------------ briques */
export function Block({ title, intro, action, children }: { title: string; intro?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="settings-block">
      <div className="settings-head">
        <div>
          <h2>{title}</h2>
          {intro && <p className="muted">{intro}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Row({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="set-row">
      <div className="set-text">
        <strong>{label}</strong>
        {hint && <span className="muted">{hint}</span>}
      </div>
      <div className="set-control">{children}</div>
    </div>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button className={`toggle ${on ? "is-on" : ""}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}>
      <i />
    </button>
  );
}

export function Choice<T extends string | number>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  const known = options.some((o) => o.value === value);
  return (
    <select className="g-select" aria-label={label} value={String(value)}
      onChange={(e) => onChange(options.find((o) => String(o.value) === e.target.value)!.value)}>
      {!known && <option value={String(value)}>{String(value)}</option>}
      {options.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}
    </select>
  );
}

/* ------------------------------------------------------------------ sources */
function where(a: Account): string {
  if (a.kind === "m3u") return a.m3u_url || "Liste M3U";
  return [a.server?.replace(/^https?:\/\//, ""), a.username].filter(Boolean).join(" · ");
}

function SourceRow({ a, active, only }: { a: Account; active: boolean; only: boolean }) {
  const sync = useCatalog((s) => s.sync[a.id]);
  const refresh = useCatalog((s) => s.refresh);
  const load = useCatalog((s) => s.load);
  const toast = useApp((s) => s.toast);
  const [edit, setEdit] = useState(false);
  const [del, setDel] = useState(false);
  const [busy, setBusy] = useState(false);
  const c = a.counts ?? {};
  const running = !!sync && !sync.error;
  const use = async () => {
    try {
      await stream.selectAccount(a.id);
      await load();
      useCatalog.setState((s) => ({ version: s.version + 1 }));
    } catch (e) {
      toastError(e);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      await stream.deleteAccount(a.id);
      await load();
      toast({ kind: "success", title: "Source supprimée", body: "Ses identifiants ont été retirés de ce PC." });
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
      setDel(false);
    }
  };
  return (
    <li className={`source ${active ? "is-active" : ""}`}>
      <div className="source-main">
        <div className="source-name">
          <h3>{a.name}</h3>
          {active && !only && <span className="chip chip-on"><Check size={13} /> Utilisée</span>}
          <span className="chip">{a.kind === "xtream" ? "Xtream Codes" : "M3U"}</span>
        </div>
        <p className="dim source-where">{where(a)}</p>
        <p className="muted source-facts num">
          {num(c.live)} chaînes · {num(c.movie)} films{a.kind === "xtream" && <> · {num(c.series)} séries</>}
          <span className="dim"> — mise à jour {ago(a.synced)}</span>
        </p>
        {a.kind === "xtream" && a.status && (
          <p className="dim source-facts num">
            Valable jusqu'au {dateLong(a.status.expires)}
            {a.status.max != null && <> · {a.status.max} connexion{a.status.max > 1 ? "s" : ""} en même temps</>}
          </p>
        )}
        {a.status?.problem && <p className="source-problem"><AlertCircle size={16} /> {a.status.problem}</p>}
        {running && (
          <div className="source-sync">
            <Bar value={sync.percent} />
            <span className="dim num">{sync.label} · {Math.round(sync.percent)} %</span>
          </div>
        )}
        {sync?.error && <p className="source-problem" role="alert"><AlertCircle size={16} /> {sync.error.title}</p>}
        {sync?.warning && !sync.error && <p className="dim">{sync.warning}</p>}
      </div>
      <div className="source-tools">
        {!active && <Button size="sm" variant="light" onClick={use}>Utiliser</Button>}
        <Button size="sm" busy={running} onClick={() => refresh(a.id)}>{!running && <RefreshCw size={15} />} Mettre à jour</Button>
        <Button size="sm" onClick={() => setEdit(true)}><Pencil size={15} /> Modifier</Button>
        <Button size="sm" variant="ghost" onClick={() => setDel(true)} aria-label={`Supprimer ${a.name}`}><Trash2 size={15} /></Button>
      </div>
      {edit && (
        <Dialog title={`Modifier « ${a.name} »`} onClose={() => setEdit(false)}>
          <SourceForm edit={a} onDone={() => setEdit(false)} onCancel={() => setEdit(false)} />
        </Dialog>
      )}
      {del && (
        <Dialog title="Supprimer cette source ?" onClose={() => setDel(false)}
          actions={<>
            <Button variant="ghost" onClick={() => setDel(false)}>Annuler</Button>
            <Button variant="danger" busy={busy} onClick={remove}>Supprimer</Button>
          </>}>
          <p className="muted">
            « {a.name} », son catalogue, ses favoris et son historique seront supprimés de ce PC, ainsi que ses identifiants. C'est définitif.
          </p>
        </Dialog>
      )}
    </li>
  );
}

/* ------------------------------------------------------------------ affiches et synopsis (TMDB) */
function Tmdb({ on, onChanged }: { on: boolean; onChanged: () => void }) {
  const toast = useApp((s) => s.toast);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (value: string) => {
    setBusy(true);
    try {
      await stream.tmdbKey(value);
      setKey("");
      onChanged();
      toast({ kind: "success", title: value ? "Clé TMDB enregistrée" : "Clé TMDB retirée", body: value ? "Les fiches seront complétées à leur prochaine ouverture." : undefined });
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Block title="Affiches et synopsis" intro="Avec ta propre clé TMDB (gratuite, sur themoviedb.org), les fiches reçoivent image large, distribution, bande-annonce et titres similaires. Facultatif.">
      {on ? (
        <Row label="Clé TMDB" hint="Enregistrée et vérifiée. Elle est gardée chiffrée sur ce PC.">
          <Button size="sm" variant="ghost" busy={busy} onClick={() => save("")}>Retirer la clé</Button>
        </Row>
      ) : (
        <Row label="Clé TMDB" hint="Colle ta « clé d'API » ou ton « jeton d'accès en lecture ».">
          <form className="set-inline" onSubmit={(e) => { e.preventDefault(); if (key.trim()) save(key.trim()); }}>
            <input className="input input-sm" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Clé TMDB" aria-label="Clé TMDB" autoComplete="off" spellCheck={false} />
            <Button type="submit" size="sm" variant="light" busy={busy} disabled={!key.trim()}>Enregistrer</Button>
          </form>
        </Row>
      )}
    </Block>
  );
}

/* ------------------------------------------------------------------ l'appli */
interface Update {
  state?: string;
  latest?: string;
  version?: string;
  error?: string | null;
}
const UPDATE_TEXT: Record<string, string> = {
  checking: "Recherche en cours…", up_to_date: "L'appli est à jour.", available: "Une mise à jour est disponible.",
  downloading: "Téléchargement de la mise à jour…", ready: "Mise à jour prête : elle s'installe à la fermeture de l'appli.",
  installing: "Installation…", error: "La recherche de mise à jour a échoué.", unconfigured: "Les mises à jour ne sont pas configurées sur cette copie.",
};

function AppBlock() {
  const settings = useApp((s) => s.settings);
  const info = useApp((s) => s.info);
  const [update, setUpdate] = useState<Update | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get<Update>("/api/update").then(setUpdate).catch(() => undefined);
  }, []);
  const patch = (p: Partial<AppSettings["general"]>) => api.patch<AppSettings>("/api/settings", { general: p }).then((s) => useApp.setState({ settings: s })).catch(toastError);
  const check = async () => {
    setBusy(true);
    try {
      setUpdate(await api.post<Update>("/api/update/check"));
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };
  if (!settings) return null;
  return (
    <Block title="Application">
      <Row label="Mises à jour automatiques" hint={update?.state ? UPDATE_TEXT[update.state] ?? "" : "Téléchargées en arrière-plan, installées à la fermeture."}>
        <Button size="sm" variant="ghost" busy={busy} onClick={check}>Rechercher</Button>
        <Toggle label="Mises à jour automatiques" on={settings.general.auto_update} onChange={(v) => patch({ auto_update: v })} />
      </Row>
      <Row label="Réduire les animations" hint="Coupe les transitions et les zooms.">
        <Toggle label="Réduire les animations" on={settings.general.reduce_motion} onChange={(v) => patch({ reduce_motion: v })} />
      </Row>
      <Row label="Journaux" hint="Utile pour comprendre un problème de lecture ou d'import.">
        <Button size="sm" onClick={() => api.post("/api/system/open-data-folder?what=logs").catch(toastError)}>Ouvrir le dossier</Button>
      </Row>
      <p className="dim settings-foot">se7en IPTV Player {info?.version}</p>
    </Block>
  );
}

/* ------------------------------------------------------------------ la page */
const AUDIO = [
  { value: "fr,fre,fra,en,eng", label: "Français, sinon anglais" },
  { value: "en,eng,fr,fre,fra", label: "Anglais, sinon français" },
  { value: "", label: "Celle du fichier (version originale)" },
];
const SUBS = [
  { value: "fr,fre,fra", label: "Français" },
  { value: "en,eng", label: "Anglais" },
  { value: "", label: "Aucun par défaut" },
];

export function Settings() {
  const state = useCatalog((s) => s.state);
  const account = useCatalog((s) => activeAccount(s.state));
  const refresh = useCatalog((s) => s.refresh);
  const [add, setAdd] = useState(false);
  const [s, setS] = useState<StreamSettings | null>(null);
  const [interp, setInterp] = useState<{ installed: boolean; installing: boolean; error: string | null } | null>(null);
  const load = useCallback(() => stream.settings().then(setS).catch(toastError), []);
  useEffect(() => {
    load();
    stream.interp().then(setInterp).catch(() => undefined);
  }, [load]);
  // each control saves at once; the engine applies what it can to what is playing
  const save = (p: Partial<StreamSettings>) => {
    setS((cur) => (cur ? { ...cur, ...p } : cur));
    stream.saveSettings(p).then(setS).catch((e) => {
      toastError(e);
      load();
    });
  };
  const accounts = state?.accounts ?? [];
  return (
    <div className="page page-top page-narrow settings">
      <h1>Paramètres</h1>

      <Block title="Mes sources" intro="Abonnements Xtream Codes et listes M3U. Les identifiants sont gardés par Windows, pas dans un fichier."
        action={<Button variant="primary" onClick={() => setAdd(true)}><Plus size={18} /> Ajouter</Button>}>
        <ul className="sources">
          {accounts.map((a) => <SourceRow key={a.id} a={a} active={a.id === state?.account} only={accounts.length === 1} />)}
        </ul>
      </Block>

      {s && (
        <>
          <Block title="Catalogue et guide">
            <Row label="Mise à jour automatique" hint="Le catalogue et le guide des programmes sont rafraîchis en arrière-plan.">
              <Choice label="Fréquence de mise à jour" value={s.refresh_hours} onChange={(v) => save({ refresh_hours: v })}
                options={[{ value: 6, label: "Toutes les 6 heures" }, { value: 12, label: "Toutes les 12 heures" }, { value: 24, label: "Une fois par jour" }, { value: 72, label: "Tous les 3 jours" }]} />
            </Row>
            <Row label="Mettre à jour au lancement" hint="Si la dernière mise à jour est plus ancienne que la fréquence choisie.">
              <Toggle label="Mettre à jour au lancement" on={s.refresh_on_start} onChange={(v) => save({ refresh_on_start: v })} />
            </Row>
            {account && (
              <Row label="Mettre à jour maintenant" hint={`« ${account.name} » : catalogue mis à jour ${ago(account.synced)}, guide ${ago(account.epg_synced)}.`}>
                <Button size="sm" onClick={() => refresh(account.id, "catalog")}>Catalogue</Button>
                <Button size="sm" onClick={() => refresh(account.id, "epg")}>Guide</Button>
              </Row>
            )}
            <Row label="Regrouper les qualités" hint="Une seule entrée par chaîne ou par film ; SD, HD, FHD et 4K sont proposés dans la fiche.">
              <Toggle label="Regrouper les qualités" on={s.group_quality} onChange={(v) => save({ group_quality: v })} />
            </Row>
            <Row label="Qualité préférée" hint="Celle qui est lancée quand plusieurs existent.">
              <Choice label="Qualité préférée" value={s.quality_pref} onChange={(v) => save({ quality_pref: v })}
                options={[{ value: "best", label: "La meilleure" }, { value: "fhd", label: "Full HD" }, { value: "hd", label: "HD" }, { value: "sd", label: "SD (petite connexion)" }]} />
            </Row>
          </Block>

          <Block title="Lecture" intro="Le lecteur est libmpv, fourni avec l'appli : MPEG-TS, HLS, H.264, HEVC, AC3 et E-AC3 sans conversion.">
            <Row label="Taille du tampon" hint="Plus il est grand, mieux un flux instable passe ; le zapping démarre un peu moins vite.">
              <Choice label="Durée du tampon" value={s.buffer_s} onChange={(v) => save({ buffer_s: v })}
                options={[{ value: 5, label: "5 secondes" }, { value: 10, label: "10 secondes" }, { value: 20, label: "20 secondes" }, { value: 30, label: "30 secondes" }, { value: 60, label: "1 minute" }]} />
              <Choice label="Mémoire du tampon" value={s.buffer_mb} onChange={(v) => save({ buffer_mb: v })}
                options={[{ value: 50, label: "50 Mo" }, { value: 150, label: "150 Mo" }, { value: 300, label: "300 Mo" }, { value: 600, label: "600 Mo" }]} />
            </Row>
            <Row label="Décodage" hint="Le décodage par la carte graphique soulage le processeur, surtout en 4K.">
              <Choice label="Décodage" value={s.hwdec} onChange={(v) => save({ hwdec: v })}
                options={[{ value: "auto-safe", label: "Carte graphique (recommandé)" }, { value: "auto", label: "Carte graphique, tous les formats" }, { value: "no", label: "Processeur seulement" }]} />
            </Row>
            <Row label="Format du direct" hint="MPEG-TS démarre plus vite ; HLS résiste mieux aux coupures chez certains fournisseurs.">
              <Choice label="Format du direct" value={s.output} onChange={(v) => save({ output: v })} options={[{ value: "ts", label: "MPEG-TS" }, { value: "m3u8", label: "HLS" }]} />
            </Row>
            <Row label="Zapping instantané" hint="La chaîne suivante est ouverte d'avance, si ton abonnement permet deux connexions.">
              <Toggle label="Zapping instantané" on={s.instant_zap} onChange={(v) => save({ instant_zap: v })} />
            </Row>
            <Row label="Épisode suivant automatique" hint="À la fin d'un épisode, le suivant démarre tout seul.">
              <Toggle label="Épisode suivant automatique" on={s.auto_next !== false} onChange={(v) => save({ auto_next: v })} />
            </Row>
            <Row label="Langue du son">
              <Choice label="Langue du son" value={s.audio_lang} onChange={(v) => save({ audio_lang: v })} options={AUDIO} />
            </Row>
            <Row label="Sous-titres" hint="Le choix fait dans le lecteur est retenu pour la suite.">
              <Choice label="Sous-titres" value={s.sub_lang} onChange={(v) => save({ sub_lang: v })} options={SUBS} />
            </Row>
            <Row label="Qualité d'image" hint="Haute : image plus nette sur un grand écran et dégradés lissés. Standard : pour un PC peu puissant.">
              <Choice label="Qualité d'image" value={s.quality ?? "high"} onChange={(v) => save({ quality: v })}
                options={[{ value: "high", label: "Haute" }, { value: "standard", label: "Standard" }]} />
            </Row>
            <Row label="Sous-titres : taille et style" hint="Se règle aussi pendant la lecture, dans le menu des pistes.">
              <Choice label="Taille des sous-titres" value={s.sub_scale ?? 1} onChange={(v) => save({ sub_scale: v })}
                options={[{ value: 0.8, label: "Petit" }, { value: 1, label: "Moyen" }, { value: 1.25, label: "Grand" }, { value: 1.55, label: "Très grand" }]} />
              <Choice label="Style des sous-titres" value={s.sub_style ?? "clean"} onChange={(v) => save({ sub_style: v })}
                options={[{ value: "clean", label: "Ombré" }, { value: "outline", label: "Contour" }, { value: "box", label: "Fond noir" }]} />
            </Row>
            <Row label="HDR" hint="Garde la plage dynamique des films HDR sur un écran compatible ; luminosité lissée sinon.">
              <Toggle label="HDR" on={s.hdr !== false} onChange={(v) => save({ hdr: v })} />
            </Row>
            <Row label="Interpolation d'images" hint={interp?.installing ? "Téléchargement des modules en cours…" : interp?.error ? interp.error : interp && !interp.installed ? "Mouvements plus fluides. Deux modules sont téléchargés à la première activation." : "Mouvements plus fluides (demande une bonne carte graphique)."}>
              <Toggle label="Interpolation d'images" on={!!s.interpolation} onChange={(v) => { save({ interpolation: v }); window.setTimeout(() => stream.interp().then(setInterp).catch(() => undefined), 1500); }} />
            </Row>
          </Block>

          <Tmdb on={!!s.tmdb} onChanged={load} />
          <Profiles />
          <Parental settings={s} onChanged={load} save={save} />
          <Recordings settings={s} save={save} />
          <Remote />
          <Backup />
        </>
      )}
      <AppBlock />

      {add && (
        <Dialog title="Ajouter une source" onClose={() => setAdd(false)}>
          <SourceForm onDone={() => setAdd(false)} onCancel={() => setAdd(false)} />
        </Dialog>
      )}
    </div>
  );
}
