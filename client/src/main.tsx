import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import "./chat.css";

const bootWindow = window as Window & { __skBootStage?: (text: string) => void };
bootWindow.__skBootStage?.("در حال راه‌اندازی پنل…");
createRoot(document.getElementById("root")!).render(<App />);

// Register the single app-shell worker for offline support, push and local-model cache.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  });
}
