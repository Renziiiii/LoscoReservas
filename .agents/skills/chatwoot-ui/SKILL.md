---
name: chatwoot-ui
description: Reglas de UI de LoscoReservas alineadas a la estética de Chatwoot (v4.20.1). Cargarla SIEMPRE antes de crear o modificar cualquier interfaz del proyecto —dashboard SPA (web/src), iframe de Chatwoot o dashboard server-rendered (app/templates)—, y también para auditar, refactorizar o revisar PRs que toquen markup, estilos o componentes.
---

# Estética Chatwoot en LoscoReservas

Todo lo que se ve sale de los tokens de `web/src/tokens.css` (los mismos roles de Chatwoot:
`bg-surface`, `border-line`, `text-fg/muted/faint`, `text-brand`, `bg-ok`, `text-warning`,
`bg-danger`) via Tailwind v4. Nada de hex crudos ni clases de color ad-hoc: si falta un rol, se
agrega a tokens.css y se consume como utilidad. La fuente de verdad es Chatwoot
`chatwoot/chatwoot` tag `v4.20.1` — `components-next/` + `assets/scss/_next-colors.scss`.
Las citas file:line están en `references/evidencia-chatwoot-v4.20.1.md` de esta skill: leelo si
tenés que resolver un caso que acá no está.

## Principios (por qué son así)

1. **Superficies planas, jerarquía por peso y borde.** Nada de sombras para separar: la jerarquía
   la dan el peso del texto, el borde weak y el fondo alfa. La "elevación" de los elementos
   flotantes es outline + blur, no shadow stack.
2. **Un color institucional (brand `#2781F6`) y color sólo cuando significa algo.** Los neutros
   son la escala slate; el color aparece en estado, marca y destructivo — no en decoración.
3. **Radios por familia, no por gusto.** `rounded-lg` (8px) para controles y filas;
   `rounded-xl` (12px) para lo flotante (menús, dialogs, panels); `rounded-md` para chips
   compactos; `rounded-full` para dots, avatars y badges numéricos.
4. **Denso pero respirable.** Controles h-10 (40px), filas de navegación h-8 (32px), chips h-6,
   celdas de tabla py-3, filas de lista py-4, paneles p-6.
5. **Dark es paleta separada (escalas Radix), no inversión.** Mismas clases en ambos temas; el
   cambio lo hace `.dark` en `<html>` (variables en tokens.css).

## Reglas por componente

**Botones** — un solo vocabulario: `solid` (acción primaria, `bg-brand text-on-brand`, hover
`brightness-110`), `faded` (`bg-brand/10 text-brand-text`, hover `/20`), `ghost`
(`text-brand-text` o slate, hover `bg-surface-hover`), `link`, `outline`. Tamaños fijos:
`h-6 px-2 text-xs` (xs), `h-8 px-3 text-sm` (sm), `h-10 px-4 text-sm font-medium` (md, default),
`h-12 px-5 text-base` (lg). Icon-only = cuadrado con `p-0` y `aria-label` SIEMPRE. Destructivo =
`bg-danger text-white` (solid) o `text-danger-text outline-danger/30` (faded). Prensa:
`active:scale-[0.97]`. Loading = spinner, el texto con `truncate`.

**Inputs** — campo con wrapper `flex flex-col gap-1`; label `text-sm font-medium text-fg`
(sentence case, SIN uppercase ni tracking-wider); control `h-10 px-3 text-sm rounded-lg` con
outline de 1px y `-outline-offset-1`: reposo `outline-line-weak`, hover `outline-line-strong`,
focus `outline-brand`. Helper o error debajo: `text-xs` con `text-muted` / `text-danger`.
Errores: outline `outline-danger`. Nunca un input sin altura fija ni focus invisible.

**Selects / menús** — trigger como input (`h-10 px-3 pr-10 rounded-lg` + chevron `text-muted`).
Menú flotante: `rounded-xl bg-surface border border-line-weak py-2 px-2 shadow-lg`, filas
`h-8 px-2 text-sm rounded-lg hover:bg-surface-hover`, seleccionada `bg-surface-active`, título de
sección `text-xs font-medium text-faint`. La bullet de color por opción (`h-1.5 w-1.5
rounded-full`) es patrón nativo de Chatwoot: usala siempre que la opción tenga color (tags,
sectores, estados).

