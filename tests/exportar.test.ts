import { describe, expect, it } from 'vitest'
import { importarLibro } from '../src/lib/importar'
import { exportarCuentas, exportarDescuentos } from '../src/lib/exportar'
import { reconciliar, SIN_CAMBIOS, combinarHE, marcarEstado, type CambiosTrabajo } from '../src/lib/cuentas/cambios'
import { combinarPersonal, marcarPagado } from '../src/lib/cuentas/cambiosPersonal'
import { resumenPersonal, totalesHE, calcularComp, totalesComp } from '../src/lib/cuentas/calc'
import { columna, escribirLibro } from '../src/lib/xlsx/writer'
import { readWorkbook } from '../src/lib/xlsx/reader'
import type { RegistroCuentas, RegistroDescuentos } from '../src/lib/model'
import { fixture } from './helpers'

const ahora = new Date('2026-11-27T12:00:00-03:00')
const cuentas = (importarLibro('cuentas.xlsx', fixture('cuentas.xlsx')) as { registro: RegistroCuentas }).registro
const descuentos = (importarLibro('descuentos.xlsx', fixture('descuentos.xlsx')) as { registro: RegistroDescuentos }).registro

describe('escritor xlsx', () => {
  it('columnas y valores básicos legibles por el lector', () => {
    expect([0, 25, 26, 27, 701].map(columna)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ'])
    const wb = readWorkbook(
      escribirLibro([
        { nombre: 'Prueba: [rara]?', encabezado: 1, filas: [[{ v: 'Nombre', e: { negrita: true } }, 'Monto'], ['Ñandú & <Cía>', { v: 1500, e: { formato: 'clp' } }], [{ v: 'x', e: { relleno: 'FFF2CC' } }, true]] },
      ]),
    )
    expect(wb.sheets[0].name).toBe('Prueba- -rara--')
    expect(wb.sheets[0].rows[1][0]?.v).toBe('Ñandú & <Cía>')
    expect(wb.sheets[0].rows[1][1]?.v).toBe(1500)
    expect(wb.sheets[0].rows[2][0]?.fill).toBe('FFF2CC')
    expect(wb.sheets[0].rows[2][1]?.v).toBe(true)
  })
})

describe('exportar cuentas', () => {
  // Cambios: un turno nuevo, una marca de pago en horas extra, un cobro nuevo y un pago marcado.
  const h0 = combinarHE(cuentas.datos.horasExtra[0], SIN_CAMBIOS)
  let c: CambiosTrabajo = {
    ...SIN_CAMBIOS,
    he: [{ id: 't1', creado: '', anio: '2026', fecha: { y: 2026, m: 11, d: 5 }, detalle: 'Turno noche', horas: 4, recargo: 50, estado: 'No pagado', liquidacion: '', observaciones: '' }],
    cobros: [{ id: 'c1', creado: '', persona: 'Nueva Persona', concepto: 'Almuerzo', direccion: 'me_debe', monto: 12000, pagado: false }],
    personas: ['Sin Cobros'],
  }
  c = marcarEstado(c, h0, [h0.filas.find((f) => f.detalle === 'Reunión')!.clave], 'Pagado', 'Liq. noviembre')
  const v0 = combinarPersonal(cuentas.datos.personal, c)
  c = marcarPagado(c, v0, [v0.items.find((i) => i.concepto === 'Computador')!.clave], true)

  const bytes = exportarCuentas(cuentas, c, ahora)
  const re = importarLibro('export.xlsx', bytes, ahora)

  it('el archivo exportado se vuelve a cargar como cuentas, sin advertencias nuevas de estructura', () => {
    expect(re.ok).toBe(true)
    if (!re.ok || re.registro.tipo !== 'cuentas') return
    expect(re.registro.advertencias.filter((a) => /encabezados|parámetro/.test(a.mensaje))).toEqual([])
  })

  it('incluye los cambios de la app y da los mismos totales', () => {
    if (!re.ok || re.registro.tipo !== 'cuentas') throw new Error()
    const d = re.registro.datos
    const original = resumenPersonal(combinarPersonal(cuentas.datos.personal, c))
    const exportado = resumenPersonal(combinarPersonal(d.personal, SIN_CAMBIOS))
    expect(exportado.netoPendiente).toBe(original.netoPendiente)
    expect(exportado.netoPagado).toBe(original.netoPagado)
    expect(d.personal!.personas).toEqual(expect.arrayContaining(['Nueva Persona', 'Sin Cobros']))
    expect(totalesHE(d.horasExtra[0]).Total).toMatchObject({ horas: totalesHE(combinarHE(cuentas.datos.horasExtra[0], c)).Total.horas })
    expect(totalesHE(d.horasExtra[0]).Pagado.monto).toBe(50000 + 30000)
    const hoy = { y: 2026, m: 11, d: 27 }
    expect(totalesComp(calcularComp(d.compensatorias[0], hoy)).Total.saldo).toBe(totalesComp(calcularComp(cuentas.datos.compensatorias[0], hoy)).Total.saldo)
  })

  it('al volver a cargarlo, la app reconoce sus cambios como ya incluidos', () => {
    if (!re.ok || re.registro.tipo !== 'cuentas') throw new Error()
    const r = reconciliar(re.registro.datos, c)
    expect(r.cambios).toMatchObject({ he: [], marcas: [], cobros: [], pagos: [], personas: [] })
  })
})

describe('exportar descuentos', () => {
  const re = importarLibro('export.xlsx', exportarDescuentos(descuentos, undefined, ahora), ahora)
  it('se vuelve a cargar igual (salvo fotos incrustadas)', () => {
    expect(re.ok).toBe(true)
    if (!re.ok || re.registro.tipo !== 'descuentos') return
    const sinIds = (r: RegistroDescuentos) =>
      r.datos.items.map(({ id, fila, foto, miniatura, ...x }) => ({ ...x, foto: foto?.startsWith('img:') ? null : foto }))
    expect(sinIds(re.registro)).toEqual(sinIds(descuentos))
    expect(re.registro.datos.periodo).toEqual(descuentos.datos.periodo)
    expect(re.registro.datos.items.filter((d) => d.noVerificado).length).toBe(descuentos.datos.items.filter((d) => d.noVerificado).length)
  })
})
