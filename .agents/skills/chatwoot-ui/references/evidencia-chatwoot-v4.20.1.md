# Evidencia — componentes reales de Chatwoot v4.20.1

Fuente: repo `chatwoot/chatwoot`, tag `v4.20.1`, rutas `app/javascript/dashboard/components-next/`
y `assets/scss/`. Cada regla del SKILL.md sale de acá. Los valores de color viven en
`assets/scss/_next-colors.scss` (vars `:root`/`.dark`) expuestos por `theme/colors.js`.

## Botones — `components-next/button/Button.vue`, `constants.js`

- Variantes: `solid | outline | faded | link | ghost` (constants.js:1); colores `blue|ruby|amber|slate|teal` (constants.js:2). md es el default (Button.vue:88).
- Base SIEMPRE `rounded-lg`, focus por `outline-1 outline`, nunca ring (Button.vue:194).
- Tamaños (regular): `xs h-6 px-2` · `sm h-8 px-3` · `md h-10 px-4` · `lg h-12 px-5`; icon-only cuadrado `p-0` (Button.vue:157-176). Tipografía: xs→`text-xs`, sm/md→`text-sm` (md suma `font-medium`), lg→`text-base` (177-182).
- Semántica de variante: solid = `bg-n-brand text-white hover:enabled:brightness-110 focus-visible:brightness-110` (102-111); faded = `bg-n-brand/10 text-n-blue-11 hover:bg-n-brand/20`; ghost = `text-<hue>-11 hover:bg-n-alpha-2`; link subraya en hover/focus.
- Destructivo = ruby: solid `bg-n-ruby-9 text-white hover:bg-n-ruby-10` o outline/faded con `text-n-ruby-11 outline-n-ruby-8` (113-121). El secundario neutro es slate solid (134-143).
- Loading: icono → `<Spinner class="!w-5 !h-5">`; label con `min-w-0 truncate`; click `active:enabled:scale-[0.97]` (xs/sm) o `[0.98]` (md/lg) (183-188, 250-262).

## Inputs — `components-next/input/Input.vue`

- Wrapper `flex flex-col min-w-0 gap-1`; label `mb-0.5 text-heading-3 text-n-slate-12` = text-sm/medium, sentence case, SIN uppercase ni tracking (107-113).
- Control: `block w-full text-sm rounded-lg bg-n-alpha-black2 outline outline-1 outline-offset-[-1px] border-none` (140). Alturas: sm `h-8 !px-3 !py-2`, md `h-10 !px-3 !py-2.5` (77-86).
- Estados: default `outline-n-weak hover:outline-n-slate-6 focus:outline-n-brand disabled:outline-n-weak`; error `outline-n-ruby-8 hover:outline-n-ruby-9` (53-60). Placeholder `text-n-slate-10`; disabled `opacity-50`.
- Mensaje bajo el campo: `text-label-small` (text-xs/440), info `text-n-slate-11`, error `text-n-ruby-9`, success `text-n-teal-10` (42-50, 146-152).
- Bloques de formulario: `flex flex-col gap-6 p-6` (Dialog.vue:152). No existe FormRow canónico en este tag; el grid multi-columna es ad-hoc (CardContent.vue:18).

## Selects y menús

- `Select.vue` nativo: `appearance-none rounded-lg border-0 outline-1 -outline-offset-1 py-2 px-3 pr-10 text-sm bg-n-surface-1`; focus `outline-n-blue-9`; chevron `size-4 text-n-slate-11` (54-60, 92-99).
- Menú canónico `DropdownBody.vue`: `text-sm bg-n-alpha-3 backdrop-blur-[100px] border rounded-xl shadow-sm py-2 px-2 grid gap-2`, borde `border-n-weak` (28-31).
- Items: `flex items-center p-2 text-sm text-n-slate-12 hover:bg-n-alpha-2 rounded-lg gap-3` (DropdownItem.vue:47-50). Filas de menú: `h-8 px-2 py-1.5 rounded-lg hover:bg-n-alpha-1 dark:hover:bg-n-alpha-2`; seleccionada `bg-n-alpha-1 dark:bg-n-solid-active`; destructiva `text-n-ruby-11` (DropdownMenu.vue:186-191). Título de sección: `px-4 mb-3 mt-1 text-xs font-medium tracking-[0.2px] text-n-slate-10` (DropdownSection.vue:17-20).
- La bullet de color por opción ES su patrón: `CardLabels.vue` usa `size-1.5 rounded-full` (88-92) y `LabelItem.vue` `w-2 h-2 rounded-sm` (31-38).

## Tabs / segmented — `tabbar/TabBar.vue`, `vertical-tabs/VerticalTabs.vue`

- Contenedor: `relative flex items-center h-8 rounded-lg bg-n-alpha-1 dark:bg-n-solid-1 w-fit`; indicador activo = pill absoluta deslizante `rounded-lg bg-n-solid-active shadow-sm h-8 outline-1 outline-n-container` (73-79).
- Item: `inline-flex items-center gap-1.5 px-4 py-1.5 text-sm rounded-lg hover:text-n-brand active:scale-[1.02]`; activo `text-n-blue-11`, inactivo `text-n-slate-10 scale-[0.98]`; divisores `w-px h-3.5 bg-n-strong` sólo alrededor del activo (82-106).
- Vertical nav: items `px-2.5 py-2 text-sm rounded-lg min-h-9`; activo `bg-n-alpha-2 text-n-slate-12 font-medium` (23-33).

