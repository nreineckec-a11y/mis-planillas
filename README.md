# Mis Planillas

App web instalable (PWA) para consultar desde el teléfono dos Excel personales:

- **Cuentas por cobrar**: quién te debe y a quién le debes, horas extra y horas compensatorias.
- **Descuentos**: qué descuentos hay hoy (o cualquier día), con filtros por tarjeta, zona, canal y categoría, y qué día conviene ir a un comercio.

El Excel sigue siendo la fuente de verdad: cada vez que cargas uno nuevo, la app reemplaza los datos de ese tipo.

## Privacidad

- Los Excel se leen **en el teléfono**. No hay servidor, base de datos remota ni analítica.
- Los datos quedan en IndexedDB del navegador. Al cargar un Excel se pide almacenamiento persistente.
- El sitio publicado declara una política de seguridad (`connect-src 'self'`) que impide enviar datos a otros servidores. Los tests revisan que el código no haga requests de red. La única excepción son las fotos de los locales (si el Excel trae enlaces), que se pueden desactivar en Ajustes.
- Nunca se suben Excel al repositorio: `*.xlsx` y `privado/` están en `.gitignore`. Los tests usan Excel **sintéticos** generados por `scripts/make-fixtures.mjs`.

## Instalar en el teléfono

**iPhone (Safari):** abre la URL publicada → botón Compartir → **Agregar a inicio**. Después abre la app **desde el ícono** y carga los Excel en Ajustes.

> En iPhone, Safari y la app instalada guardan datos por separado. Carga los Excel desde la app instalada. Si el Excel te llegó por WhatsApp o correo, primero guárdalo en Archivos.

**Android (Chrome):** abre la URL → menú ⋮ → **Instalar app**.

Después de la primera carga funciona sin conexión.

## Actualizar los datos

Ajustes → **Cargar Excel** → elige uno o ambos archivos. La app detecta el tipo por las hojas y encabezados (no por el nombre del archivo) y muestra cuántas filas importó y las advertencias (filas incompletas, valores no reconocidos).

## Personas: marcar pagos y agregar cobros desde la app

En **Personas**, al tocar a alguien:

- Toca ☐ en los cobros que ya te pagaron (o que pagaste) → **Marcar como pagado**. También hay "Marcar todo como pagado", y en "Ya pagados" puedes volver uno a pendiente.
- **+ Agregar cobro a …** para sumar un cobro nuevo a esa persona.

En la lista, **+ Nuevo cobro** (si escribes un nombre que no existe, se crea la persona) y **+ Persona** para agregar a alguien sin cobros.

Igual que en Trabajo, estos cambios quedan en el teléfono aparte del Excel, sobreviven a cargar uno nuevo, se descartan solos cuando el Excel ya los incluye, y el aviso morado permite copiar un resumen para anotarlos en `Personal - Detalle`.

## Trabajo: agregar turnos y marcar pagos desde la app

En **Trabajo → Horas extra** puedes:

- **Agregar un turno** (fecha, horas, recargo, detalle, estado). El recargo se sugiere según el día (sábado y domingo, 50%) y el estado según la fecha (futuro, Programado).
- **Marcar como pagados** varios turnos de una vez: toca ☐ en cada uno → **Marcar pagados** → elige la liquidación (opcional).
- Tocar un turno permite cambiar su estado; si lo agregaste en la app, también editarlo o eliminarlo.

En **Compensatorias** también puedes agregar turnos.

Ambas listas se ordenan por fecha, con un selector "Antiguas primero / Recientes primero" que se recuerda. En horas extra la fecha sale del texto de la columna Fecha ("14.05 y 15.05" se ordena por el 14 de mayo); si no se entiende, se usa el mes, y lo que no tiene ni fecha ni mes queda al final.

Estos cambios se guardan en el teléfono **aparte del Excel**, así que no se pierden al cargar un Excel nuevo. Un aviso morado indica cuántos cambios faltan por pasar al Excel, con un botón para **copiar un resumen** y anotarlos allá. Cuando cargues un Excel que ya los incluya, la app los quita sola:

- Un turno agregado se considera anotado si en el Excel hay una fila del mismo mes, con las mismas horas y el mismo recargo, y cuya Fecha contiene el día.
- Un cambio de estado se considera anotado si la fila del Excel ya tiene ese estado.
- Si editaste la fila en el Excel y la app ya no la encuentra, te avisa para que revises y deshagas el cambio.

