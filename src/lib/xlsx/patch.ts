// Edita un .xlsx existente sin rearmarlo: cambia valores de celdas y agrega filas,
// conservando fórmulas, formatos, hojas y todo lo que no se toca. Al abrirlo, Excel
// recalcula (fullCalcOnLoad), así las fórmulas reflejan los valores nuevos.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { columna } from './writer'

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

export type ValorCelda = string | number | null

function parse(xml: string): Document {
  return new DOMParser().parseFromString(xml, 'application/xml')
}
const ser = (d: Document) => new XMLSerializer().serializeToString(d)
const hijos = (el: Element, local: string) => Array.from(el.children).filter((c) => c.localName === local)

function resolver(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const partes = base.split('/').slice(0, -1)
  for (const s of target.split('/')) {
    if (s === '..') partes.pop()
    else if (s !== '.') partes.push(s)
  }
  return partes.join('/')
}

const relsDe = (part: string) => {
  const i = part.lastIndexOf('/')
  return `${part.slice(0, i)}/_rels/${part.slice(i + 1)}.rels`
}

/** Referencia "AB12" → [fila 1-based, columna 0-based]. */
function ref(r: string): [number, number] {
  const m = /^([A-Z]+)(\d+)$/.exec(r)!
  let col = 0
  for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64)
  return [Number(m[2]), col - 1]
}

/**
 * Desplaza las referencias relativas de una fórmula en `dFilas` filas (como al copiar
 * la celda hacia abajo). No toca texto entre comillas, nombres de función (LOG10()) ni
 * filas fijas ($5).
 */
export function desplazarFormula(f: string, dFilas: number): string {
  let out = ''
  let i = 0
  while (i < f.length) {
    if (f[i] === '"') {
      const j = f.indexOf('"', i + 1)
      const fin = j < 0 ? f.length : j + 1
      out += f.slice(i, fin)
      i = fin
      continue
    }
    const m = /^(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\d(A-Za-z_])/.exec(f.slice(i))
    const previo = out.slice(-1)
    if (m && !/[A-Za-z0-9_.]/.test(previo)) {
      const fila = m[3] ? Number(m[4]) : Number(m[4]) + dFilas
      out += `${m[1]}${m[2]}${m[3]}${fila}`
      i += m[0].length
      continue
    }
    out += f[i]
    i++
  }
  return out
}

export class HojaEditable {
  private filas = new Map<number, Element>()
  private sheetData: Element
  /** Fórmulas compartidas: índice → [texto, fila de la celda maestra]. */
  private compartidas = new Map<string, [string, number]>()
  filasAgregadas: [number, number] | null = null

  readonly doc: Document
  readonly part: string

  constructor(doc: Document, part: string) {
    this.doc = doc
    this.part = part
    this.sheetData = doc.getElementsByTagNameNS(NS, 'sheetData')[0]
    for (const row of hijos(this.sheetData, 'row')) this.filas.set(Number(row.getAttribute('r')), row)
    for (const f of Array.from(doc.getElementsByTagNameNS(NS, 'f'))) {
      const si = f.getAttribute('si')
      if (f.getAttribute('t') === 'shared' && si !== null && f.textContent && f.getAttribute('ref')) {
        const r = f.parentElement?.getAttribute('r')
        if (r) this.compartidas.set(si, [f.textContent, ref(r)[0]])
      }
    }
  }

  private celda(fila: number, col: number, crear: boolean): Element | null {
    let row = this.filas.get(fila)
    if (!row) {
      if (!crear) return null
      row = this.doc.createElementNS(NS, 'row')
      row.setAttribute('r', String(fila))
      const siguiente = [...this.filas.keys()].filter((k) => k > fila).sort((a, b) => a - b)[0]
      this.sheetData.insertBefore(row, siguiente ? this.filas.get(siguiente)! : null)
      this.filas.set(fila, row)
    }
    const r = `${columna(col)}${fila}`
    const celdas = hijos(row, 'c')
    const ya = celdas.find((c) => c.getAttribute('r') === r)
    if (ya || !crear) return ya ?? null
    const c = this.doc.createElementNS(NS, 'c')
    c.setAttribute('r', r)
    const despues = celdas.find((x) => ref(x.getAttribute('r')!)[1] > col)
    row.insertBefore(c, despues ?? null)
    row.removeAttribute('spans')
    return c
  }

