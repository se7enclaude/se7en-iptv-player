import { Baby, Check, Lock, Play, Plus, Square, Trash2 } from "lucide-react";
import qrcode from "qrcode-generator";
import { FormEvent, ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import { Profile, Recording, RemoteInfo, StreamSettings, clearCache, stream } from "../api/stream";
import { events } from "../api/ws";
import { toastError, useApp } from "../store/app";
import { useCatalog } from "../store/catalog";
import { Brand, Button, Dialog, Field } from "../ui/kit";
import { Block, Choice, Row, Toggle } from "./Settings";

/* ------------------------------------------------------------------ saisie d'un code */
function PinDialog({ title, text, label = "Code", confirm = "Valider", onSubmit, onClose }: { title: string; text?: ReactNode; label?: string; confirm?: string; onSubmit: (pin: string) => Promise<void>; onClose: () => void }) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const go = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await onSubmit(pin);
      onClose();
    } catch (x: any) {
      setErr(x?.message ?? String(x));
      setBusy(false);
    }
  };
  return (
    <Dialog title={title} onClose={onClose}>
      {text && <p className="muted" style={{ marginBottom: 16 }}>{text}</p>}
      <form onSubmit={go} className="source-form">
        <Field label={label}>
          <input className="input" type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))} autoFocus />
        </Field>
        {err && <p className="source-problem" role="alert">{err}</p>}
        <div className="source-actions">
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" busy={busy} disabled={pin.length < 4}>{confirm}</Button>
        </div>
      </form>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ profils */
async function afterProfileChange(): Promise<void> {
  clearCache();
  await useCatalog.getState().load();
  useCatalog.setState((s) => ({ version: s.version + 1 }));
}

function useProfiles() {
  const profiles = useCatalog((s) => s.state?.profiles ?? []);
  const current = useCatalog((s) => s.state?.profile);
  const [ask, setAsk] = useState<Profile | null>(null);
  const select = async (p: Profile, pin = "") => {
    await stream.selectProfile(p.id, pin);
    await afterProfileChange();
  };
  const choose = (p: Profile, done?: () => void) => {
    if (p.locked) setAsk(p);
    else select(p).then(done).catch(toastError);
  };
  return { profiles, current, ask, setAsk, select, choose };
}

function Avatar({ p, size = 44 }: { p: Profile; size?: number }) {
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.42, background: p.color || "#555" }}>
      {p.kids ? <Baby size={size * 0.5} /> : p.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function Profiles() {
  const { profiles, current, ask, setAsk, select, choose } = useProfiles();
  const toast = useApp((s) => s.toast);
  const [add, setAdd] = useState(false);
  const [del, setDel] = useState<Profile | null>(null);
  const [name, setName] = useState("");
  const [kids, setKids] = useState(false);
  const create = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await stream.addProfile({ name: name.trim(), kids });
      await useCatalog.getState().load();
      setAdd(false);
      setName("");
      setKids(false);
    } catch (x) {
      toastError(x);
    }
  };
  const remove = async () => {
    if (!del) return;
    try {
      await stream.deleteProfile(del.id);
      await afterProfileChange();
      toast({ kind: "success", title: "Profil supprimé", body: del.name });
    } catch (x) {
      toastError(x);
    } finally {
      setDel(null);
    }
  };
  return (
    <Block title="Profils" intro="Chaque profil a sa liste, ses favoris, son historique et ses reprises. Avec plusieurs profils, l'appli demande « Qui regarde ? » au lancement."
      action={<Button onClick={() => setAdd(true)}><Plus size={18} /> Ajouter</Button>}>
      <ul className="profiles">
        {profiles.map((p) => (
          <li key={p.id}>
            <Avatar p={p} />
            <span className="profile-name"><strong>{p.name}</strong><span className="muted">{[p.kids ? "Enfant" : null, p.locked ? "Protégé par un code" : null].filter(Boolean).join(" · ")}</span></span>
            {p.id === current ? <span className="chip chip-on"><Check size={13} /> Utilisé</span> : <Button size="sm" onClick={() => choose(p)}>Utiliser</Button>}
            {p.id !== "main" && <Button size="sm" variant="ghost" onClick={() => setDel(p)} aria-label={`Supprimer le profil ${p.name}`}><Trash2 size={15} /></Button>}
          </li>
        ))}
      </ul>
      {add && (
        <Dialog title="Nouveau profil" onClose={() => setAdd(false)}>
          <form className="source-form" onSubmit={create}>
            <Field label="Prénom">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={24} autoFocus />
            </Field>
            <Row label="Profil enfant" hint="Les contenus adultes n'y sont jamais montrés.">
              <Toggle label="Profil enfant" on={kids} onChange={setKids} />
            </Row>
            <div className="source-actions">
              <Button variant="ghost" onClick={() => setAdd(false)}>Annuler</Button>
              <Button type="submit" variant="primary" disabled={!name.trim()}>Créer</Button>
            </div>
          </form>
        </Dialog>
      )}
      {del && (
        <Dialog title={`Supprimer le profil « ${del.name} » ?`} onClose={() => setDel(null)}
          actions={<><Button variant="ghost" onClick={() => setDel(null)}>Annuler</Button><Button variant="danger" onClick={remove}>Supprimer</Button></>}>
          <p className="muted">Sa liste, ses favoris et son historique seront supprimés. C'est définitif.</p>
        </Dialog>
      )}
      {ask && <PinDialog title={`Code de ${ask.name}`} onClose={() => setAsk(null)} onSubmit={(pin) => select(ask, pin)} />}
    </Block>
  );
}