## Descuentos: uno, varios o todos los días

En **Por día**, los chips de día se pueden combinar: toca uno o varios (por ejemplo lunes y martes), o usa **Hoy** / **Toda la semana**. Con varios días, el mismo beneficio aparece una sola vez (aunque el Excel lo tenga en una fila por día) y cada tarjeta indica en cuáles de los días elegidos aplica.

## Descuentos: categorías, subcategorías y sector

Bajo el buscador hay chips de **categoría** (🍽️ Restaurantes, 🛵 Delivery, 👕 Ropa…); al tocar una aparecen sus **subcategorías** (🍕 Pizzería, 🍣 Sushi y nikkei, 👟 Calzado…). Solo se muestran las que tienen descuento ese día, con su cantidad. En **Filtros** también están Categoría, Tipo / subcategoría y **Sector**. El buscador encuentra por comercio, comuna, sector o subcategoría ("pizza", "oriente").

Columnas opcionales que lee la app: `Tipo / subcategoría` (también acepta el nombre anterior `Tipo de restaurante`) y `Sector`. Los emojis se asignan por palabras clave (`src/lib/descuentos/emoji.ts`), así que valores nuevos reciben uno razonable (🏷️ si no calza ninguno).

La zona por defecto muestra todas las zonas menos "Regiones".

### Fotos de los locales

La app muestra una miniatura en cada descuento y la foto grande en el detalle y en "Buscar comercio". Si un descuento no tiene foto, o no carga, se muestra el emoji de su tipo. Se pueden desactivar en Ajustes → "Mostrar fotos de los locales".

Dos formas de traer fotos en la hoja `Por día`:

Para incrustarlas a partir de enlaces: `python3 scripts/incrustar-fotos.py Descuentos.xlsx` (requiere `pip install openpyxl pillow`). Descarga cada foto de la columna `Foto` de «Por día», la reduce a 360 px y la inserta en su celda; las que no puede descargar conservan el enlace. En Claude Code basta con subir el Excel y pedir "incrusta las fotos de este Excel".

1. **Recomendada: foto incrustada.** Insertar la imagen en la celda de la columna **`Foto`** de su fila (Insertar → Imagen, o `ws.add_image()` con openpyxl, anclada a esa celda). La app la lee del archivo: funciona sin conexión y no pide nada a ningún sitio. Si la misma foto se repite en varias filas, se guarda una sola vez. Conviene reducirlas a ~360 px de ancho (≈25 KB cada una).
2. **Enlace `https://`** en la columna `Foto` (texto, hipervínculo o `=IMAGEN("https://…")`), y opcionalmente una versión liviana en `Miniatura`. Ojo: muchos sitios de bancos protegen sus imágenes contra robots y en el iPhone no cargan desde otra app; por eso la opción 1 es la confiable. Las fotos por enlace que sí cargan quedan guardadas para verlas sin conexión (el sitio ve que se pidió la imagen, no los datos del Excel).

## Descuentos: editar datos desde la app

En el detalle de un descuento, **✏️ Editar datos** permite cambiar categoría, tipo/subcategoría, comercio, %, monto fijo, tope, comuna, sector, zona, canal, condiciones, vigencia, verificación y la marca de "no verificado". Se elige a qué aplica:

- **Este descuento**: ese beneficio de esa tarjeta (todas sus filas por día).
- **Todo el comercio**: todos sus descuentos, con cualquier tarjeta. Sirve para corregir una categoría de una vez y se mantiene en los Excel de los meses siguientes si el comercio vuelve a aparecer.

Las ediciones quedan en el teléfono, aparte del Excel; Ajustes → "Cambios sin pasar al Excel" las lista (con "Deshacer") y permite **exportar el Excel ya modificado**. Los registros editados no llevan etiquetas ni marcas, ni en la app ni en el Excel exportado. Al cargar un Excel que ya trae un cambio, esa edición se descarta sola.

## Favoritos, destacados, ahorro, novedades y revisión de categorías

