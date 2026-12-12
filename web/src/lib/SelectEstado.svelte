<script lang="ts">
  /**
   * Selector de estado con la bullet del color de la tag (resumen-diario,
   * pedido del humano: "que Estado en el modal también tenga la bullet de
   * color de las tags").
   *
   * Un `<select>` nativo no puede: los `<option>` no admiten HTML ni color
   * por partes en ningún navegador. Por eso es un combobox propio —botón +
   * `ul[role=listbox]`— con el patrón select-only del ARIA APG: el foco
   * queda en el botón y `aria-activedescendant` marca la opción activa.
   */
  import { onMount } from "svelte";
  import { coloresEstado, nombreDeEstado } from "./reservas";

  interface Props {
    /** id del control (para tests y anclas) */
    id: string;
    /** etiqueta accesible del control */
    label: string;
    /** slug seleccionado */
    value: string;
    /** slugs disponibles, en orden */
    estados: string[];
    onchange: (slug: string) => void;
  }

  let { id, label, value, estados, onchange }: Props = $props();

  let abierto = $state(false);
  /** índex resaltado con el teclado */
  let activo = $state(0);
  let raiz = $state<HTMLDivElement | null>(null);

  function abrir(): void {
    activo = Math.max(0, estados.indexOf(value));
    abierto = true;
  }

  function cerrar(): void {
    abierto = false;
  }

  function elegir(slug: string): void {
    onchange(slug);
    cerrar();
  }

  function alTeclear(e: KeyboardEvent): void {
    if (!abierto) {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        abrir();
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      cerrar();
    } else if (e.key === "Tab") {
      cerrar();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      activo = Math.min(estados.length - 1, activo + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      activo = Math.max(0, activo - 1);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (estados[activo]) elegir(estados[activo]);
    }
  }

  // Cerrar al clickear afuera (el drawer no tiene backdrop propio abierto).
  onMount(() => {
    const alTocarFuera = (e: PointerEvent) => {
      if (abierto && raiz && !raiz.contains(e.target as Node)) cerrar();
    };
    window.addEventListener("pointerdown", alTocarFuera);
    return () => window.removeEventListener("pointerdown", alTocarFuera);
  });
</script>

<div class="relative" bind:this={raiz}>
  <button
    type="button"
    {id}
    role="combobox"
    aria-haspopup="listbox"
    aria-expanded={abierto}
    aria-controls="{id}-lista"
    aria-label={label}
    aria-activedescendant={abierto ? `${id}-op-${activo}` : undefined}
    class="flex w-full items-center gap-1.5 rounded border border-line-strong bg-surface px-2 py-1 text-left text-fg hover:bg-surface-hover"
    onclick={() => (abierto ? cerrar() : abrir())}
    onkeydown={alTeclear}
  >
    <i
      class="h-[6px] w-[6px] shrink-0 rounded-full"
      style="background: {coloresEstado(value).bg}"
      aria-hidden="true"
    ></i>
    <span class="truncate">{nombreDeEstado(value)}</span>
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      class="ml-auto h-3 w-3 shrink-0 text-faint"
      aria-hidden="true"
    ><path d="M6 9l6 6 6-6" /></svg>
  </button>

  {#if abierto}
    <ul
      id="{id}-lista"
      role="listbox"
      aria-label={label}
      class="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded border border-line bg-surface py-0.5 shadow-lg"
      tabindex="-1"
    >
      {#each estados as slug, i (slug)}
        <li
          id="{id}-op-{i}"
          role="option"
          aria-selected={slug === value}
          class="flex cursor-pointer items-center gap-1.5 px-2 py-1 text-[11px] {i === activo
            ? 'bg-surface-hover'
            : ''} {slug === value ? 'text-fg' : 'text-muted'}"
          onclick={() => elegir(slug)}
          onpointerenter={() => (activo = i)}
        >
          <i
            class="h-[6px] w-[6px] shrink-0 rounded-full"
            style="background: {coloresEstado(slug).bg}"
            aria-hidden="true"
          ></i>
          <span class="truncate">{nombreDeEstado(slug)}</span>
          {#if slug === value}
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="round"
              class="ml-auto h-3 w-3 shrink-0 text-brand"
              aria-hidden="true"
            ><path d="M20 6L9 17l-5-5" /></svg>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>
