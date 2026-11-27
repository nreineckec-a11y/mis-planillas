// Escritor mínimo de .xlsx que corre en el navegador: valores (no fórmulas), formatos
// de número, negrita, relleno, anchos de columna, encabezado fijo y filtros.
import { strToU8, zipSync } from 'fflate'

export type Formato = 'pct' | 'clp' | 'fecha' | 'num'

export interface Estilo {
  negrita?: boolean
  formato?: Formato
  /** Relleno sólido RRGGBB. */
  relleno?: string
}

export interface CeldaW {
  v: string | number | boolean | null | undefined
  e?: Estilo
}

export interface HojaW {
  nombre: string
  filas: (CeldaW | string | number | null | undefined)[][]
  anchos?: number[]
  /** Fila de encabezados (1-based): queda fija y con filtros. */
  encabezado?: number
}

const esc = (s: string) =>
  s
    // Caracteres de control no permitidos en XML.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

export function columna(n: number): string {
  let s = ''
  for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

/** Nombre de hoja válido para Excel: sin []:*?/\ y de hasta 31 caracteres, sin repetir. */
function nombreHoja(n: string, usados: Set<string>): string {
  const base = n.replace(/[[\]:*?/\\]/g, '-').slice(0, 31) || 'Hoja'
  let nombre = base
  for (let i = 2; usados.has(nombre.toLowerCase()); i++) nombre = `${base.slice(0, 28)} ${i}`
  usados.add(nombre.toLowerCase())
  return nombre
}

const NUM_FMT: Record<Formato, number> = { pct: 9, clp: 164, fecha: 165, num: 166 }

class Estilos {
  private claves = new Map<string, number>()
  private xfs: string[] = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>']
  private fills: string[] = []

  indice(e?: Estilo): number {
    if (!e || (!e.negrita && !e.formato && !e.relleno)) return 0
    const k = `${e.negrita ? 1 : 0}|${e.formato ?? ''}|${e.relleno ?? ''}`
    const ya = this.claves.get(k)
    if (ya !== undefined) return ya
    let fillId = 0
    if (e.relleno) {
      const f = `<fill><patternFill patternType="solid"><fgColor rgb="FF${e.relleno.toUpperCase()}"/><bgColor indexed="64"/></patternFill></fill>`
      fillId = this.fills.indexOf(f)
      if (fillId < 0) fillId = this.fills.push(f) - 1
      fillId += 2
    }
    const numFmt = e.formato ? NUM_FMT[e.formato] : 0
    const xf =
      `<xf numFmtId="${numFmt}" fontId="${e.negrita ? 1 : 0}" fillId="${fillId}" borderId="0" xfId="0"` +
      `${numFmt ? ' applyNumberFormat="1"' : ''}${e.negrita ? ' applyFont="1"' : ''}${fillId ? ' applyFill="1"' : ''}/>`
    const i = this.xfs.push(xf) - 1
    this.claves.set(k, i)
    return i
  }

  xml(): string {
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<numFmts count="3"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0"/><numFmt numFmtId="165" formatCode="dd-mm-yyyy"/><numFmt numFmtId="166" formatCode="#,##0.##"/></numFmts>' +
      '<fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font></fonts>' +
      `<fills count="${2 + this.fills.length}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${this.fills.join('')}</fills>` +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>` +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '</styleSheet>'
    )
  }
}

function hojaXml(h: HojaW, estilos: Estilos): { xml: string; rango: string | null } {
  const filas = h.filas.map((fila, r) => {
    const celdas = fila
      .map((c, col) => {
        const celda: CeldaW = c !== null && typeof c === 'object' ? c : { v: c }
        const { v } = celda
        if (v === null || v === undefined || v === '') {
          const s = estilos.indice(celda.e)
          return s ? `<c r="${columna(col)}${r + 1}" s="${s}"/>` : ''
        }
        const ref = `${columna(col)}${r + 1}`
        const s = estilos.indice(celda.e)
        const sa = s ? ` s="${s}"` : ''
        if (typeof v === 'number') return Number.isFinite(v) ? `<c r="${ref}"${sa}><v>${v}</v></c>` : ''
        if (typeof v === 'boolean') return `<c r="${ref}"${sa} t="b"><v>${v ? 1 : 0}</v></c>`
        return `<c r="${ref}"${sa} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`
      })
      .join('')
    return `<row r="${r + 1}">${celdas}</row>`
  })
  const ancho = Math.max(1, ...h.filas.map((f) => f.length))
  const enc = h.encabezado
  const vista = enc
    ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${enc}" topLeftCell="A${enc + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/></sheetView></sheetViews>`
    : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>'
  const cols = h.anchos?.length
    ? `<cols>${h.anchos.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    : ''
  const rango = enc && h.filas.length >= enc ? `A${enc}:${columna(ancho - 1)}${h.filas.length}` : null
  const xml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `${vista}${cols}<sheetData>${filas.join('')}</sheetData>${rango ? `<autoFilter ref="${rango}"/>` : ''}</worksheet>`
  return { xml, rango }
}

/** Arma un .xlsx con las hojas dadas. */
export function escribirLibro(hojas: HojaW[]): Uint8Array {
  const estilos = new Estilos()
  const usados = new Set<string>()
  const files: Record<string, Uint8Array> = {}
  const sheetsXml: string[] = []
  const rels: string[] = []
  const nombres: string[] = []
  const filtros: string[] = []
  hojas.forEach((h, i) => {
    const nombre = nombreHoja(h.nombre, usados)
    nombres.push(nombre)
    const { xml, rango } = hojaXml(h, estilos)
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(xml)
    sheetsXml.push(`<sheet name="${esc(nombre)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    rels.push(`<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
    if (rango) {
      const abs = rango.replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')
      filtros.push(`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${esc(nombre.replace(/'/g, "''"))}'!${abs}</definedName>`)
    }
  })
  const n = hojas.length
  rels.push(`<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`)

  files['[Content_Types].xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
      '</Types>',
  )
  files['_rels/.rels'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>',
  )
  files['xl/workbook.xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      `<bookViews><workbookView/></bookViews><sheets>${sheetsXml.join('')}</sheets>` +
      (filtros.length ? `<definedNames>${filtros.join('')}</definedNames>` : '') +
      '</workbook>',
  )
  files['xl/_rels/workbook.xml.rels'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`,
  )
  files['xl/styles.xml'] = strToU8(estilos.xml())
  return zipSync(files, { level: 6 })
}
