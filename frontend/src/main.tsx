import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { startNavigation } from "./ui/nav";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/app.css";
import "./styles/home.css";
import "./styles/player.css";
import "./styles/live.css";
import "./styles/details.css";
import "./styles/search.css";
import "./styles/console.css";

// a file dropped on the window must not replace the app by the file
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => e.preventDefault());

startNavigation();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