**Tabs / segmented** — contenedor `h-8 rounded-lg bg-surface-hover w-fit` con item `px-4 py-1.5
text-sm rounded-lg`; activo con fondo sólido (`bg-surface-active` o `bg-brand/10 text-brand-text`)
e inactivo `text-muted`. Nada de items con borde propio ni paddings de 1px.

**Dialogs y drawers** — overlay `bg-black/40` (dark) sin blur en drawers, con
`backdrop-blur-[4px]` en dialogs. Panel flotante: `rounded-xl shadow-lg outline outline-1
outline-line-weak` separado 12px de los bordes del viewport (`inset-y-3 end-3`, no full-bleed),
default `max-w-xl` (los de formulario angosto, `max-w-lg`). Anatomía: header `px-6 py-5
border-b border-line-weak` (título `text-base font-medium text-fg`, cerrar = botón ghost
icon-only), body `px-6 py-5 overflow-y-auto`, footer `px-6 py-4 border-t border-line-weak`
con cancelar a la izquierda (faded) y primaria a la derecha (brand; danger si es destructiva).

**Tablas / listas** — filas `divide-y divide-line-weak`; header con `py-4 text-sm font-medium
text-fg`, celdas `py-3 text-sm text-muted`, hover `bg-surface-hover`. Badge numérico: `h-5
min-w-5 rounded-full bg-surface-active text-[10px] font-medium`. Estado vacío: centrado,
título `text-2xl font-medium` + subtítulo `text-sm text-muted` + acciones.

**Tipografía** — los roles de la tabla: título de página `text-lg font-medium` (heading-1);
título de tarjeta/panel `text-base font-medium` (heading-2); label de campo y encabezado de tabla
`text-sm font-medium` (heading-3); body `text-sm` (body-main); el texto más chico del sistema es
`text-xs` (labels auxiliares, `font-medium`). `text-[10px]`/`text-[11px]`/`uppercase
tracking-wider` NO existen en su sistema: no los uses en UI nueva.

**Estados interactivos** — hover: `brightness-110` en solid brand, `bg-surface-hover` en
ghost/filas. Seleccionado: `bg-surface-active`. Presión: `active:scale-[0.97]`. Focus visible:
outline que cambia de color (→ brand), nunca `ring-*`.

## Checklist anti-regresión (lo que nuestra UI hizo mal y no debe volver a pasar)

- [ ] ¿Cero hex crudos en componentes? (todo via tokens.css / utilities de Tailwind)
- [ ] ¿Labels de campos en sentence case, `text-sm font-medium`, sin uppercase ni `text-[10px]`?
- [ ] ¿Inputs con altura fija (h-8/h-10), outline visible y focus → brand?
- [ ] ¿Botones con los tamaños/vocabulario de arriba (no `px-3 py-2` suelto)?
- [ ] ¿Menús y drawers `rounded-xl`, separados del viewport, con header/body/footer con padding
      de panel (p-6 / px-6 py-5), no `px-5 py-4` ni full-bleed?
- [ ] ¿Opciones con color llevan su bullet (`rounded-full`, 6px)?
- [ ] ¿El texto mínimo de la UI es `text-xs`?
- [ ] ¿El panel tiene su superficie `bg-surface` y la página `bg-background` (no al revés)?
- [ ] ¿`tema.spec.ts` sigue afirmando cero fondos blancos bajo `main` en modo oscuro?

## Si el caso no está cubierto

Leé `references/evidencia-chatwoot-v4.20.1.md` (citas file:line por componente) y, si el patrón
tampoco está ahí, mirá el componente correspondiente en
`https://raw.githubusercontent.com/chatwoot/chatwoot/v4.20.1/app/javascript/dashboard/components-next/<ruta>`
y actualizá las dos partes de esta skill en el mismo commit.
