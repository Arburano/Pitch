import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { WidgetApp } from "./features/widget/WidgetApp";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root not found");
// Вікно-віджет на ПК (widget.rs ставить прапорець); у браузері — адреса `#/widget`.
const widget = "__PITCH_WIDGET__" in globalThis || location.hash === "#/widget";
createRoot(root).render(
  <StrictMode>
    {widget ? <WidgetApp /> : <App />}
  </StrictMode>,
);