/** « Qui regarde ? » : au lancement, dès qu'il y a plusieurs profils. */
export function ProfileGate({ onPicked }: { onPicked: () => void }) {
  const { profiles, ask, setAsk, select, choose } = useProfiles();
  return (
    <div className="gate">
      <Brand size={30} />
      <h1>Qui regarde ?</h1>
      <div className="gate-list">
        {profiles.map((p, i) => (
          <button key={p.id} className="gate-profile" onClick={() => choose(p, onPicked)} autoFocus={i === 0}>
            <Avatar p={p} size={132} />
            <span>{p.name}{p.locked && <Lock size={14} />}</span>
          </button>
        ))}
      </div>
      {ask && <PinDialog title={`Code de ${ask.name}`} onClose={() => setAsk(null)} onSubmit={async (pin) => { await select(ask, pin); onPicked(); }} />}
    </div>
  );
}

/* ------------------------------------------------------------------ contrôle parental */
export function Parental({ settings, onChanged, save }: { settings: StreamSettings; onChanged: () => void; save: (p: Partial<StreamSettings>) => void }) {
  const adult = useCatalog((s) => !!s.state?.adult);
  const toast = useApp((s) => s.toast);
  const [dialog, setDialog] = useState<"" | "unlock" | "hide" | "pin">("");
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [err, setErr] = useState("");
  const refresh = async () => {
    onChanged();
    await afterProfileChange();
  };
  const setPin = async (e: FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      await stream.parentalPin(cur, next);
      toast({ kind: "success", title: next ? "Code parental enregistré" : "Code parental retiré" });
      setDialog("");
      setCur("");
      setNext("");
      onChanged();
    } catch (x: any) {
      setErr(x?.message ?? String(x));
    }
  };
  const digits = (v: string) => v.replace(/\D/g, "").slice(0, 8);
  return (
    <Block title="Contrôle parental">
      <Row label="Masquer les contenus adultes" hint="Les catégories pour adultes n'apparaissent ni dans les listes ni dans la recherche.">
        <Toggle label="Masquer les contenus adultes" on={settings.hide_adult}
          onChange={(v) => (!v && settings.parental_pin ? setDialog("hide") : (save({ hide_adult: v }), window.setTimeout(refresh, 300)))} />
      </Row>
      {settings.hide_adult && (
        <Row label="Afficher pour cette soirée" hint={adult ? "Les contenus adultes sont affichés pendant 2 heures." : "Les affiche pendant 2 heures, puis les masque à nouveau."}>
          {adult ? <Button size="sm" onClick={() => stream.lock().then(refresh).catch(toastError)}><Lock size={15} /> Masquer maintenant</Button>
            : <Button size="sm" onClick={() => (settings.parental_pin ? setDialog("unlock") : stream.unlock("").then(refresh).catch(toastError))}>Afficher 2 heures</Button>}
        </Row>
      )}
      <Row label="Code parental" hint={settings.parental_pin ? "Un code de 4 à 8 chiffres est demandé pour afficher les contenus adultes." : "Sans code, n'importe qui peut afficher les contenus adultes."}>
        <Button size="sm" onClick={() => { setErr(""); setDialog("pin"); }}>{settings.parental_pin ? "Modifier le code" : "Définir un code"}</Button>
      </Row>
      {dialog === "unlock" && <PinDialog title="Code parental" text="Les contenus adultes seront affichés pendant 2 heures." onClose={() => setDialog("")} onSubmit={async (pin) => { await stream.unlock(pin); await refresh(); }} />}
      {dialog === "hide" && (
        <PinDialog title="Code parental" text="Pour ne plus masquer les contenus adultes." onClose={() => setDialog("")}
          onSubmit={async (pin) => { await stream.unlock(pin); await stream.saveSettings({ hide_adult: false }); await refresh(); }} />
      )}
      {dialog === "pin" && (
        <Dialog title={settings.parental_pin ? "Modifier le code parental" : "Définir un code parental"} onClose={() => setDialog("")}>
          <form className="source-form" onSubmit={setPin}>
            {settings.parental_pin && (
              <Field label="Code actuel">
                <input className="input" type="password" inputMode="numeric" autoComplete="off" value={cur} onChange={(e) => setCur(digits(e.target.value))} autoFocus />
              </Field>
            )}
            <Field label="Nouveau code" hint={settings.parental_pin ? "4 à 8 chiffres. Vide : le code est retiré." : "4 à 8 chiffres."}>
              <input className="input" type="password" inputMode="numeric" autoComplete="off" value={next} onChange={(e) => setNext(digits(e.target.value))} autoFocus={!settings.parental_pin} />
            </Field>
            {err && <p className="source-problem" role="alert">{err}</p>}
            <div className="source-actions">
              <Button variant="ghost" onClick={() => setDialog("")}>Annuler</Button>
              <Button type="submit" variant="primary" disabled={settings.parental_pin ? cur.length < 4 : next.length < 4}>Enregistrer</Button>
            </div>
          </form>
        </Dialog>
      )}
    </Block>
  );
}

