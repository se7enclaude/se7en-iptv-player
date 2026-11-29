import { AlertCircle, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { Account } from "../api/stream";
import { SyncState, useCatalog } from "../store/catalog";
import { Bar, Brand, Button, Dialog } from "../ui/kit";
import { SourceForm } from "./SourceForm";

/** Decorative wall behind the first screens: empty poster shapes, no artwork (the app ships no content). */
function Wall() {
  return (
    <div className="wall" aria-hidden="true">
      <div className="wall-grid">
        {Array.from({ length: 144 }, (_, i) => (
          <i key={i} style={{ opacity: 0.35 + ((i * 37) % 60) / 100 }} />
        ))}
      </div>
    </div>
  );
}

/** First launch: no source yet. */
export function Onboarding() {
  useEffect(() => {
    // whatever page was open before (the last source was just removed): the first import ends on the home page
    if (location.hash && location.hash !== "#/home") location.hash = "/home";
  }, []);
  return (
    <div className="onb">
      <Wall />
      <header className="onb-top">
        <Brand size={30} />
      </header>
      <main className="onb-main">
        <section className="onb-pitch enter">
          <h1>Ton abonnement, en grand.</h1>
          <p>Ajoute ta source : tes chaînes, tes films et tes séries sont rangés comme sur une vraie plateforme de streaming.</p>
          <p className="onb-note">
            <ShieldCheck size={18} />
            Tes identifiants restent sur ce PC, dans le Gestionnaire d'identifiants de Windows. L'appli ne fournit aucun contenu.
          </p>
        </section>
        <section className="onb-card enter" aria-label="Ajouter une source">
          <h2>Ajouter ma source</h2>
          <SourceForm />
        </section>
      </main>
    </div>
  );
}

/** First import of a source: nothing to browse yet, so the progress takes the whole screen. */
export function Importing({ account, sync }: { account: Account; sync?: SyncState }) {
  const refresh = useCatalog((s) => s.refresh);
  const [edit, setEdit] = useState(false);
  const pct = Math.round(sync?.percent ?? 0);
  const failed = !!sync?.error;
  // not running and not failed: the app was closed during the first import, start it again
  const idle = !sync;
  return (
    <div className="onb">
      <Wall />
      <header className="onb-top">
        <Brand size={30} />
      </header>
      <main className="import enter">
        {failed ? (
          <>
            <AlertCircle size={44} className="import-alert" />
            <h1>L'import n'a pas abouti</h1>
            <p className="muted">{sync!.error!.title}</p>
            {sync!.error!.body && <p className="dim">{sync!.error!.body}</p>}
            <div className="import-actions">
              <Button variant="primary" size="lg" onClick={() => refresh(account.id)}>Réessayer</Button>
              <Button size="lg" onClick={() => setEdit(true)}>Modifier la source</Button>
            </div>
          </>
        ) : idle ? (
          <>
            <h1>Catalogue à importer</h1>
            <p className="muted">L'import de « {account.name} » n'est pas terminé.</p>
            <div className="import-actions">
              <Button variant="primary" size="lg" onClick={() => refresh(account.id)}>Lancer l'import</Button>
              <Button size="lg" onClick={() => setEdit(true)}>Modifier la source</Button>
            </div>
          </>
        ) : (
          <>
            <div className="import-pct num" aria-hidden="true">{pct}<small>%</small></div>
            <h1>Import de ton catalogue</h1>
            <p className="muted import-label" aria-live="polite">{sync?.label || "Connexion au serveur"}</p>
            <Bar value={sync?.percent ?? 0} />
            <p className="dim">{sync?.warning ?? "L'accueil s'ouvre tout seul à la fin. Les prochains lancements seront instantanés."}</p>
          </>
        )}
      </main>
      {edit && (
        <Dialog title="Modifier la source" onClose={() => setEdit(false)}>
          <SourceForm edit={account} onDone={() => setEdit(false)} onCancel={() => setEdit(false)} />
        </Dialog>
      )}
    </div>
  );
}
