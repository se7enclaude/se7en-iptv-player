import { AlertCircle, Check, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { Account, stream } from "../api/stream";
import { toastError, useApp } from "../store/app";
import { useCatalog } from "../store/catalog";
import { Bar, Button, Dialog, ago, dateLong, num } from "../ui/kit";
import { SourceForm } from "./SourceForm";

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

/** Étape 1 : la gestion des sources. Les autres réglages (tampon, lecteur, guide, TMDB) arrivent à l'étape 7. */
export function Settings() {
  const state = useCatalog((s) => s.state);
  const version = useApp((s) => s.info?.version);
  const [add, setAdd] = useState(false);
  const accounts = state?.accounts ?? [];
  return (
    <div className="page page-top page-narrow enter">
      <h1>Paramètres</h1>
      <section className="settings-block">
        <div className="settings-head">
          <div>
            <h2>Mes sources</h2>
            <p className="muted">Abonnements Xtream Codes et listes M3U. Les identifiants sont gardés par Windows, pas dans un fichier.</p>
          </div>
          <Button variant="primary" onClick={() => setAdd(true)}><Plus size={18} /> Ajouter</Button>
        </div>
        <ul className="sources">
          {accounts.map((a) => <SourceRow key={a.id} a={a} active={a.id === state?.account} only={accounts.length === 1} />)}
        </ul>
      </section>
      <p className="dim settings-foot">se7en IPTV Player {version}</p>
      {add && (
        <Dialog title="Ajouter une source" onClose={() => setAdd(false)}>
          <SourceForm onDone={() => setAdd(false)} onCancel={() => setAdd(false)} />
        </Dialog>
      )}
    </div>
  );
}