- **Favoritos**: en el detalle de un descuento, "☆ Favorito". En Por día, el chip "⭐ Favoritos" muestra solo esos comercios.
- **Destacados**: arriba de la lista, tus favoritos con descuento en los días elegidos y "lo mejor en tus sectores" (restaurantes; los sectores se eligen en Ajustes → Preferencias).
- **Ahorro**: "💰 Usé este descuento" calcula lo ahorrado con el % y el tope (o el monto fijo). El chip "💰 Ahorro" muestra el total del mes, por tarjeta, y el detalle.
- **Novedades**: al cargar el Excel de un mes nuevo, la app lo compara con el anterior (comercio + tarjeta + día) y muestra nuevos, cambios de % y los que ya no están.
- **Revisar categorías**: lista los comercios con tipo "Por confirmar", con varias categorías o con una subcategoría que no corresponde (según las listas del prompt) y los corrige con un toque para todo el comercio (queda como edición de la app y sale en tu Excel con los cambios). "Está bien así" los saca de la lista.

## Seguimiento de cobros y conciliación de horas extra

- Personas: al copiar el cobro se anota la fecha ("Marcar cobrado hoy" si lo enviaste de otra forma). La lista muestra "cobro enviado hace N días" y "⏰ Por cobrar" filtra los que siguen sin pagar después de los días elegidos en Ajustes.
- Trabajo → Horas extra → "🧾 Conciliar con la liquidación": los turnos pagados agrupados por liquidación, con el estimado; anotas lo que realmente te pagaron y ves la diferencia.

## Copia de seguridad

Ajustes → Copia de seguridad → "Crear copia" genera un `.json` con tus Excel originales, los cambios y ediciones hechos en la app, favoritos, ahorro, cobros enviados, conciliaciones y preferencias. "Restaurar copia" reemplaza todo lo de la app por el contenido del archivo (sirve para otro teléfono). Todo sigue en el dispositivo: la copia la guardas tú (Archivos, iCloud, correo).

## Exportar a Excel

### Tu Excel con los cambios (recomendado)

Ajustes → Exportar a Excel → **"Mi Excel de cuentas/descuentos con los cambios"** (también en Ajustes → "Cambios sin pasar al Excel"). Toma la copia de tu Excel original que la app guardó al cargarlo y escribe dentro lo que cambiaste en la app, **sin tocar lo demás** (fórmulas, formatos, otras hojas):

- Cuentas: «Pagado» de los cobros marcados; estado y liquidación de las horas extra marcadas; cobros nuevos, personas nuevas (en `Personal - Resumen`), turnos de horas extra y compensatorias nuevos como filas al final de cada tabla, con las fórmulas de la fila de arriba copiadas hacia abajo (también las compartidas).
- Descuentos: las celdas editadas en «Por día» (la marca amarilla de "no verificado" y las hojas por tarjeta no se modifican).
- Excel recalcula todas las fórmulas al abrirlo. Si justo debajo de una tabla hay contenido (p. ej. una fila de totales), la app no agrega filas ahí y lo avisa.
- Si cargas ese archivo en la app, reconoce sus cambios como incluidos y los quita de la lista de cambios.

El editor está en `src/lib/xlsx/patch.ts` y la lógica en `src/lib/excelBase.ts`.

### Resumen armado por la app

Ajustes → Exportar a Excel genera, en el dispositivo:

- **Cuentas y trabajo**: hoja Resumen con totales, `Personal - Resumen`, `Personal - Detalle`, `Trabajo - Horas extra <año>` y `Trabajo - Compensatorias <año>`, con los cambios hechos en la app ya aplicados, los montos y saldos calculados, y una columna **Origen** (Excel / agregado o cambiado en la app). Horas extra y compensatorias van ordenadas por fecha.
- **Descuentos**: `Resumen` (título del mes y filas por tarjeta) y `Por día` con todas las columnas, el amarillo de "no verificado", los enlaces de foto y las ediciones hechas en la app ya aplicadas (sin marcas). Las fotos incrustadas no se exportan.

Las hojas usan los mismos nombres y encabezados que los Excel de origen, así que el archivo se puede volver a cargar en la app; si se carga el de cuentas, la app reconoce sus propios cambios como incluidos y los quita de la lista de cambios. En el teléfono se abre el menú de compartir (Guardar en Archivos, WhatsApp, correo); en el computador se descarga. El .xlsx lo arma un escritor propio (`src/lib/xlsx/writer.ts`), sin servidor.

## Apariencia

Ajustes → Apariencia: **Automático** (sigue al teléfono), **Claro** u **Oscuro**.

## Correr en local

