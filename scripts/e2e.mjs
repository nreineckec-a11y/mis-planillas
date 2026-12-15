// Prueba de humo en Chromium a 375 px: carga los Excel sintéticos, recorre las
// pestañas, saca capturas y verifica que no haya requests fuera del propio sitio
// y que la app funcione sin conexión.
// Uso: npm run build && npm run fixtures && node scripts/e2e.mjs [carpeta-capturas]
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const { chromium } = createRequire(import.meta.url)('playwright')
const shots = resolve(process.argv[2] ?? 'e2e-capturas')
mkdirSync(shots, { recursive: true })
const PORT = 4173
const ORIGEN = `http://localhost:${PORT}`

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true })
await new Promise((ok, fail) => {
  server.stdout.on('data', (d) => d.toString().includes(String(PORT)) && ok())
  server.on('exit', () => fail(new Error('vite preview terminó')))
  setTimeout(() => fail(new Error('timeout esperando vite preview')), 20000)
})

const errores = []
const externas = []
const browser = await chromium.launch()
try {
  for (const esquema of ['light', 'dark']) {
    const ctx = await browser.newContext({
      viewport: { width: 375, height: 812 },
      deviceScaleFactor: 2,
      colorScheme: esquema,
      locale: 'es-CL',
      timezoneId: 'America/Santiago',
      permissions: ['clipboard-read', 'clipboard-write'],
    })
    // Fecha fija dentro del mes del set sintético (martes 6 de octubre de 2026).
    await ctx.clock.setFixedTime(new Date('2026-10-06T10:00:00-03:00'))
    // Fotos de prueba: el dominio ficticio se sirve localmente (y una da 404 para probar el respaldo).
    await ctx.route('https://fotos.test/**', (route) =>
      route.request().url().includes('roto') ? route.fulfill({ status: 404 }) : route.fulfill({ path: 'public/icon-192.png', contentType: 'image/png' }),
    )
    const page = await ctx.newPage()
    page.on('request', (r) => {
      const u = r.url()
      if (!u.startsWith(ORIGEN) && !u.startsWith('data:') && !u.startsWith('https://fotos.test/')) externas.push(u)
    })
    page.on('pageerror', (e) => errores.push(`${esquema}: ${e.message}`))
    page.on('console', (m) => {
      // El 404 de la foto rota es intencional.
      if (m.type() === 'error' && !m.location().url.includes('fotos.test/roto')) errores.push(`${esquema}: ${m.text()} ${m.location().url}`)
    })
    const shot = (n) => page.screenshot({ path: join(shots, `${esquema}-${n}.png`) })

    await page.goto(ORIGEN)
    await page.getByText('Sin descuentos cargados').waitFor()
    await shot('01-vacio')

    await page.locator('input[type=file]').first().setInputFiles([
      'tests/fixtures/descuentos.xlsx',
      'tests/fixtures/cuentas.xlsx',
      'tests/fixtures/otro.xlsx',
    ])
    await page.getByText('Resultado de la carga').waitFor()
    await shot('02-resultado-carga')
    await page.getByRole('button', { name: 'Listo' }).click()

    await page.getByRole('button', { name: /^Martes 6/ }).click()
    await page.waitForTimeout(500)
    await shot('03-descuentos-hoy')
    // Sushi Test tiene un enlace roto: debe quedar el emoji, sin imagen rota.
    const imgs = await page.locator('main img').evaluateAll((xs) => xs.map((x) => x.getAttribute('src')))
    if (imgs.some((src) => src?.includes('roto'))) errores.push('se muestra una foto rota')
    // Varios días: toda la semana, luego martes + miércoles, y de vuelta a hoy.
    const cuenta = async () => Number((await page.getByText(/^\d+ descuentos?$/).innerText()).split(' ')[0])
    const soloHoy = await cuenta()
    await page.getByRole('button', { name: 'Toda la semana' }).click()
    const semana = await cuenta()
    if (!(semana > soloHoy)) errores.push(`toda la semana (${semana}) no suma más que hoy (${soloHoy})`)
    if ((await page.getByText(/^📆 /).first().innerText()) !== '📆 mar 6') errores.push('falta la etiqueta de días en las tarjetas')
    await shot('24-toda-la-semana')
    await page.getByRole('button', { name: 'Hoy', exact: true }).click()
    await page.getByRole('button', { name: /^Miércoles 7/ }).click()
    await page.getByText(/^2 días: mar 6 y mié 7/).waitFor()
    await shot('25-dos-dias')
    await page.getByRole('button', { name: 'Hoy', exact: true }).click()
    if ((await cuenta()) !== soloHoy) errores.push('volver a Hoy no restauró la lista')
    await page.getByText('Sushi Test').first().click()
    await shot('04-detalle-descuento')
    await page.getByRole('button', { name: 'Cerrar' }).last().click()
    await page.getByRole('button', { name: /^Filtros/ }).click()
    await shot('05-filtros')
    await page.getByRole('button', { name: /^Ver \d/ }).click()
    // Chips de categoría y, al elegir una, sus subcategorías.
    await page.getByRole('group', { name: 'Categoría' }).getByRole('button', { name: /Restaurante/ }).click()
    await page.getByRole('group', { name: 'Tipo' }).getByRole('button', { name: /Sushi y nikkei/ }).click()
    await page.waitForTimeout(300) // deja terminar la transición de color de los chips
    if ((await page.getByRole('group', { name: 'Tipo' }).getByRole('button', { name: /Sushi y nikkei/ }).getAttribute('aria-pressed')) !== 'true')
      errores.push('el chip de subcategoría no quedó activo')
    if ((await page.getByText(/^\d+ descuentos?$/).innerText()) !== '1 descuento') errores.push('el filtro por subcategoría no filtró')
    await shot('17-tipo-comida')
    await page.getByRole('group', { name: 'Categoría' }).getByRole('button', { name: 'Todas' }).click()
    if (await page.getByRole('group', { name: 'Tipo' }).count()) errores.push('la fila de subcategorías no se ocultó al quitar la categoría')
    await page.getByRole('button', { name: 'Buscar comercio' }).click()
    await page.getByPlaceholder(/^Comercio, comuna o tipo/).fill('italia')
    await page.getByRole('button', { name: /^Restorán Uno/ }).click()
    await shot('06-buscar-comercio')
    // Editar un descuento: cambiar la categoría de todo el comercio y exportar con la edición.
    await page.getByRole('button', { name: 'Por día' }).click()
    await page.getByText('Café Ñandú').first().click()
    await page.getByRole('button', { name: '✏️ Editar datos' }).click()
    await page.getByRole('button', { name: /^Todo Café Ñandú/ }).click()
    const categoria = page.locator('input[list="lista-categoria"]')
    await categoria.fill('Cafés – De especialidad')
    await shot('27-editar')
    await page.getByRole('button', { name: 'Guardar', exact: true }).click()
    if (!(await page.locator('[role=dialog]').getByText('Cafés – De especialidad').count())) errores.push('el detalle no muestra la edición')
    if (await page.getByText(/editado en la app/i).count()) errores.push('sigue apareciendo la etiqueta "editado en la app"')
    await page.getByRole('button', { name: 'Cerrar' }).last().click()
    if (await page.getByText(/hechas? en la app/).count()) errores.push('sigue el aviso de ediciones en Descuentos')
    await page.locator('nav').getByRole('button', { name: /Ajustes/ }).click()
    await page.getByRole('button', { name: /Descuentos · 1 edición/ }).click()
    const [desc] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.getByRole('dialog').getByRole('button', { name: '⬇︎ Mi Excel de descuentos con los cambios' }).click()])
    if (!/^descuentos_con_cambios_\d{4}-\d{2}-\d{2}\.xlsx$/.test(desc.suggestedFilename())) errores.push(`exportación con ediciones sin nombre esperado: ${desc.suggestedFilename()}`)
    await shot('28-ediciones')
    await page.getByRole('button', { name: 'Cerrar' }).last().click()
    await page.locator('nav').getByRole('button', { name: /Descuentos/ }).click()
    await page.getByRole('button', { name: 'Por día' }).click()
    if (!(await page.getByRole('group', { name: 'Categoría' }).getByRole('button', { name: /Cafés/ }).count())) errores.push('la categoría editada no aparece en los chips')

    // Favorito y ahorro.
    await page.getByText('Sushi Test').first().click()
    await page.getByRole('button', { name: '☆ Favorito' }).click()
    await page.getByRole('button', { name: '💰 Usé este descuento' }).click()
    await page.getByPlaceholder('Ej: 60000').fill('60000')
    await page.getByText('Calculado: $25.000 (llegó al tope)').waitFor()
    await page.getByRole('button', { name: 'Guardar ahorro' }).click()
    await page.getByRole('button', { name: 'Cerrar' }).last().click()
    await page.getByText('⭐ Tus favoritos').waitFor()
    await page.getByRole('button', { name: '💰 Ahorro $25.000' }).waitFor()
    await shot('29-favoritos-destacados')
    await page.getByRole('button', { name: '⭐ Favoritos' }).click()
    if ((await page.getByText(/^\d+ descuentos?$/).innerText()) !== '1 descuento') errores.push('el filtro de favoritos no filtró')
    await page.getByRole('button', { name: '⭐ Favoritos' }).click()

    // Revisar categorías: corregir el tipo "Por confirmar" de Café Ñandú con un toque.
    await page.getByRole('button', { name: /^🏷️ Revisar categorías/ }).click()
    await shot('30-revisar-categorias')
    await page.locator('[role=dialog]').getByRole('button', { name: /Cafetería/ }).first().click()
    if (await page.locator('[role=dialog]').getByText('Café Ñandú').count()) errores.push('la corrección de categoría no sacó el problema de la lista')
    await page.getByRole('button', { name: 'Cerrar' }).last().click()

    await page.locator('nav').getByRole('button', { name: /Personas/ }).click()
    await shot('07-personas')
    await page.getByText('Ana Ficticia').click()
    await page.getByRole('button', { name: 'Copiar cobro' }).click()
    await page.getByText('Copiado').waitFor()
    if (!(await page.locator('[role=dialog]').getByText('📨 Último cobro').count())) errores.push('no se anotó el cobro enviado')
    const portapapeles = await page.evaluate(() => navigator.clipboard.readText())
    if (!portapapeles.startsWith('Hola Ana Ficticia')) errores.push(`portapapeles inesperado: ${portapapeles}`)
    await shot('08-detalle-persona')
    // Marcar un cobro específico como pagado.
    await page.getByRole('checkbox', { name: 'Seleccionar Computador' }).click()
    await page.getByRole('button', { name: /Marcar 1 ítem como pagado/ }).click()
    const totalAna = await page.locator('[role=dialog]').getByText(/^Total/).locator('xpath=..').innerText()
    if (!totalAna.includes('-$20.000')) errores.push(`total de Ana tras marcar pagado: ${totalAna}`)
    await shot('21-persona-pagado')
    await page.getByRole('button', { name: 'Cerrar' }).last().click()
    // Cobro nuevo para una persona nueva.
    await page.getByRole('button', { name: '+ Nuevo cobro' }).click()
    await page.getByPlaceholder('Nombre').fill('Fernanda Prueba')
    await page.getByPlaceholder('Ej: Entradas al cine').fill('Almuerzo')
    await page.getByPlaceholder('Ej: 25000').fill('12.000')
    await shot('22-nuevo-cobro')
    await page.getByRole('button', { name: 'Agregar cobro' }).click()
    await page.getByText('Fernanda Prueba').waitFor()
    // Persona sola.
    await page.getByRole('button', { name: '+ Persona' }).click()
    await page.getByPlaceholder('Nombre').fill('Gonzalo Prueba')
    await page.getByRole('button', { name: 'Agregar persona' }).click()
    await page.getByRole('button', { name: 'Cerrar' }).last().click()
    await page.getByText('Gonzalo Prueba').waitFor()
    if (await page.getByText(/en la app/).count()) errores.push('Personas sigue mostrando avisos "en la app"')
    await shot('23-personas-cambios')

    await page.locator('nav').getByRole('button', { name: /Trabajo/ }).click()
    await shot('09-horas-extra')
    // Conciliar con la liquidación.
    await page.getByRole('button', { name: /Conciliar con la liquidación/ }).click()
    await page.getByLabel('Pagado en Liq. junio').fill('45000')
    await page.getByLabel('Pagado en Liq. junio').blur()
    await page.getByText('-$5.000').waitFor()
    await shot('31-conciliar')
    await page.getByRole('button', { name: '↓ Recientes primero' }).first().click()
    const meses = await page.locator('main section h2').allInnerTexts()
    if (meses.join(',') !== 'JUNIO,MAYO') errores.push(`orden de meses inesperado: ${meses}`)
    await shot('19-horas-recientes')
    await page.getByRole('button', { name: '↑ Antiguas primero' }).first().click()

    // Agregar un turno de horas extra.
    await page.getByRole('button', { name: '+ Agregar turno' }).click()
    await page.locator('input[type=date]').fill('2026-10-10')
    await page.getByLabel(/^Horas/).fill('3,5')
    await page.getByLabel('Detalle').fill('Turno sábado')
    await shot('13-form-turno')
    await page.getByRole('button', { name: 'Agregar turno', exact: true }).click()
    await page.getByText('Turno sábado').waitFor()

    // Marcar dos turnos como pagados de una vez.
    await page.getByRole('checkbox', { name: 'Seleccionar Reunión' }).click()
    await page.getByRole('checkbox', { name: 'Seleccionar Turno sábado' }).click()
    await shot('14-seleccion')
    await page.getByRole('button', { name: '✓ Marcar pagados' }).click()
    await page.getByRole('button', { name: 'Liq. octubre' }).click()
    await page.getByRole('button', { name: /Marcar 2 turnos como pagados/ }).click()
    await shot('15-pagados')
    const pagado = await page.locator('button[aria-pressed]').filter({ hasText: 'Pagado' }).first().innerText()
    if (!pagado.includes('$132.500')) errores.push(`total pagado inesperado: ${pagado}`)

    // Al cargar de nuevo el mismo Excel, los cambios se mantienen.
    await page.locator('nav').getByRole('button', { name: /Ajustes/ }).click()
    await page.locator('input[type=file]').first().setInputFiles(['tests/fixtures/cuentas.xlsx'])
    await page.getByText('Quedan 2 cambios de la app por pasar al Excel.').waitFor()
    await page.getByRole('button', { name: 'Listo' }).click()
    await page.locator('nav').getByRole('button', { name: /Trabajo/ }).click()
    await page.getByText('Turno sábado').waitFor()
    if (await page.getByText(/en la app/).count()) errores.push('Trabajo sigue mostrando avisos "en la app"')
    await page.locator('nav').getByRole('button', { name: /Ajustes/ }).click()
    await page.getByRole('button', { name: /Personas · 3 cambios/ }).waitFor()
    await page.getByRole('button', { name: /Trabajo · 2 cambios/ }).click()
    await shot('16-cambios-app')
    await page.getByRole('button', { name: 'Cerrar' }).last().click()
    await page.locator('nav').getByRole('button', { name: /Trabajo/ }).click()

    await page.getByRole('button', { name: 'Compensatorias' }).click()
    await shot('10-compensatorias')
    await page.locator('nav').getByRole('button', { name: /Ajustes/ }).click()
    await shot('11-ajustes')
    // Exportar a Excel: se descarga y se puede leer.
    for (const [boton, prefijo] of [['⬇︎ Cuentas y trabajo', 'Cuentas_y_trabajo_'], ['⬇︎ Descuentos', 'Descuentos_']]) {
      const [descarga] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.getByRole('button', { name: boton }).click()])
      const nombre = descarga.suggestedFilename()
      if (!nombre.startsWith(prefijo) || !nombre.endsWith('.xlsx')) errores.push(`nombre de exportación inesperado: ${nombre}`)
      const ruta = join(shots, `${esquema}-${nombre}`)
      await descarga.saveAs(ruta)
      const firma = readFileSync(ruta).subarray(0, 2).toString()
      if (firma !== 'PK') errores.push(`la exportación ${nombre} no es un .xlsx`)
    }
    await page.getByText('✓ Descargado').first().waitFor()
    // Tu Excel original con los cambios de la app escritos dentro.
    const [miExcel] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.getByRole('button', { name: '⬇︎ Mi Excel de cuentas con los cambios' }).click()])
    if (!/^cuentas_con_cambios_/.test(miExcel.suggestedFilename())) errores.push(`nombre de Mi Excel inesperado: ${miExcel.suggestedFilename()}`)
    await miExcel.saveAs(join(shots, `${esquema}-${miExcel.suggestedFilename()}`))
    await page.getByText(/cambios? escritos? en tu Excel/).waitFor()
    await shot('26-exportar')
    // Tema elegido a mano, distinto al del teléfono.
    const contrario = esquema === 'light' ? '🌙 Oscuro' : '☀️ Claro'
    await page.getByRole('button', { name: contrario }).click()
    const oscuro = await page.evaluate(() => document.documentElement.classList.contains('dark'))
    if (oscuro !== (esquema === 'light')) errores.push(`el tema ${contrario} no se aplicó`)
    await page.reload()
    if ((await page.evaluate(() => document.documentElement.classList.contains('dark'))) !== oscuro) errores.push('el tema no se recordó al recargar')
    await shot('20-tema-contrario')
    await page.getByRole('button', { name: 'Automático' }).click()
    if ((await page.evaluate(() => document.documentElement.classList.contains('dark'))) !== (esquema === 'dark')) errores.push('Automático no volvió al tema del teléfono')

    if (esquema === 'light') {
      // Persistencia y modo avión: recargar sin red debe mostrar los datos.
      await page.evaluate(() => navigator.serviceWorker.ready)
      await page.reload()
      await page.evaluate(() => navigator.serviceWorker.ready)
      await ctx.setOffline(true)
      await page.goto(`${ORIGEN}/#/personas`)
      await page.getByText('Ana Ficticia').waitFor({ timeout: 5000 })
      await shot('12-sin-conexion')
      await ctx.setOffline(false)

      // Datos guardados por una versión anterior (sin "tipo" ni versión de parser).
      const envejecer = (borrarOriginal) =>
        page.evaluate(
          (borrarOriginal) =>
            new Promise((ok, mal) => {
              const req = indexedDB.open('mis-planillas', 1)
              req.onsuccess = () => {
                const t = req.result.transaction('registros', 'readwrite')
                const st = t.objectStore('registros')
                const g = st.get('descuentos')
                g.onsuccess = () => {
                  const r = g.result
                  delete r.parser
                  r.datos.items.forEach((d) => delete d.tipo)
                  st.put(r, 'descuentos')
                  if (borrarOriginal) st.delete('archivo-descuentos')
                }
                // Cuentas guardadas por la versión anterior: su lectura no cambió, no deben pedir recarga.
                const gc = st.get('cuentas')
                gc.onsuccess = () => {
                  delete gc.result.parser
                  st.put(gc.result, 'cuentas')
                  st.delete('archivo-cuentas')
                }
                t.oncomplete = () => ok()
                t.onerror = () => mal(t.error)
              }
            }),
          borrarOriginal,
        )
      // a) Con la copia del Excel guardada: se relee solo y aparecen los tipos.
      await envejecer(false)
      await page.goto(`${ORIGEN}/#/descuentos`)
      await page.reload()
      await page.getByRole('group', { name: 'Categoría' }).waitFor({ timeout: 5000 })
      if (await page.getByText('La app se actualizó.').count()) errores.push('aviso de actualizar visible aunque se pudo releer')
      // b) Sin copia (datos de la versión anterior): aviso para cargar el Excel una vez.
      await envejecer(true)
      await page.reload()
      await page.getByText('La app se actualizó.').waitFor({ timeout: 5000 })
      await shot('18-aviso-actualizar')
      await page.locator('input[type=file]').first().setInputFiles(['tests/fixtures/descuentos.xlsx'])
      await page.getByRole('button', { name: 'Listo' }).click()
      await page.getByRole('group', { name: 'Categoría' }).waitFor({ timeout: 5000 })
      if (await page.getByText('La app se actualizó.').count()) errores.push('el aviso no desapareció tras cargar el Excel')

      // Copia de seguridad: crear, borrar los descuentos y restaurar.
      await page.goto(`${ORIGEN}/#/ajustes`)
      const [copia] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.getByRole('button', { name: '⬇︎ Crear copia' }).click()])
      const rutaCopia = join(shots, copia.suggestedFilename())
      await copia.saveAs(rutaCopia)
      const respaldo = JSON.parse(readFileSync(rutaCopia, 'utf8'))
      // Cada Excel va como archivo original o, si no hay copia del original, como datos ya leídos.
      const tipos = [...respaldo.archivos.map((a) => a.tipo), ...respaldo.registros.map((r) => r.tipo)].sort().join(',')
      if (respaldo.app !== 'mis-planillas-respaldo' || tipos !== 'cuentas,descuentos') errores.push(`la copia no trae los dos Excel: ${tipos}`)
      await page.getByRole('button', { name: 'Borrar datos' }).first().click()
      await page.getByRole('button', { name: 'Sí, borrar' }).click()
      await page.locator('input[type=file][accept^=".json"]').setInputFiles(rutaCopia)
      await page.getByRole('button', { name: 'Sí, restaurar' }).click()
      await page.waitForLoadState('load')
      await page.goto(`${ORIGEN}/#/descuentos`)
      await page.getByText('⭐ Tus favoritos').waitFor({ timeout: 10000 })
      await page.getByRole('button', { name: '💰 Ahorro $25.000' }).waitFor()
    }
    await ctx.close()
  }
} finally {
  await browser.close()
  process.kill(-server.pid)
}

console.log(`Capturas en ${shots}`)
if (externas.length) console.log('Requests externas:', externas)
if (errores.length) console.log('Errores:', errores)
if (externas.length || errores.length) process.exit(1)
console.log('OK: sin requests externas ni errores; funciona sin conexión.')
process.exit(0)
