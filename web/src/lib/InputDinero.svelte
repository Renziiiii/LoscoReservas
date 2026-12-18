<script lang="ts">
  /**
   * Campo de dinero en pesos enteros: prefijo "$" fijo, acepta sólo
   * dígitos y los agrupa con separador de miles es-AR mientras tipeás
   * ("85.000"). El valor vinculado sigue siendo number | null — el
   * backend guarda el número pelado y valida >= 0 (app/schemas.py);
   * acá ni siquiera se puede escribir un signo.
   */
  interface Props {
    value?: number | null;
    /** Clases extra del input (el caller define la tipografía). */
    class?: string;
  }

  let { value = $bindable(null), class: cls = "" }: Props = $props();

  function formato(n: number): string {
    return new Intl.NumberFormat("es-AR").format(n);
  }

  /** Lo que se ve. Siempre es la forma formateada del valor (o ""). */
  let texto = $state("");

  function alInput(e: Event): void {
    const crudo = (e.currentTarget as HTMLInputElement).value.replace(/\D/g, "");
    const numero = crudo === "" ? null : Number(crudo);
    value = numero;
    texto = numero != null ? formato(numero) : "";
  }

  // Valor seteado desde afuera (cargarDraft, alta limpia): resincroniza
  // el texto visible. Compara contra lo que el texto ya representa para
  // no pelear con lo que el usuario tipea.
  $effect(() => {
    const representado = texto === "" ? null : Number(texto.replace(/\D/g, ""));
    if (representado !== value) texto = value != null ? formato(value) : "";
  });
</script>

<div class="relative">
  <span
    class="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-muted"
    aria-hidden="true">$</span
  >
  <input
    class="w-full rounded border border-line-strong bg-surface text-fg py-1 pl-6 pr-2 {cls}"
    type="text"
    inputmode="numeric"
    autocomplete="off"
    placeholder="0"
    value={texto}
    oninput={alInput}
  />
</div>