/* ------------------------------------------------------------------ enregistrements */
const REC_STATE: Record<Recording["status"], string> = {
  scheduled: "Programmé", recording: "En cours", done: "Terminé", failed: "Échec", missed: "Manqué", canceled: "Annulé", interrupted: "Interrompu",
};
const size = (b?: number) => (!b ? "" : b > 1e9 ? `${(b / 1e9).toFixed(1).replace(".", ",")} Go` : `${Math.round(b / 1e6)} Mo`);
const when = (ts: number) => new Date(ts * 1000).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function Recordings({ settings, save }: { settings: StreamSettings; save: (p: Partial<StreamSettings>) => void }) {
  const [list, setList] = useState<Recording[] | null>(null);
  const [del, setDel] = useState<Recording | null>(null);
  const load = useCallback(() => stream.recordings().then((r) => setList(r.recordings)).catch(() => setList([])), []);
  useEffect(() => {
    load();
    return events.on((ev) => {
      if (ev.type === "stream_recordings") load();
    });
  }, [load]);
  const pick = async () => {
    const r = await api.post<{ path: string | null }>("/api/system/pick-folder", { initial: settings.record_folder || settings.record_default || "" }).catch(() => null);
    if (r?.path) save({ record_folder: r.path });
  };
  const remove = async (file: boolean) => {
    if (!del) return;
    await stream.deleteRecording(del.id, file).then(load).catch(toastError);
    setDel(null);
  };
  const margins = [0, 1, 2, 3, 5, 10].map((m) => ({ value: m, label: m ? `${m} min` : "Aucune" }));
  return (
    <Block title="Enregistrements" intro="Un programme s'enregistre depuis sa fiche, dans le guide. Le flux est copié tel quel, sans conversion.">
      <Row label="Dossier" hint={settings.record_folder || settings.record_default}>
        <Button size="sm" onClick={pick}>Choisir</Button>
      </Row>
      <Row label="Marges" hint="Démarre un peu avant et finit un peu après l'heure annoncée.">
        <Choice label="Marge avant" value={settings.margin_before} options={margins} onChange={(v) => save({ margin_before: v })} />
        <Choice label="Marge après" value={settings.margin_after} options={margins} onChange={(v) => save({ margin_after: v })} />
      </Row>
      {list && list.length > 0 && (
        <ul className="recs">
          {list.map((r) => (
            <li key={r.id}>
              <span className="rec-text">
                <strong>{r.title || r.channel_name}</strong>
                <span className="muted num">{r.channel_name} · {when(r.start)} · {REC_STATE[r.status]}{r.size ? ` · ${size(r.size)}` : ""}{r.error ? ` · ${r.error}` : ""}</span>
              </span>
              {r.status === "done" && r.file && <Button size="sm" variant="light" onClick={() => stream.playRecording(r.id).catch(toastError)}><Play size={15} fill="currentColor" /> Lire</Button>}
              {(r.status === "recording" || r.status === "scheduled") && <Button size="sm" onClick={() => stream.stopRecording(r.id).then(load).catch(toastError)}><Square size={14} /> {r.status === "recording" ? "Arrêter" : "Annuler"}</Button>}
              <Button size="sm" variant="ghost" onClick={() => setDel(r)} aria-label={`Supprimer l'enregistrement ${r.title}`}><Trash2 size={15} /></Button>
            </li>
          ))}
        </ul>
      )}
      {del && (
        <Dialog title="Supprimer cet enregistrement ?" onClose={() => setDel(null)}
          actions={<>
            <Button variant="ghost" onClick={() => setDel(null)}>Annuler</Button>
            <Button onClick={() => remove(false)}>Retirer de la liste</Button>
            {del.file && <Button variant="danger" onClick={() => remove(true)}>Supprimer le fichier</Button>}
          </>}>
          <p className="muted">« {del.title || del.channel_name} ». Retirer de la liste garde le fichier sur le disque ; supprimer le fichier est définitif.</p>
        </Dialog>
      )}
    </Block>
  );
}

