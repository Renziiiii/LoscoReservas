<script lang="ts">
  /**
   * Hora en formato 24 hs, sin AM/PM.
   *
   * `<input type="time">` no permite fijar el formato: lo elige el locale
   * del navegador (con AM/PM si está en inglés) y el atributo `lang` NO lo
   * cambia — Chromium lo ignora (whatwg/html#6698). Para garantizar 24 hs
   * hay que usar un control propio: dos <select> (horas 00-23 y minutos
   * 00-59) que exponen un único binding `value` en "HH:MM", exactamente el
   * contrato que manda y espera la API (app/schemas.py: hora: time).
   *
   * Se listan los 60 minutos (no sólo :00/:30) para no redondear ni perder
   * reservas ya cargadas con otros minutos.
   */

  const HORAS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
  const MINUTOS = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0"));

  let { value = $bindable("") }: { value?: string } = $props();

  /** "21:30" / "21:30:00" / "" -> partes elegibles del selector. */
  function partir(v: string): { hh: string; mm: string } {
    const [hh = "", mm = ""] = (v ?? "").split(":");
    const min = mm.slice(0, 2);
    return {
      hh: HORAS.includes(hh) ? hh : "21",
      mm: MINUTOS.includes(min) ? min : "00",
    };
  }

  // El estado de los <select> manda mientras el usuario elige; `value`
  // manda cuando el padre lo cambia (abrir otra reserva, drag&drop).
  let partes = $state(partir(value));

  $effect(() => {
    const p = partir(value);
    if (p.hh !== partes.hh || p.mm !== partes.mm) partes = p;
  });

  function escribir() {
    value = `${partes.hh}:${partes.mm}`;
  }
</script>

<!-- Misma caja que los inputs hermanos del form (rounded border
bg-surface): los selects van sin borde propio para no duplicar recuadro. -->
<div
  class="flex items-center gap-0.5 rounded border border-line-strong bg-surface px-2 py-1 text-fg"
>
  <select
    data-hora="hh"
    aria-label="Hora (24 h)"
    bind:value={partes.hh}
    onchange={escribir}
  >
    {#each HORAS as h (h)}
      <option value={h}>{h}</option>
    {/each}
  </select>
  <span aria-hidden="true">:</span>
  <select
    data-hora="mm"
    aria-label="Minutos"
    bind:value={partes.mm}
    onchange={escribir}
  >
    {#each MINUTOS as m (m)}
      <option value={m}>{m}</option>
    {/each}
  </select>
</div>

<style>
  /* Heredan tipografía y color del form; el recuadro lo dibuja la caja y la
  flecha nativa del select queda visible (igual que el resto de los
  <select> del panel): así se lee como un desplegable, no como texto. */
  select {
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    padding: 0;
    cursor: pointer;
  }
  select:focus {
    outline: none;
  }
  div:focus-within {
    outline: 2px solid var(--brand, currentColor);
    outline-offset: -1px;
  }
</style>
