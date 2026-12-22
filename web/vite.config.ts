import { defineConfig } from "vite";
import { svelte, vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";

// Spike: build directo al directorio de estáticos de FastAPI.
// `base` hace que los assets apunten a /static/calendar/... tal cual los
// sirve el mount existente de app.main.
export default defineConfig({
  plugins: [tailwindcss(), svelte({ preprocess: vitePreprocess() })],
  base: "/static/calendar/",
  build: {
    outDir: "../app/static/calendar",
    emptyOutDir: true,
    assetsDir: "assets",
    // Dos entradas: dashboard (index) e iframe de Chatwoot.
    rollupOptions: {
      input: {
        main: new URL("./index.html", import.meta.url).pathname,
        iframe: new URL("./iframe.html", import.meta.url).pathname,
      },
    },
  },
  server: {
    // En dev (`npm run dev`), la API real corre en :8000 (uvicorn).
    // E2E (VITE_E2E=1, ver playwright.config.ts): SIN proxy — la suite
    // mockea la API con page.route y los fetches no mockeados deben dar
    // 404 (fallback del SPA), nunca golpear un backend real: con el
    // uvicorn del usuario arriba, un 401 real de /api/auth/me hacía que
    // el dashboard redirigiera al login y rompía 69 tests.
    proxy: process.env.VITE_E2E
      ? undefined
      : { "/api": "http://localhost:8000" },
  },
});
