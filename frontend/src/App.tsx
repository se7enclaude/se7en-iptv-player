import { useEffect } from "react";
import { api } from "./api/client";
import { Home, Soon } from "./pages/Home";
import { Importing, Onboarding } from "./pages/Onboarding";
import { Settings } from "./pages/Settings";
import { Header } from "./shell/Header";
import { boot, useApp } from "./store/app";
import { activeAccount, useCatalog } from "./store/catalog";
import { Brand, Button, Toasts } from "./ui/kit";

export function App() {
  const ready = useApp((s) => s.ready);
  const bootError = useApp((s) => s.bootError);
  const page = useApp((s) => s.page);
  const reduce = useApp((s) => s.settings?.general.reduce_motion);
  const loaded = useCatalog((s) => s.loaded);
  const account = useCatalog((s) => activeAccount(s.state));
  const sync = useCatalog((s) => (account ? s.sync[account.id] : undefined));

  useEffect(() => {
    boot();
  }, []);
  useEffect(() => {
    if (ready) useCatalog.getState().load().catch((e) => useApp.setState({ bootError: String(e?.message ?? e) }));
  }, [ready]);
  useEffect(() => {
    // launch time, measured where it counts: once the first real screen is on (written to the log)
    if (ready && loaded) requestAnimationFrame(() => api.post("/api/system/ready").catch(() => undefined));
  }, [ready, loaded]);
  useEffect(() => {
    document.documentElement.dataset.motion = reduce ? "reduced" : "full";
  }, [reduce]);

  return (
    <>
      {body()}
      <Toasts />
    </>
  );

  function body() {
    if (bootError)
      return (
        <div className="center-screen">
          <Brand size={34} />
          <h1>L'appli n'a pas pu démarrer</h1>
          <p className="muted">{bootError}</p>
          <Button variant="primary" onClick={() => location.reload()}>Réessayer</Button>
        </div>
      );
    // the shell is drawn at once (header + skeletons): no blank window, no jump when the data lands
    if (!ready || !loaded)
      return (
        <div className="center-screen" aria-busy="true">
          <Brand size={44} />
        </div>
      );
    if (!account) return <Onboarding />;
    // a source that never finished its first import has nothing to show yet
    if (!account.synced && page !== "settings") return <Importing account={account} sync={sync} />;
    return (
      <>
        <Header />
        <main>
          {page === "home" ? <Home /> : page === "settings" ? <Settings /> : <Soon page={page} />}
        </main>
      </>
    );
  }
}