Requiere Node 22.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # tests unitarios (genera los Excel sintéticos)
npm run build      # build de producción en dist/
npm run e2e        # prueba en Chromium a 375 px, con capturas en e2e-capturas/
```

`npm run e2e` necesita Playwright con Chromium instalado.

## Publicar (GitHub Pages)

1. Sube este repositorio a GitHub (rama `main`).
2. En el repo, ve a **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Cada push a `main` corre los tests, compila y publica en `https://<usuario>.github.io/<repo>/`.

El repositorio puede ser público porque no contiene datos. Si prefieres que sea privado, GitHub Pages pide un plan pagado; como alternativa gratuita puedes usar Cloudflare Pages (comando de build `npm run build`, carpeta `dist`).

Cuando publiques una versión nueva, la app se actualiza sola la próxima vez que la abras con conexión. En iPhone puede requerir cerrarla y volver a abrirla.

## Qué lee de cada Excel

### Cuentas por cobrar

| Hoja | Qué se usa |
|---|---|
| `Personal - Detalle` | Concepto, Persona, Dirección (`Me debe`/`Yo debo`), Monto (CLP), Pagado (`Sí`/`No`). Se ignoran Neto, clave y el bloque de resumen. |
| `Personal - Resumen` | Solo la lista de personas (columna A desde la fila 2 hasta la primera celda vacía). |
| `Trabajo - Horas extra <año>` | Parámetros (Valor hora ordinaria, Factor 25%, Factor 50%) y la tabla Mes/Fecha/Detalle/Horas/Recargo/Estado/Liquidación/Observaciones. |
| `Trabajo - Compensatorias <año>` | Fecha, Detalle, Horas trabajadas, Recargo, Horas ya tomadas, Observaciones. Si los parámetros son fórmulas, se toman de la hoja de horas extra del mismo año. |

### Descuentos

Solo la hoja `Por día` (incluidas las columnas opcionales `Tipo / subcategoría` y `Sector`). El mes del set sale del título en `Resumen!A1` (ej. "Descuentos de octubre 2026"). Si el mes no coincide con el actual, la app avisa.

Las celdas con relleno amarillo (`FFF2CC` o cualquier amarillo claro, incluso elegido desde la paleta de tema) en "Tarjetas que aplican" o "Verificación" marcan el descuento con ⚠︎.

### Reglas generales

- **No se confía en los valores cacheados de las fórmulas.** Todo se recalcula en la app: netos, montos de horas extra, horas generadas, saldos y el estado Realizada/Programada (con la fecha del teléfono).
- Los encabezados se buscan por texto, sin asumir una fila fija, y las columnas se mapean por nombre: puedes mover columnas o agregar otras.
- Las hojas con año se detectan por prefijo, así que funcionan en 2027 sin cambios.
- Las fechas se manejan como días calendario (sin hora) para evitar corrimientos con los cambios de horario de Chile.

## Si cambias la estructura del Excel

Si renombras una hoja o un encabezado, la carga mostrará qué esperaba y qué encontró. Para adaptarla:

1. Agrega el nuevo nombre a la lista de nombres aceptados de esa columna (`names` en `src/lib/cuentas/parse.ts` o `src/lib/descuentos/parse.ts`).
2. Agrega el caso a `scripts/make-fixtures.mjs` y un test.
3. `npm test` y push.

## Estructura

```
src/lib/xlsx/reader.ts       Lector .xlsx propio (fflate + XML): valores, fórmulas, rellenos, hipervínculos
src/lib/table.ts             Búsqueda de encabezados y parámetros por texto
src/lib/cuentas/             Parser y cálculos de cuentas, horas extra y compensatorias
src/lib/descuentos/          Parser, fechas específicas y filtros de descuentos
src/lib/importar.ts          Detección de tipo e importación
src/lib/storage.ts           IndexedDB
src/views/                   Pantallas (Descuentos, Personas, Trabajo, Ajustes)
scripts/make-fixtures.mjs    Excel sintéticos para tests
scripts/e2e.mjs              Prueba en navegador real
```

### Por qué un lector propio y no SheetJS

La especificación pedía SheetJS desde `cdn.sheetjs.com`. Se reemplazó por un lector mínimo (`src/lib/xlsx/reader.ts`, sobre `fflate`) por tres razones: la edición gratuita de SheetJS tiene soporte parcial de estilos y no resuelve los colores de tema con tinte (que es como Excel guarda el amarillo de la paleta); la versión de npm está desactualizada; y el CDN no estaba disponible en el entorno donde se construyó. El lector solo lee lo necesario y está cubierto por tests.
