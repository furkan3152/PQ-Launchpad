import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter/opsz.css";
import "@fontsource/pixelify-sans/latin-600.css";
import "@fontsource/pixelify-sans/latin-700.css";
import "@fontsource/silkscreen/latin-400.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/jetbrains-mono/latin-500.css";
import "./styles/index.css";
import { isFramed } from "./lib/frame";
import { AppProvider } from "./state";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";

const root = createRoot(document.getElementById("root")!);

if (isFramed(window)) {
  // Inside another site's frame: show only a link out. No wallet, vault or buttons load here.
  root.render(
    <div className="empty" role="alert">
      <h3>Qwaddle cannot open inside another site</h3>
      <p>For your safety the app only runs in its own tab. Open it directly to keep going.</p>
      <div className="actions">
        <a className="btn primary" href={location.href} target="_blank" rel="noopener noreferrer">
          Open Qwaddle in a new tab
        </a>
      </div>
    </div>,
  );
} else {
  root.render(
    <StrictMode>
      <ErrorBoundary>
        <AppProvider>
          <App />
        </AppProvider>
      </ErrorBoundary>
    </StrictMode>,
  );
}
