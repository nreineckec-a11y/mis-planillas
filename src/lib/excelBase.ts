// "Mi Excel con los cambios": escribe los cambios hechos en la app dentro del Excel
// original (la copia que se guardó al cargarlo), conservando sus fórmulas, formatos y
// demás hojas. Las filas nuevas van al final de cada tabla, con las fórmulas de la
// fila de arriba copiadas hacia abajo.
import { COLS_COMP, COLS_HE, COLS_PERSONAL, HOJA_DETALLE, HOJA_RESUMEN } from './cuentas/parse'
import { combinarHE, fechaCorta, mesDe, type CambiosTrabajo } from './cuentas/cambios'
import { combinarPersonal } from './cuentas/cambiosPersonal'
import { COLS_DESCUENTOS, HOJA_POR_DIA } from './descuentos/parse'
import { aplicarEdiciones, type CambiosDescuentos, type CampoEditable } from './descuentos/ediciones'
import { toDayNumber } from './dates'
import type { RegistroCuentas, RegistroDescuentos } from './model'
import { findTable, isTable, sheetByName, sheetsByPrefix, type ColumnSpec, type Table } from './table'
import { norm } from './text'
import { readWorkbook, type Sheet } from './xlsx/reader'
import { LibroEditable, type HojaEditable, type ValorCelda } from './xlsx/patch'

export interface ResultadoBase {
  bytes: Uint8Array
  /** Qué se escribió y qué no se pudo. */
  notas: string[]
}

const tieneValor = (sheet: Sheet, r: number, cols: number[]) => cols.some((c) => sheet.rows[r]?.[c]?.v !== null && sheet.rows[r]?.[c]?.v !== undefined)

/** Última fila (0-based) con datos en las columnas de entrada de la tabla. */
function ultimaFilaDatos(t: Table, entradas: string[]): number {
  const cols = entradas.map((k) => t.cols[k]).filter((c) => c !== undefined)
  let ultima = t.headerRow
  for (const r of t.rowIndexes) if (tieneValor(t.sheet, r, cols)) ultima = r
  return ultima
}

/** ¿Debajo de la tabla hay texto (p. ej. una fila de totales) que se taparía al agregar filas? */
function hayAlgoDebajo(sheet: Sheet, desde: number, n: number): boolean {
  for (let r = desde; r < desde + n; r++) if (sheet.rows[r]?.some((c) => c && c.v !== null && !c.formula)) return true
  return false
}

interface FilaNueva {
  valores: Record<string, ValorCelda>
}

/**
 * Agrega filas al final de una tabla. Devuelve false si no hay espacio libre debajo.
 */
function agregarFilas(h: HojaEditable, t: Table, entradas: string[], filas: FilaNueva[]): boolean {
  if (!filas.length) return true
  const ultima = ultimaFilaDatos(t, entradas) // 0-based
  if (hayAlgoDebajo(t.sheet, ultima + 1, filas.length)) return false
  filas.forEach((f, i) => {
    const fila = ultima + 2 + i // 1-based
    const escritas = new Set<number>()
    for (const [k, v] of Object.entries(f.valores)) {
      const col = t.cols[k]
      if (col === undefined) continue
      h.escribir(fila, col, v)
      escritas.add(col)
    }
    h.copiarFormulasDeArriba(fila, h.columnasConFormula(fila - 1).filter((c) => !escritas.has(c)))
    h.marcarAgregada(fila)
  })
  return true
}

/** Recargo escrito como lo usa la mayoría de la columna: número (0,25) o texto ("25%"). */
function recargo(t: Table, valor: 25 | 50): ValorCelda {
  const col = t.cols.recargo
  let numeros = 0
  let textos = 0
  for (const r of t.rowIndexes) {
    const v = t.sheet.rows[r]?.[col]?.v
    if (typeof v === 'number') numeros++
    else if (typeof v === 'string') textos++
  }
  return numeros > textos ? valor / 100 : `${valor}%`
}

const tabla = (sheet: Sheet | undefined, specs: ColumnSpec[]) => {
  if (!sheet) return null
  const t = findTable(sheet, specs)
  return isTable(t) ? t : null
}

