/*
 * Selector de hora en formato 24 hs para las páginas server-rendered.
 *
 * `<input type="time">` no permite fijar el formato: lo decide el locale del
 * navegador (con AM/PM si está en inglés) y el atributo `lang` NO lo cambia —
 * Chromium lo ignora (whatwg/html#6698). Este script reemplaza el control
 * nativo por dos <select> (horas 00-23 / minutos 00-59), que siempre se leen
 * en 24 hs.
 *
 * El input original sigue en el DOM como `type=hidden` y es el portador del
 * valor "HH:MM": es el que viaja en el POST y el que leen los scripts
 * existentes, así que ni el backend ni el resto del formulario cambian.
 *
 * Uso en el template:
 *   <input type="time" name="hora" required data-hora24
 *          class="<las clases del tema para los campos>">
 * Los dos selects heredan esas clases (si el input no tiene, heredan el
 * estilo global de `select` de la página, como en el iframe de Chatwoot).
 *
 * API: Hora24.set(input, "21:30") para rellenar por código — el panel del
 * iframe lo usa al abrir una reserva en edición.
 */
(function () {
  "use strict";

  var HORAS = [];
  for (var h = 0; h < 24; h++) HORAS.push((h < 10 ? "0" : "") + h);
  var MINUTOS = [];
  for (var m = 0; m < 60; m++) MINUTOS.push((m < 10 ? "0" : "") + m);

  /* Hora pico del bar: mismo default que el panel del SPA cuando el campo
   * llega vacío (web/src/App.svelte). */
  var POR_DEFECTO = "21:00";

  /** "21:30" / "21:30:00" / "" -> partes válidas del selector. */
  function partir(valor) {
    var partes = String(valor || "").split(":");
    var hh = partes[0];
    var mm = String(partes[1] || "").slice(0, 2);
    return {
      hh: HORAS.indexOf(hh) >= 0 ? hh : POR_DEFECTO.slice(0, 2),
      mm: MINUTOS.indexOf(mm) >= 0 ? mm : POR_DEFECTO.slice(3, 5),
    };
  }

  function crearSelect(clase, valores, etiqueta, elegido) {
    var sel = document.createElement("select");
    if (clase) sel.className = clase;
    sel.setAttribute("aria-label", etiqueta);
    /* Dentro de un flex con ancho propio: algunos temas (iframe de
     * Chatwoot) fuerzan width:100% en todo select. */
    sel.style.width = "auto";
    sel.style.flex = "0 0 auto";
    valores.forEach(function (v) {
      var op = document.createElement("option");
      op.value = v;
      op.textContent = v;
      if (v === elegido) op.selected = true;
      sel.appendChild(op);
    });
    return sel;
  }

  function mejorar(input) {
    if (input.dataset.hora24Listo) return;
    input.dataset.hora24Listo = "1";

    var clase = input.getAttribute("data-select-class") || input.className;
    var inicial = partir(input.value);

    var caja = document.createElement("span");
    caja.className = "hora24";
    caja.style.display = "inline-flex";
    caja.style.alignItems = "center";
    caja.style.gap = "0.25rem";

    var hh = crearSelect(clase, HORAS, "Hora (24 h)", inicial.hh);
    var mm = crearSelect(clase, MINUTOS, "Minutos", inicial.mm);
    var separador = document.createElement("span");
    separador.textContent = ":";
    separador.setAttribute("aria-hidden", "true");

    function escribir() {
      input.value = hh.value + ":" + mm.value;
    }
    hh.addEventListener("change", escribir);
    mm.addEventListener("change", escribir);

    caja.appendChild(hh);
    caja.appendChild(separador);
    caja.appendChild(mm);
    input.insertAdjacentElement("afterend", caja);

    /* type=hidden: un control oculto con `required` bloquea el submit
     * ("not focusable"), y el par de selects siempre entrega HH:MM. */
    input.type = "hidden";
    input.removeAttribute("required");
    input._hora24 = { hh: hh, mm: mm };

    escribir(); // normaliza el valor inicial (y pone el default si venía vacío)
  }

  function set(input, valor) {
    var par = partir(valor);
    input.value = par.hh + ":" + par.mm;
    if (input._hora24) {
      input._hora24.hh.value = par.hh;
      input._hora24.mm.value = par.mm;
    }
  }

  function get(input) {
    return input.value;
  }

  function init(raiz) {
    var inputs = (raiz || document).querySelectorAll('input[type="time"][data-hora24]');
    Array.prototype.forEach.call(inputs, mejorar);
  }

  window.Hora24 = { set: set, get: get, init: init };
  init();
})();
