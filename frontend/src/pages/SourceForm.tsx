import { AlertCircle, ChevronDown, Eye, EyeOff, FolderOpen } from "lucide-react";
import { useState } from "react";
import { api } from "../api/client";
import { Account, AccountForm, stream } from "../api/stream";
import { useApp } from "../store/app";
import { useCatalog } from "../store/catalog";
import { Button, Field } from "../ui/kit";

const EMPTY: AccountForm = { kind: "xtream", name: "", server: "", username: "", password: "", m3u_url: "", epg_url: "", output: "ts", user_agent: "" };

/** Add or edit a source: Xtream Codes account or M3U list. The engine checks it before saving, then imports the
 * catalogue in the background. The password goes straight to Windows' Credential Manager. */
export function SourceForm({ edit, onDone, onCancel }: { edit?: Account; onDone?: (a: Account) => void; onCancel?: () => void }) {
  const shell = useApp((s) => s.info?.shell);
  const [f, setF] = useState<AccountForm>(() => (edit ? { ...EMPTY, ...edit, password: "" } as AccountForm : EMPTY));
  const [show, setShow] = useState(false);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ message: string; hint?: string } | null>(null);
  const set = (p: Partial<AccountForm>) => {
    setF((cur) => ({ ...cur, ...p }));
    setErr(null);
  };
  const ready = f.kind === "xtream" ? !!(f.server.trim() && f.username.trim() && (f.password || edit?.has_password)) : !!f.m3u_url.trim();

  const save = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const body: Partial<AccountForm> = { ...f };
      if (edit && !f.password) delete body.password;
      const a = edit ? await stream.editAccount(edit.id, body) : (await stream.addAccount(body)).account;
      useCatalog.setState((s) => ({ sync: { ...s.sync, [a.id]: { percent: 0, label: "Connexion au serveur" } } }));
      await useCatalog.getState().load();
      onDone?.(a);
    } catch (e: any) {
      setErr({ message: e?.message ?? String(e), hint: e?.hint });
    } finally {
      setBusy(false);
    }
  };
  const pick = async () => {
    const r = await api.post<{ paths: string[] }>("/api/system/pick-files", { kind: "m3u", multiple: false }).catch(() => null);
    if (r?.paths?.[0]) set({ m3u_url: r.paths[0] });
  };

  return (
    <form className="source-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
      {!edit && (
        <div className="tabs" role="tablist" aria-label="Type de source">
          <button type="button" role="tab" className="tab" aria-selected={f.kind === "xtream"} onClick={() => set({ kind: "xtream" })}>Xtream Codes</button>
          <button type="button" role="tab" className="tab" aria-selected={f.kind === "m3u"} onClick={() => set({ kind: "m3u" })}>Liste M3U</button>
        </div>
      )}

      {f.kind === "xtream" ? (
        <>
          <Field label="Adresse du serveur" hint="Celle donnée par ton fournisseur, par exemple http://exemple.com:8080">
            <input className="input" value={f.server} onChange={(e) => set({ server: e.target.value })} placeholder="http://…" autoComplete="off" spellCheck={false} autoFocus={!edit} />
          </Field>
          <Field label="Identifiant">
            <input className="input" value={f.username} onChange={(e) => set({ username: e.target.value })} autoComplete="off" spellCheck={false} />
          </Field>
          <Field label="Mot de passe">
            <div className="input-wrap">
              <input className="input" type={show ? "text" : "password"} value={f.password} onChange={(e) => set({ password: e.target.value })}
                placeholder={edit?.has_password ? "Inchangé" : ""} autoComplete="new-password" spellCheck={false} />
              <button type="button" className="icon-btn" onClick={() => setShow(!show)} aria-label={show ? "Masquer le mot de passe" : "Afficher le mot de passe"}>
                {show ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </Field>
        </>
      ) : (
        <Field label="Lien ou fichier de la liste" hint={edit ? "Laisse l'adresse telle quelle pour la garder." : "Un lien http(s) vers ta liste .m3u ou .m3u8, ou un fichier de ton PC"}>
          <div className="input-wrap">
            <input className="input" value={f.m3u_url} onChange={(e) => set({ m3u_url: e.target.value })} placeholder="http://… ou C:\…\liste.m3u" autoComplete="off" spellCheck={false} autoFocus={!edit} />
            {shell && (
              <button type="button" className="icon-btn" onClick={pick} aria-label="Choisir un fichier">
                <FolderOpen size={18} />
              </button>
            )}
          </div>
        </Field>
      )}

      <button type="button" className="more-toggle" aria-expanded={more} onClick={() => setMore(!more)}>
        <ChevronDown size={16} /> Options (guide des programmes, nom)
      </button>
      {more && (
        <div className="source-more enter">
          <Field label="Nom affiché">
            <input className="input" value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder={f.kind === "xtream" ? "Mon abonnement" : "Ma liste M3U"} />
          </Field>
          <Field label="Guide des programmes (XMLTV)" hint={f.kind === "xtream" ? "Vide : le guide fourni par ton serveur est utilisé." : "Lien vers un fichier .xml ou .xml.gz"}>
            <input className="input" value={f.epg_url} onChange={(e) => set({ epg_url: e.target.value })} placeholder="http://…/guide.xml" autoComplete="off" spellCheck={false} />
          </Field>
        </div>
      )}

      {err && (
        <div className="form-error enter" role="alert">
          <AlertCircle size={20} />
          <div>
            <strong>{err.message}</strong>
            {err.hint && <p>{err.hint}</p>}
          </div>
        </div>
      )}

      <div className="source-actions">
        {onCancel && <Button variant="ghost" onClick={onCancel}>Annuler</Button>}
        <Button type="submit" variant="primary" size="lg" block={!onCancel} disabled={!ready} busy={busy}>
          {busy ? "Vérification…" : edit ? "Enregistrer" : "Ajouter et importer"}
        </Button>
      </div>
    </form>
  );
}
