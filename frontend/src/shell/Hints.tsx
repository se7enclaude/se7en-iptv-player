import { useEffect, useState } from "react";

/** The bottom bar of the console: the keys that act here, and whether a gamepad is plugged in. */
export function Hints() {
  const [pad, setPad] = useState(() => [...(navigator.getGamepads?.() ?? [])].some(Boolean));
  useEffect(() => {
    const check = () => setPad([...navigator.getGamepads()].some(Boolean));
    window.addEventListener("gamepadconnected", check);
    window.addEventListener("gamepaddisconnected", check);
    return () => {
      window.removeEventListener("gamepadconnected", check);
      window.removeEventListener("gamepaddisconnected", check);
    };
  }, []);
  return (
    <footer className="hints" aria-label="Touches">
      <span className="h"><span className="key round acc">A</span> Valider</span>
      <span className="h"><span className="key round">B</span> Retour</span>
      <span className="h opt sec"><span className="key">LB</span><span className="key">RB</span> Rubriques</span>
      <span className="h opt sec"><span className="key">/</span> Rechercher</span>
      <span className="grow" />
      <span className="h">{pad ? <><i className="led" /> Manette connectée</> : <><span className="key">Entrée</span><span className="key">Échap</span> Clavier</>}</span>
    </footer>
  );
}
