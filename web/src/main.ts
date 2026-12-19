import "./app.css";
import { mount } from "svelte";
import App from "./App.svelte";

// PWA: el service worker se registra sólo en build de producción (el
// dev server de Vite no tiene el bundle servido y cachearlo rompería HMR).
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("./sw.js");
  });
}

const app = mount(App, { target: document.getElementById("app")! });

export default app;