  /** ¿La fila tiene alguna celda con valor o fórmula? */
  ocupada(fila: number): boolean {
    const row = this.filas.get(fila)
    return !!row && hijos(row, 'c').some((c) => hijos(c, 'v').length || hijos(c, 'is').length || hijos(c, 'f').length)
  }

  /** Escribe un valor (texto o número), conservando el formato de la celda o copiando el de arriba. */
  escribir(fila: number, col: number, valor: ValorCelda) {
    const c = this.celda(fila, col, true)!
    if (!c.getAttribute('s')) {
      const s = this.celda(fila - 1, col, false)?.getAttribute('s')
      if (s) c.setAttribute('s', s)
    }
    for (const h of Array.from(c.children)) c.removeChild(h)
    c.removeAttribute('t')
    if (valor === null || valor === '') return
    if (typeof valor === 'number') {
      const v = this.doc.createElementNS(NS, 'v')
      v.textContent = String(valor)
      c.appendChild(v)
    } else {
      c.setAttribute('t', 'inlineStr')
      const is = this.doc.createElementNS(NS, 'is')
      const t = this.doc.createElementNS(NS, 't')
      t.setAttribute('xml:space', 'preserve')
      t.textContent = valor
      is.appendChild(t)
      c.appendChild(is)
    }
  }

  /** Texto de la fórmula de una celda (resolviendo fórmulas compartidas), o null. */
  formula(fila: number, col: number): string | null {
    const f = this.celda(fila, col, false)?.getElementsByTagNameNS(NS, 'f')[0]
    if (!f) return null
    if (f.textContent && f.getAttribute('t') !== 'shared') return f.textContent
    const comp = this.compartidas.get(f.getAttribute('si') ?? '')
    if (comp) return desplazarFormula(comp[0], fila - comp[1])
    return f.textContent || null
  }

  /** Copia a `fila` las fórmulas de la fila de arriba en las columnas indicadas (como arrastrar hacia abajo). */
  copiarFormulasDeArriba(fila: number, columnas: number[]) {
    for (const col of columnas) {
      const f = this.formula(fila - 1, col)
      if (!f) continue
      const c = this.celda(fila, col, true)!
      if (!c.getAttribute('s')) {
        const s = this.celda(fila - 1, col, false)?.getAttribute('s')
        if (s) c.setAttribute('s', s)
      }
      for (const h of Array.from(c.children)) c.removeChild(h)
      c.removeAttribute('t')
      const fe = this.doc.createElementNS(NS, 'f')
      fe.textContent = desplazarFormula(f, 1)
      c.appendChild(fe)
    }
  }

  /** Columnas de una fila que tienen fórmula. */
  columnasConFormula(fila: number): number[] {
    const row = this.filas.get(fila)
    if (!row) return []
    return hijos(row, 'c')
      .filter((c) => hijos(c, 'f').length)
      .map((c) => ref(c.getAttribute('r')!)[1])
  }

  marcarAgregada(fila: number) {
    this.filasAgregadas = this.filasAgregadas ? [Math.min(this.filasAgregadas[0], fila), Math.max(this.filasAgregadas[1], fila)] : [fila, fila]
  }
}

export class LibroEditable {
  private files: Record<string, Uint8Array>
  private hojas = new Map<string, HojaEditable>()
  private partes = new Map<string, string>()

