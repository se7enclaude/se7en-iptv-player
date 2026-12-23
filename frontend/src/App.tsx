import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "./api/client";
import { Details } from "./pages/Details";
import { Home } from "./pages/Home";
import { Importing, Onboarding } from "./pages/Onboarding";
import { Live } from "./pages/Live";
import { MyList } from "./pages/MyList";
import { Player } from "./pages/Player";
import { SearchPage } from "./pages/Search";
import { Settings } from "./pages/Settings";
import { ProfileGate } from "./pages/SettingsMore";
import { Vod } from "./pages/Vod";
import { Header } from "./shell/Header";
import { Hints } from "./shell/Hints";
import { boot, useApp } from "./store/app";
import { activeAccount, useCatalog } from "./store/catalog";
import { usePlayer } from "./store/player";
import { Brand, Button, Toasts } from "./ui/kit";

export function App() {
  const ready = useApp((s) => s.ready);
  const bootError = useApp((s) => s.bootError);
  const page = useApp((s) => s.page);
  const reduce = useApp((s) => s.settings?.general.reduce_motion);
  const loaded = useCatalog((s) => s.loaded);
  const account = useCatalog((s) => activeAccount(s.state));
  const sync = useCatalog((s) => (account ? s.sync[account.id] : undefined));
  const watching = usePlayer((s) => !!s.target);
  const profiles = useCatalog((s) => s.state?.profiles.length ?? 0);
  // decided once, when the app opens: a profile added later in the settings does not bring the question back
  const [picked, setPicked] = useState<boolean | null>(null);
  useEffect(() => {
    if (loaded && picked === null) setPicked(profiles <= 1);
  }, [loaded, picked, profiles]);
  // the page under the player is put away while it plays (the picture shows through): give its place back after
  const scroll = useRef(0);
  useLayoutEffect(() => {
    if (watching) scroll.current = window.scrollY;
    else window.scrollTo(0, scroll.current);
  }, [watching]);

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
      <div className="ambient" aria-hidden="true" />
      {body()}
      {ready && <Hints />}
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
    // several profiles: « Qui regarde ? » first, at every launch
    if (picked === false) return <ProfileGate onPicked={() => setPicked(true)} />;
    // a source that never finished its first import has nothing to show yet
    if (!account.synced && page !== "settings") return <Importing account={account} sync={sync} />;
    return (
      <>
        <div className="shell">
          <Header />
          <main>
            {page === "home" ? <Home /> : page === "live" ? <Live /> : page === "movies" ? <Vod kind="movie" /> : page === "series" ? <Vod kind="series" />
              : page === "mylist" ? <MyList /> : page === "search" ? <SearchPage /> : <Settings />}
          </main>
        </div>
        <Details />
        {watching && <Player />}
      </>
    );
  }
}
