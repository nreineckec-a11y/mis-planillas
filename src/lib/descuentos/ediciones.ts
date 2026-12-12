// Ediciones hechas en la app sobre los descuentos (p. ej. cambiar la categoría).
// Se guardan aparte del Excel: las de un descuento valen para ese beneficio (todas sus
// filas por día); las de un comercio, para todos sus descuentos, también en Excel de
// meses siguientes. Al cargar un Excel que ya trae el cambio, la edición se descarta sola.
import type { Descuento } from '../model'
import { norm } from '../text'
import { claveOferta } from './filtros'
import { grupoCategoria } from './parse'

export const CAMPOS_EDITABLES = [
  'comercio', 'categoria', 'tipo', 'comuna', 'sector', 'zona', 'canal',
  'pct', 'montoFijo', 'tope', 'tipoTope', 'condiciones', 'vigencia', 'verificacion', 'noVerificado',
] as const
export type CampoEditable = (typeof CAMPOS_EDITABLES)[number]
export type Valores = Partial<Pick<Descuento, CampoEditable>>

export const NOMBRE_CAMPO: Record<CampoEditable, string> = {
  comercio: 'Comercio', categoria: 'Categoría', tipo: 'Tipo / subcategoría', comuna: 'Comuna / región', sector: 'Sector', zona: 'Zona',
  canal: 'Canal', pct: '% dcto.', montoFijo: 'Monto fijo', tope: 'Tope', tipoTope: 'Tipo de tope', condiciones: 'Condiciones',
  vigencia: 'Vigencia', verificacion: 'Verificación', noVerificado: 'No verificado',
}

export interface Edicion {
  alcance: 'descuento' | 'comercio'
  /** Clave del beneficio (claveOferta) o del comercio (nombre normalizado), con los valores del Excel. */
  clave: string
  /** Para mostrar: "Comercio · Tarjeta" o "Comercio". */
  nombre: string
  valores: Valores
  cuando: string
}

export interface CambiosDescuentos {
  ediciones: Edicion[]
}

export const SIN_EDICIONES: CambiosDescuentos = { ediciones: [] }

const claveDe = (alcance: Edicion['alcance'], d: Descuento) => (alcance === 'comercio' ? norm(d.comercio) : claveOferta(d))
const aplica = (e: Edicion, d: Descuento) => e.clave === claveDe(e.alcance, d)

export function filasAfectadas(items: Descuento[], alcance: Edicion['alcance'], d: Descuento): number {
  const k = claveDe(alcance, d)
  return items.filter((x) => claveDe(alcance, x) === k).length
}

/**
 * Aplica las ediciones (primero las de comercio, después las de cada descuento, que
 * son más específicas). Las claves se calculan con los valores del Excel.
 */
export function aplicarEdiciones(items: Descuento[], c: CambiosDescuentos): Descuento[] {
  if (!c.ediciones.length) return items
  const orden = [...c.ediciones].sort((a, b) => (a.alcance === b.alcance ? 0 : a.alcance === 'comercio' ? -1 : 1))
  return items.map((d) => {
    const propias = orden.filter((e) => aplica(e, d))
    if (!propias.length) return d
    const valores: Valores = Object.assign({}, ...propias.map((e) => e.valores))
    const editados = Object.keys(valores) as CampoEditable[]
    const nuevo: Descuento = { ...d, ...valores, editados }
    if ('categoria' in valores) nuevo.categoriaGrupo = nuevo.categoria ? grupoCategoria(nuevo.categoria) : ''
    return nuevo
  })
}

/** Guarda una edición: solo los campos que difieren del Excel, combinada con la anterior del mismo alcance. */
export function editar(c: CambiosDescuentos, original: Descuento, alcance: Edicion['alcance'], valores: Valores, ahora = new Date()): CambiosDescuentos {
  const clave = claveDe(alcance, original)
  const anterior = c.ediciones.find((e) => e.alcance === alcance && e.clave === clave)
  const resto = c.ediciones.filter((e) => e !== anterior)
  // Se combina con la edición anterior del mismo alcance: corregir el tipo no borra la categoría ya corregida.
  const combinados: Valores = { ...anterior?.valores, ...valores }
  const cambios: Valores = {}
  for (const k of CAMPOS_EDITABLES) {
    if (!(k in combinados)) continue
    const v = combinados[k]
    if (v !== original[k]) (cambios as Record<string, unknown>)[k] = v
  }
  if (!Object.keys(cambios).length) return { ediciones: resto }
  const nombre = alcance === 'comercio' ? original.comercio : `${original.comercio} · ${original.tarjeta}`
  return { ediciones: [...resto, { alcance, clave, nombre, valores: cambios, cuando: ahora.toISOString() }] }
}

/** Quita las ediciones que afectan a un descuento (las suyas y las de su comercio). */
export function quitarEdiciones(c: CambiosDescuentos, original: Descuento): CambiosDescuentos {
  return { ediciones: c.ediciones.filter((e) => !aplica(e, original)) }
}

export function ediciones(c: CambiosDescuentos, original: Descuento): Edicion[] {
  return c.ediciones.filter((e) => aplica(e, original))
}

/** Al cargar un Excel: quita lo que ya trae y las ediciones de beneficios que ya no existen. */
export function reconciliarEdiciones(items: Descuento[], c: CambiosDescuentos): { cambios: CambiosDescuentos; notas: string[] } {
  let incluidas = 0
  let sinBeneficio = 0
  let sinComercio = 0
  const ediciones: Edicion[] = []
  for (const e of c.ediciones) {
    const filas = items.filter((d) => aplica(e, d))
    if (!filas.length) {
      if (e.alcance === 'descuento') {
        sinBeneficio++
        continue
      }
      sinComercio++
      ediciones.push(e)
      continue
    }
    const pendientes: Valores = {}
    for (const [k, v] of Object.entries(e.valores) as [CampoEditable, unknown][]) {
      if (filas.some((d) => d[k] !== v)) (pendientes as Record<string, unknown>)[k] = v
    }
    if (Object.keys(pendientes).length) ediciones.push({ ...e, valores: pendientes })
    else incluidas++
  }
  const notas: string[] = []
  const n = (x: number, uno: string, varios: string) => (x === 1 ? uno : varios.replace('#', String(x)))
  if (incluidas) notas.push(n(incluidas, '1 edición hecha en la app ya está en el Excel; la quité.', '# ediciones hechas en la app ya están en el Excel; las quité.'))
  if (sinBeneficio) notas.push(n(sinBeneficio, '1 edición era de un descuento que ya no está en el Excel; la quité.', '# ediciones eran de descuentos que ya no están en el Excel; las quité.'))
  if (sinComercio) notas.push(n(sinComercio, '1 edición de comercio no tiene descuentos en este Excel (se guarda por si vuelve).', '# ediciones de comercio no tienen descuentos en este Excel (se guardan por si vuelven).'))
  if (ediciones.length) notas.push(n(ediciones.length, 'Queda 1 edición de descuentos hecha en la app.', 'Quedan # ediciones de descuentos hechas en la app.'))
  return { cambios: { ediciones }, notas }
}