export function cuentasConCambios(original: ArrayBuffer | Uint8Array, r: RegistroCuentas, cambios: CambiosTrabajo): ResultadoBase {
  const wb = readWorkbook(original)
  const libro = new LibroEditable(original)
  const notas: string[] = []
  let cambiosEscritos = 0

  // ----- Personal -----
  const hojaDet = sheetsByPrefix(wb, HOJA_DETALLE)[0]
  const tDet = tabla(hojaDet, COLS_PERSONAL)
  if (tDet && r.datos.personal) {
    const h = libro.hoja(hojaDet.name)!
    const vista = combinarPersonal(r.datos.personal, cambios)
    for (const i of vista.items.filter((x) => x.origen === 'excel' && x.modificado)) {
      h.escribir(i.fila, tDet.cols.pagado, i.pagado ? 'Sí' : 'No')
      cambiosEscritos++
    }
    const nuevos = vista.items.filter((x) => x.origen === 'app')
    const ok = agregarFilas(
      h,
      tDet,
      ['concepto', 'persona', 'monto'],
      nuevos.map((i) => ({
        valores: { concepto: i.concepto, persona: i.persona, direccion: i.direccion === 'me_debe' ? 'Me debe' : 'Yo debo', monto: i.monto, pagado: i.pagado ? 'Sí' : 'No' },
      })),
    )
    if (ok) cambiosEscritos += nuevos.length
    else notas.push(`No agregué ${nuevos.length} cobro(s) nuevo(s): hay contenido justo debajo de la tabla de «${hojaDet.name}».`)

    // Personas nuevas: columna A de «Personal - Resumen», debajo de la última.
    const res = sheetByName(wb, HOJA_RESUMEN)
    const conocidas = new Set(r.datos.personal.personas.map(norm))
    const nuevas = vista.personas.filter((p) => !conocidas.has(norm(p)))
    if (res && nuevas.length) {
      const hr = libro.hoja(res.name)!
      let fila = 2
      while (res.rows[fila - 1]?.[0]?.v) fila++
      if (hayAlgoDebajo(res, fila - 1, nuevas.length)) notas.push(`No agregué ${nuevas.length} persona(s) nueva(s) a «${res.name}»: hay contenido debajo de la lista.`)
      else
        nuevas.forEach((p, i) => {
          hr.escribir(fila + i, 0, p)
          hr.copiarFormulasDeArriba(fila + i, hr.columnasConFormula(fila + i - 1).filter((c) => c !== 0))
          hr.marcarAgregada(fila + i)
          cambiosEscritos++
        })
    }
  }

  // ----- Horas extra -----
  for (const hoja of r.datos.horasExtra) {
    const t = tabla(sheetByName(wb, hoja.hoja), COLS_HE)
    if (!t) continue
    const h = libro.hoja(hoja.hoja)!
    const he = combinarHE(hoja, cambios)
    for (const f of he.filas.filter((x) => x.origen === 'excel' && x.modificado)) {
      h.escribir(f.fila, t.cols.estado, f.estado)
      if (t.cols.liquidacion !== undefined && f.liquidacion) h.escribir(f.fila, t.cols.liquidacion, f.liquidacion)
      cambiosEscritos++
    }
    const nuevos = cambios.he.filter((x) => x.anio === hoja.anio)
    const ok = agregarFilas(
      h,
      t,
      ['horas', 'detalle'],
      nuevos.map((x) => ({
        valores: {
          mes: mesDe(x.fecha),
          fecha: fechaCorta(x.fecha),
          detalle: x.detalle,
          horas: x.horas,
          recargo: recargo(t, x.recargo),
          estado: x.estado,
          liquidacion: x.liquidacion,
          observaciones: x.observaciones,
        },
      })),
    )
    if (ok) cambiosEscritos += nuevos.length
    else notas.push(`No agregué ${nuevos.length} turno(s) nuevo(s): hay contenido justo debajo de la tabla de «${hoja.hoja}».`)
  }

  // ----- Compensatorias -----
  for (const hoja of r.datos.compensatorias) {
    const t = tabla(sheetByName(wb, hoja.hoja), COLS_COMP)
    if (!t) continue
    const h = libro.hoja(hoja.hoja)!
    const nuevos = cambios.comp.filter((x) => x.anio === hoja.anio)
    const ok = agregarFilas(
      h,
      t,
      ['fecha', 'horasTrabajadas'],
      nuevos.map((x) => ({
        valores: {
          fecha: toDayNumber(x.fecha) + 25569,
          detalle: x.detalle,
          horasTrabajadas: x.horasTrabajadas,
          recargo: x.recargo ? recargo(t, x.recargo) : null,
          horasTomadas: x.horasTomadas || null,
          observaciones: x.observaciones,
        },
      })),
    )
    if (ok) cambiosEscritos += nuevos.length
    else notas.push(`No agregué ${nuevos.length} turno(s) compensatorio(s): hay contenido justo debajo de la tabla de «${hoja.hoja}».`)
  }

  notas.unshift(cambiosEscritos === 1 ? '1 cambio escrito en tu Excel.' : `${cambiosEscritos} cambios escritos en tu Excel.`)
  return { bytes: libro.guardar(), notas }
}

const CAMPO_A_COLUMNA: Partial<Record<CampoEditable, string>> = {
  comercio: 'comercio', categoria: 'categoria', tipo: 'tipo', comuna: 'comuna', sector: 'sector', zona: 'zona', canal: 'canal',
  pct: 'pct', montoFijo: 'montoFijo', tope: 'tope', tipoTope: 'tipoTope', condiciones: 'condiciones', vigencia: 'vigencia', verificacion: 'verificacion',
}

export function descuentosConCambios(original: ArrayBuffer | Uint8Array, r: RegistroDescuentos, ediciones: CambiosDescuentos): ResultadoBase {
  const wb = readWorkbook(original)
  const libro = new LibroEditable(original)
  const notas: string[] = []
  const t = tabla(sheetByName(wb, HOJA_POR_DIA), COLS_DESCUENTOS)
  let celdas = 0
  let filas = 0
  let soloMarca = 0
  if (t) {
    const h = libro.hoja(t.sheet.name)!
    for (const d of aplicarEdiciones(r.datos.items, ediciones)) {
      if (!d.editados?.length) continue
      filas++
      for (const campo of d.editados as CampoEditable[]) {
        const key = CAMPO_A_COLUMNA[campo]
        if (!key) {
          soloMarca++
          continue
        }
        const col = t.cols[key]
        if (col === undefined) continue
        h.escribir(d.fila, col, (d[campo] as ValorCelda) ?? null)
        celdas++
      }
    }
  }
  notas.push(`${celdas} celda(s) cambiada(s) en ${filas} fila(s) de «${HOJA_POR_DIA}».`)
  if (soloMarca) notas.push('El cambio de la marca "no verificado" (relleno amarillo) no se escribe en el Excel original; sí sale en la exportación de la app.')
  notas.push('Las hojas por tarjeta no se modifican (son copias de «Por día»).')
  return { bytes: libro.guardar(), notas }
}