/* ------------------------------------------------------------------ télécommande */
export function Remote() {
  const [info, setInfo] = useState<RemoteInfo | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    stream.remote().then(setInfo).catch(() => undefined);
  }, []);
  const set = async (on: boolean, reset = false) => {
    setBusy(true);
    try {
      setInfo(await stream.setRemote(on, reset));
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };
  const qr = useMemo(() => {
    if (!info?.url) return "";
    const q = qrcode(0, "M");
    q.addData(info.url);
    q.make();
    return q.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
  }, [info?.url]);
  return (
    <Block title="Télécommande sur téléphone" intro="Pilote l'appli depuis le navigateur d'un téléphone branché au même Wi-Fi : zapping, volume, pause, recherche.">
      <Row label="Activer la télécommande" hint={info?.error || (info?.enabled ? "Scanne le code avec l'appareil photo du téléphone." : "Désactivée : rien n'est ouvert sur le réseau.")}>
        <Toggle label="Activer la télécommande" on={!!info?.enabled} onChange={(v) => !busy && set(v)} />
      </Row>
      {info?.enabled && info.url && (
        <div className="remote">
          <div className="remote-qr" dangerouslySetInnerHTML={{ __html: qr }} />
          <div className="remote-text">
            <code>{info.url.replace(/([?&](?:t|token|k)=)[^&]+/, "$1…")}</code>
            <p className="muted">Le lien contient une clé : seul un téléphone qui a scanné ce code peut piloter l'appli.</p>
            <Button size="sm" variant="ghost" onClick={() => set(true, true)}>Changer la clé</Button>
          </div>
        </div>
      )}
    </Block>
  );
}

/* ------------------------------------------------------------------ sauvegarde */
export function Backup() {
  const toast = useApp((s) => s.toast);
  const [mode, setMode] = useState<"" | "export" | "import">("");
  const [path, setPath] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const open = async (m: "export" | "import") => {
    const r = m === "export"
      ? await api.post<{ path: string | null }>("/api/system/pick-folder", {}).then((x) => (x.path ? `${x.path}\\se7en-iptv-player.s7s` : "")).catch(() => "")
      : await api.post<{ paths: string[] }>("/api/system/pick-files", { kind: "backup", multiple: false }).then((x) => x.paths?.[0] ?? "").catch(() => "");
    if (!r) return;
    setPath(r);
    setPassword("");
    setErr("");
    setMode(m);
  };
  const go = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      if (mode === "export") {
        const r = await stream.exportBackup(path, password);
        toast({ kind: "success", title: "Sauvegarde créée", body: r.path });
      } else {
        const r = await stream.importBackup(path, password);
        await afterProfileChange();
        toast({ kind: "success", title: "Sauvegarde restaurée", body: `${r.accounts} source${r.accounts > 1 ? "s" : ""} ajoutée${r.accounts > 1 ? "s" : ""}.` });
      }
      setMode("");
    } catch (x: any) {
      setErr(x?.message ?? String(x));
    } finally {
      setBusy(false);
    }
  };
  let body: ReactNode = null;
  if (mode)
    body = (
      <Dialog title={mode === "export" ? "Créer une sauvegarde" : "Restaurer une sauvegarde"} onClose={() => setMode("")}>
        <p className="muted" style={{ marginBottom: 16 }}>
          {mode === "export" ? "Sources (avec leurs identifiants), profils, favoris et historique, dans un fichier chiffré par le mot de passe de ton choix." : "Les sources déjà présentes ne sont pas ajoutées deux fois."}
        </p>
        <form className="source-form" onSubmit={go}>
          <p className="dim source-where">{path}</p>
          <Field label="Mot de passe de la sauvegarde" hint={mode === "export" ? "Au moins 6 caractères. Sans lui, la sauvegarde est illisible." : undefined}>
            <input className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
          </Field>
          {err && <p className="source-problem" role="alert">{err}</p>}
          <div className="source-actions">
            <Button variant="ghost" onClick={() => setMode("")}>Annuler</Button>
            <Button type="submit" variant="primary" busy={busy} disabled={password.length < 6}>{mode === "export" ? "Créer" : "Restaurer"}</Button>
          </div>
        </form>
      </Dialog>
    );
  return (
    <Block title="Sauvegarde" intro="Pour changer de PC ou réinstaller Windows sans tout ressaisir.">
      <Row label="Fichier de sauvegarde chiffré">
        <Button size="sm" onClick={() => open("export")}>Créer</Button>
        <Button size="sm" onClick={() => open("import")}>Restaurer</Button>
      </Row>
      {body}
    </Block>
  );
}
