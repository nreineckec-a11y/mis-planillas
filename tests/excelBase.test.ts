import { describe, expect, it } from 'vitest'
import { importarLibro } from '../src/lib/importar'
import { cuentasConCambios, descuentosConCambios } from '../src/lib/excelBase'
import { desplazarFormula } from '../src/lib/xlsx/patch'
import { readWorkbook } from '../src/lib/xlsx/reader'
import { combinarHE, marcarEstado, reconciliar, SIN_CAMBIOS, type CambiosTrabajo } from '../src/lib/cuentas/cambios'
import { combinarPersonal, marcarPagado } from '../src/lib/cuentas/cambiosPersonal'
import { resumenPersonal } from '../src/lib/cuentas/calc'
import { editar, reconciliarEdiciones, SIN_EDICIONES } from '../src/lib/descuentos/ediciones'
import type { RegistroCuentas, RegistroDescuentos } from '../src/lib/model'
import { fixture } from './helpers'

describe('desplazar fórmulas al copiar hacia abajo', () => {
  it('mueve solo referencias relativas', () => {
    expect(desplazarFormula('IF(C2="Me debe",D2,-D2)', 1)).toBe('IF(C3="Me debe",D3,-D3)')
    expect(desplazarFormula('$B$1*IF(E6="25%",$B$2,$B$3)', 1)).toBe('$B$1*IF(E7="25%",$B$2,$B$3)')
    expect(desplazarFormula('LOG10(A1)+ATAN2(B1,C$1)', 2)).toBe('LOG10(A3)+ATAN2(B3,C$1)')
    expect(desplazarFormula("'Trabajo - Horas extra 2026'!B2*A5", 1)).toBe("'Trabajo - Horas extra 2026'!B3*A6")
    expect(desplazarFormula('"A1 es texto"&A1', 1)).toBe('"A1 es texto"&A2')
    expect(desplazarFormula('SUM(A:A)', 3)).toBe('SUM(A:A)')
  })
})

describe('Mi Excel de cuentas con los cambios', () => {
  const original = fixture('cuentas.xlsx')
  const reg = (importarLibro('cuentas.xlsx', original) as { registro: RegistroCuentas }).registro
  const h0 = combinarHE(reg.datos.horasExtra[0], SIN_CAMBIOS)
  let c: CambiosTrabajo = {
    ...SIN_CAMBIOS,
    he: [{ id: 't1', creado: '', anio: '2026', fecha: { y: 2026, m: 11, d: 5 }, detalle: 'Turno noche', horas: 4, recargo: 50, estado: 'No pagado', liquidacion: '', observaciones: '' }],
    comp: [{ id: 'k1', creado: '', anio: '2026', fecha: { y: 2026, m: 12, d: 20 }, detalle: 'Turno navidad', horasTrabajadas: 6, recargo: 50, horasTomadas: 0, observaciones: '' }],
    cobros: [{ id: 'c1', creado: '', persona: 'Nueva Persona', concepto: 'Almuerzo', direccion: 'me_debe', monto: 12000, pagado: false }],
    personas: ['Sin Cobros'],
  }
  c = marcarEstado(c, h0, [h0.filas.find((f) => f.detalle === 'Reunión')!.clave], 'Pagado', 'Liq. noviembre')
  const v0 = combinarPersonal(reg.datos.personal, c)
  c = marcarPagado(c, v0, [v0.items.find((i) => i.concepto === 'Computador')!.clave], true)

  const { bytes, notas } = cuentasConCambios(original, reg, c)
  const wb = readWorkbook(bytes)
  const hoja = (n: string) => wb.sheets.find((s) => s.name === n)!

  it('cambia las celdas marcadas y agrega filas con las fórmulas copiadas', () => {
    expect(notas[0]).toBe('7 cambios escritos en tu Excel.')
    const det = hoja('Personal - Detalle')
    expect(det.rows[1][5]?.v).toBe('Sí') // Computador pagado
    expect(det.rows[10].slice(0, 7).map((x) => x?.v ?? x?.f ?? null)).toEqual(['Almuerzo', 'Nueva Persona', 'Me debe', 12000, 'IF(C11="Me debe",D11,-D11)', 'No', 'B11&F11'])
    const res = hoja('Personal - Resumen')
    expect([res.rows[5][0]?.v, res.rows[6][0]?.v, res.rows[7][0]?.v]).toEqual(['Sin Cobros', 'Nueva Persona', 'No Debe Leerse'])
    const he = hoja('Trabajo - Horas extra 2026')
    expect(he.rows[6][7]?.v).toBe('Pagado')
    expect(he.rows[6][8]?.v).toBe('Liq. noviembre')
    expect(he.rows[9].slice(0, 8).map((x) => x?.v ?? x?.f ?? null)).toEqual(['Noviembre', '05.11', 'Turno noche', 4, '50%', '$B$1*IF(E10="25%",$B$2,$B$3)', 'D10*F10', 'No pagado'])
    const co = hoja('Trabajo - Compensatorias 2026')
    expect(co.rows[9][1]?.v).toBe(46376) // 20-12-2026
    expect(co.rows[9][7]?.f).toBe('E10*G10')
    expect(co.rows[9][8]?.f).toBe('IF(B10<=TODAY(),"Realizada","Programada")')
  })

  it('conserva el resto del archivo y pide recalcular al abrir', () => {
    expect(wb.sheets.map((s) => s.name)).toEqual(readWorkbook(original).sheets.map((s) => s.name))
    expect(hoja('Personal - Detalle').rows[0][8]?.v).toBe('Total') // bloque I:J intacto
  })

  it('al volver a cargarlo, la app reconoce todos sus cambios como incluidos y da los mismos totales', () => {
    const re = importarLibro('mio.xlsx', bytes)
    if (!re.ok || re.registro.tipo !== 'cuentas') throw new Error(!re.ok ? re.error : 'tipo')
    expect(reconciliar(re.registro.datos, c).cambios).toMatchObject({ he: [], comp: [], marcas: [], cobros: [], pagos: [], personas: [] })
    expect(resumenPersonal(combinarPersonal(re.registro.datos.personal, SIN_CAMBIOS)).netoPendiente).toBe(resumenPersonal(combinarPersonal(reg.datos.personal, c)).netoPendiente)
  })
})

describe('Mi Excel de descuentos con los cambios', () => {
  const original = fixture('descuentos.xlsx')
  const reg = (importarLibro('descuentos.xlsx', original) as { registro: RegistroDescuentos }).registro
  const restoran = reg.datos.items.find((d) => d.comercio === 'Restorán Uno')!
  const e = editar(SIN_EDICIONES, restoran, 'comercio', { categoria: 'Restaurante – Italiano' })
  const { bytes } = descuentosConCambios(original, reg, e)

  it('cambia las celdas editadas y conserva rellenos, enlaces y fotos', () => {
    const re = importarLibro('mio.xlsx', bytes)
    if (!re.ok || re.registro.tipo !== 'descuentos') throw new Error()
    const items = re.registro.datos.items
    expect(items.filter((d) => d.comercio === 'Restorán Uno').map((d) => d.categoria)).toEqual(Array(3).fill('Restaurante – Italiano'))
    const sinCat = (xs: typeof items) => xs.map(({ categoria, categoriaGrupo, id, ...x }) => x)
    expect(sinCat(items)).toEqual(sinCat(reg.datos.items))
    expect(Object.keys(re.registro.datos.imagenes ?? {})).toEqual(Object.keys(reg.datos.imagenes ?? {}))
    expect(reconciliarEdiciones(items, e).cambios.ediciones).toEqual([])
  })
})