## Dialogs / SidePanel

- Dialog: `w-full shadow-xl rounded-xl`, default `max-w-lg` (55-88, 140). Body `flex flex-col gap-6 p-6 bg-n-alpha-3 backdrop-blur-[100px] rounded-xl`; título `text-base font-medium text-n-slate-12`, descripción `text-sm text-n-slate-11` (152-164). Backdrop `bg-n-alpha-black1 backdrop-blur-[4px]` (201-202).
- Footer del dialog: `flex items-center justify-between w-full gap-3`; cancelar primero (`faded slate`), confirmar segundo (`blue` en edición, `ruby` en alerta), ambos `w-full` (169-192).
- SidePanel: overlay `bg-n-alpha-black1` (102); panel `fixed inset-y-3 end-3 rounded-xl shadow-lg outline outline-1 outline-n-container bg-n-solid-1`, `w-[calc(100%-1.5rem)]`, default `max-w-xl` (122, 16-20). Header `px-6 py-5 border-b border-n-weak` con cerrar `ghost slate sm icon i-lucide-x`; body `flex-1 px-6 py-5 overflow-y-auto`; footer `px-6 py-4 border-t border-n-weak` (125-159).

## Tablas / listas / filas

- Tabla: `divide-y divide-n-weak`; th `py-4 text-start text-heading-3 text-n-slate-12 capitalize`; celdas `py-3 text-body-main` con body `text-n-slate-11` (BaseTable.vue:31-37; BaseTableCell.vue:13). Vacío: `py-20 text-center` (BaseTable.vue:52).
- Fila de conversación: `flex w-full gap-3 px-3 py-4`; nombre `text-base font-medium text-n-slate-12`; timestamp `text-sm text-n-slate-10`; preview `text-sm` slate-11→12 si no leído (ConversationCard.vue:98-132).
- Badge numérico: `inline-grid h-5 min-w-5 place-items-center rounded-full bg-n-slate-4 px-1 text-xxs font-medium` (SidebarUnreadBadge.vue:22).
- Sidebar rows: `h-8 px-1.5 py-1 rounded-lg`; activa `bg-n-alpha-2 text-n-slate-12 font-medium` (SidebarGroupHeader.vue:41-50).

## Tipografía — `assets/scss/_typography.scss`

- `text-body-main` = text-sm/420, -0.28px, lh 21 (19-23); `text-heading-1` = text-lg/520; `text-heading-2` = text-base/medium; `text-heading-3` = text-sm/medium (33-51); `text-label` = text-sm/medium; `text-label-small` = text-xs/440 (60-64); `text-button` = text-sm/460; `text-button-small` = text-xs/440 (67-78).
- Pesos custom 420/440/460/520/620 (tailwind.config.js:69-75). El texto más chico del sistema es text-xs — nunca px arbitrarios de 10/11.

## Densidad / espaciado

- Escala 1/1.5/2/3/4/5/6. Controles 40px (h-10), filas de sidebar 32px (h-8), chips 24px (h-6), celdas de tabla py-3, filas de lista py-4, paneles p-6 / px-6 py-5.
- Páginas centradas (`max-w-5xl` en EmptyStateLayout.vue:29); sin token global de max-width.

## Disciplina de color y estados

- Superficies: página `--background-color`; paneles `bg-n-surface-1`; elevado `bg-n-surface-2`; fila seleccionada `bg-n-solid-active` (colors.js:233-252).
- Bordes: default `border-n-weak`, fuerte `border-n-strong`, contenedor translúcido `outline-n-container` (colors.js:267-269).
- Texto: primario slate-12, secundario slate-11, terciario slate-10, placeholder slate-10 + opacity; iconos `text-n-slate-11`.
- Chips: bg hue-2 + outline hue-4 + texto hue-11 (Label.vue:22-27); compacto `px-1.5 h-6 gap-1 rounded-md`, regular `px-2.5 h-8 gap-1.5 rounded-lg`; neutro `bg-n-label-color outline-n-label-border`.
- Hover: `brightness-110` en solid brand; `bg-n-alpha-2` en ghost/filas; `hover:outline-n-slate-6` en inputs. Presión: `active:scale-[0.97/0.98]`. Focus: outline que cambia de color a brand — NO `ring-*` (no aparece en ningún componente leído; inferido por ausencia).
- Elevación: outline + blur — menús/dialogs `bg-n-alpha-3 backdrop-blur-[100px]` + `shadow-sm/lg/xl`; paneles sobre `bg-n-solid-1` con `outline-n-container`.
- Radios: `rounded-lg` (8px) para botones/inputs/filas/tabs; `rounded-xl` (12px) para menús/dialogs/side panels; `rounded-md` para chips compactos; `rounded-full` para dots/avatars/badges.