  constructor(bytes: ArrayBuffer | Uint8Array) {
    this.files = unzipSync(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))
    const wb = parse(strFromU8(this.files['xl/workbook.xml']))
    const rels = parse(strFromU8(this.files['xl/_rels/workbook.xml.rels']))
    const target = new Map(Array.from(rels.getElementsByTagName('Relationship')).map((r) => [r.getAttribute('Id'), r.getAttribute('Target') ?? '']))
    for (const s of Array.from(wb.getElementsByTagNameNS(NS, 'sheet'))) {
      const id = s.getAttributeNS(NS_REL, 'id') ?? s.getAttribute('r:id')
      const t = target.get(id)
      if (t) this.partes.set(s.getAttribute('name') ?? '', resolver('xl/workbook.xml', t))
    }
  }

  hoja(nombre: string): HojaEditable | null {
    const ya = this.hojas.get(nombre)
    if (ya) return ya
    const part = this.partes.get(nombre)
    if (!part || !this.files[part]) return null
    const h = new HojaEditable(parse(strFromU8(this.files[part])), part)
    this.hojas.set(nombre, h)
    return h
  }

  guardar(): Uint8Array {
    for (const h of this.hojas.values()) {
      if (h.filasAgregadas) this.extenderRangos(h, h.filasAgregadas)
      this.files[h.part] = strToU8(ser(h.doc))
    }
    // Excel recalcula todo al abrir: las fórmulas toman los valores nuevos.
    const wb = parse(strFromU8(this.files['xl/workbook.xml']))
    let calc = wb.getElementsByTagNameNS(NS, 'calcPr')[0]
    if (!calc) {
      calc = wb.createElementNS(NS, 'calcPr')
      const ancla = wb.getElementsByTagNameNS(NS, 'definedNames')[0] ?? wb.getElementsByTagNameNS(NS, 'sheets')[0]
      ancla.parentNode!.insertBefore(calc, ancla.nextSibling)
    }
    calc.setAttribute('fullCalcOnLoad', '1')
    this.files['xl/workbook.xml'] = strToU8(ser(wb))
    // La cadena de cálculo guardada ya no calza con las celdas: Excel la rehace.
    if (this.files['xl/calcChain.xml']) {
      delete this.files['xl/calcChain.xml']
      const relsPath = 'xl/_rels/workbook.xml.rels'
      this.files[relsPath] = strToU8(strFromU8(this.files[relsPath]).replace(/<Relationship[^>]*calcChain[^>]*\/>/g, ''))
      this.files['[Content_Types].xml'] = strToU8(strFromU8(this.files['[Content_Types].xml']).replace(/<Override[^>]*calcChain[^>]*\/>/g, ''))
    }
    return zipSync(this.files, { level: 6 })
  }

  /** Si se agregaron filas justo debajo de una tabla o filtro, los extiende para incluirlas. */
  private extenderRangos(h: HojaEditable, [desde, hasta]: [number, number]) {
    const extender = (rango: string) => {
      const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(rango)
      if (!m || Number(m[4]) < desde - 1 || Number(m[4]) >= hasta) return rango
      return `${m[1]}${m[2]}:${m[3]}${hasta}`
    }
    for (const el of [...Array.from(h.doc.getElementsByTagNameNS(NS, 'dimension')), ...Array.from(h.doc.getElementsByTagNameNS(NS, 'autoFilter'))]) {
      const r = el.getAttribute('ref')
      if (r) el.setAttribute('ref', extender(r))
    }
    // Tablas de Excel (ListObjects) de la hoja.
    const relsPath = relsDe(h.part)
    if (!this.files[relsPath]) return
    const rels = parse(strFromU8(this.files[relsPath]))
    for (const r of Array.from(rels.getElementsByTagName('Relationship'))) {
      if (!(r.getAttribute('Type') ?? '').endsWith('/table')) continue
      const path = resolver(h.part, r.getAttribute('Target') ?? '')
      if (!this.files[path]) continue
      const t = parse(strFromU8(this.files[path]))
      const tabla = t.documentElement
      const rango = tabla.getAttribute('ref')
      if (!rango) continue
      const nuevo = extender(rango)
      if (nuevo === rango) continue
      tabla.setAttribute('ref', nuevo)
      for (const af of Array.from(t.getElementsByTagNameNS(NS, 'autoFilter'))) af.setAttribute('ref', nuevo)
      this.files[path] = strToU8(ser(t))
    }
  }
}
