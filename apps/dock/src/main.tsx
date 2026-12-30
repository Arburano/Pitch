import { LayoutProvider } from "@study/ui";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { I18nProvider } from "./i18n";
import { createPlatform } from "./platform";
import { DockProvider } from "./shared/dock";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root not found");
const platform = createPlatform();
createRoot(root).render(
  <StrictMode>
    <LayoutProvider>
      <I18nProvider>
        <DockProvider platform={platform}>
          <App />
        </DockProvider>
      </I18nProvider>
    </LayoutProvider>
  </StrictMode>,
);
