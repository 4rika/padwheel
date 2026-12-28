import React from "react";
import ReactDOM from "react-dom/client";
import "../shared/styles.css";
import { App } from "./App";

try {
  const cachedTheme = window.localStorage.getItem("padwheel-ui-theme");
  if (cachedTheme === "dark" || cachedTheme === "light") {
    document.documentElement.dataset.theme = cachedTheme;
  }
} catch {
  // Ignore storage restrictions
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
