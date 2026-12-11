# Iframe de reservas en Chatwoot (S4)

Muestra las reservas del contacto directamente en la vista de conversación
de Chatwoot — funciona igual para WhatsApp, Instagram y Messenger, porque
Chatwoot resuelve el canal y el contacto.

## Cómo funciona

Chatwoot **no** permite poner el teléfono en la URL del iframe. El
mecanismo oficial es **Dashboard Apps** (issue chatwoot#1587, PR #4761):

1. La URL que se configura en Chatwoot es **estática**.
2. Cuando el agente abre una conversación, Chatwoot le envía a esa página
   el contexto (contacto + conversación) como un **window event**
   (`appContext`).
3. Nuestra página escucha ese evento, saca `contact.phone_number` y pide
   los datos a la API.

Endpoints (todos autorizados por la **clave de embed**):

| Endpoint | Uso |
| --- | --- |
| `/iframe/calendario?key=K` | La página que se configura como **Dashboard App** hoy: calendario con el panel de alta/edición/baja en un overlay superpuesto (S5, sector-ubicacion) |
| `/iframe/app?key=K` | Página vieja con el formulario inline (T9/T10). Sigue servida por compatibilidad, pero ya **no** es la URL configurada en Chatwoot |
| `GET /iframe/sectores.json?key=K` | Sectores con sus ubicaciones anidadas, para los selects Sector → Ubicación |
| `GET /iframe/reservas.json?tel=...&key=K` | Datos JSON que consume esa página |
| `POST /iframe/reservas.json?key=K` | Alta de reserva desde la pestaña (misma validación que la API) |
| `PATCH /iframe/reservas/{id}.json?key=K` | Edición parcial de una reserva desde la pestaña |
| `DELETE /iframe/reservas/{id}.json?key=K` | Baja de una reserva desde la pestaña |
| `/iframe/reservas?tel=...&key=K` | Página HTML directa (debug / enlace manual) |

La pestaña permite **gestionar las reservas del contacto sin salir de
Chatwoot**: el formulario nace pre-cargado con el nombre y teléfono del
contacto de la conversación (vienen en el `appContext`), el agente completa
fecha, hora, personas y detalles, y desde cada fila puede editar o eliminar
la reserva. La interfaz **se empareja sola al tema de Chatwoot** (claro u
oscuro): la paleta oscura (slate dark + acento brand `#1f93ff`, estados
amber/teal/ruby) es el default, y la clara se activa por
`prefers-color-scheme` o — en las versiones de Chatwoot que lo envían — por
el campo `theme` del `appContext`, que tiene prioridad sobre la media query.
Chatwoot reenvía el `appContext` cuando el agente cambia de modo, así que el
iframe cambia de tema en vivo sin recargar.

Los colores de los estados de reserva son **configurables** (Ajustes > Tags):
se guardan en la tabla `estados_reserva` y los tres frentes los respetan — el
calendario Svelte (`web/src/lib/reservas.ts`), la pestaña de Chatwoot
(`/iframe/estados.json` + estilo inline en cada badge) y la página HTML
directa del iframe (server-render con el mismo estilo inline). Estados sin
color guardado caen al CSS fijo por clase; el backfill de arranque les asigna
uno de la paleta, y los estados nuevos sin color elegido reciben uno aleatorio
no usado de la paleta.

La clave viaja en la URL de la página configurada y se reutiliza para el
fetch de datos; no se hardcodea en el fuente. Sin clave configurada, todo
responde 403 (fail-closed).

## Configuración

Variables de entorno (prefijo `LOSCO_`):

```
LOSCO_IFRAME_KEY=<secreto generado>          # ej.: openssl rand -hex 24
LOSCO_IFRAME_ORIGINS=https://chat.tudominio  # origen de tu Chatwoot
```

`LOSCO_IFRAME_ORIGINS` controla el header `Content-Security-Policy:
frame-ancestors` (default `*`; restringilo al dominio de Chatwoot en
producción).

## Pasos en Chatwoot

1. Andá a **Settings → Integrations → Dashboard apps → Configure**.
2. Nombre: `Reservas Losco`. URL:
   `https://reservas.tudominio/iframe/calendario?key=<tu clave>`.
3. Guardá. Al abrir una conversación aparece una pestaña "Reservas Losco"
   con las reservas del contacto (ordenadas por fecha y hora).

## Notas

- **El payload llega como string JSON** (verificado en vivo, 2026-10): Chatwoot
  hace `postMessage` del appContext serializado; nuestra página lo parsea con
  `JSON.parse` y acepta también objeto. Además envía
  `chatwoot-dashboard-app:fetch-info` al cargar para pedir el contexto bajo
  demanda (mecanismo documentado) — cubre el caso en que Chatwoot manda el
  contexto antes de que el listener esté attachado.
- **El `appContext` incluye `theme` (`"dark"`/`"light"`)**: lo confirma el
  fuente de Chatwoot (`app/javascript/dashboard/components/widgets/DashboardApp/Frame.vue`),
  que toma el tema de la clase `dark` en `<body>` y reenvía el contexto
  cuando cambia (MutationObserver). Las versiones viejas que no lo mandan
  caen en la media query `prefers-color-scheme`.

- El match del teléfono es **por dígitos**: Chatwoot manda E.164
  (`+54911…`) y nuestras reservas guardan el formato original — ambos
  coinciden.
- El shape exacto del evento `appContext` (campos de `contact`) se
  verifica en vivo contra el Chatwoot real de LoscoServer en la tarea de
  deploy (T7); los docs oficiales muestran `contact` con
  `phone_number` entre sus atributos.
- Contacto sin teléfono en Chatwoot (típico en chats de Instagram) → el
  formulario abre igual (S11/L46): el agente anota el número que le pidió
  al cliente — requerido en el form — y al guardar la app lo escribe también
  en el contacto de Chatwoot si estaba vacío (nunca pisa uno existente,
  fail-soft). El calendario del iframe carga igualmente TODAS las reservas
  del bar sin teléfono (`/iframe/reservas.json?...&todas=1` ya no exige
  `tel`); mientras no haya teléfono conocido ninguna reserva se marca como
  "del contacto" (sin ring azul). Teléfono sin reservas → "Sin reservas
  para este contacto."
