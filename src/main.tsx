import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { initBackgroundMode } from "./lib/backgroundMode";
import { initPerformanceAutoTune } from "./lib/performanceAutoTune";
import { ThemeProvider } from "./lib/theme-provider";
import "./index.css";

// Deteta o perfil do computador antes do primeiro render para evitar flash visual.
initPerformanceAutoTune();
// Modo de fundo (bandeja): sincroniza a preferência com o backend logo no arranque.
initBackgroundMode();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </React.StrictMode>,
);
