import { describe, expect, it } from 'vitest'
import { importarLibro } from '../src/lib/importar'
import { exportarDescuentos } from '../src/lib/exportar'
import { aplicarEdiciones, editar, filasAfectadas, quitarEdiciones, reconciliarEdiciones, SIN_EDICIONES } from '../src/lib/descuentos/ediciones'
import type { RegistroDescuentos } from '../src/lib/model'
import { readWorkbook } from '../src/lib/xlsx/reader'
import { fixture } from './helpers'

const reg = (importarLibro('descuentos.xlsx', fixture('descuentos.xlsx')) as { registro: RegistroDescuentos }).registro
const items = reg.datos.items
const de = (comercio: string, tarjeta?: string) => items.find((d) => d.comercio === comercio && (!tarjeta || d.tarjeta === tarjeta))!

describe('ediciones de descuentos', () => {
  it('cambia la categoría de un comercio en todos sus descuentos y recalcula el grupo', () => {
    const c = editar(SIN_EDICIONES, de('Restorán Uno'), 'comercio', { categoria: 'Delivery – Italiano', tipo: 'Pizzería' })
    expect(filasAfectadas(items, 'comercio', de('Restorán Uno'))).toBe(3)
    const r = aplicarEdiciones(items, c).filter((d) => d.comercio === 'Restorán Uno')
    expect(r.map((d) => [d.categoria, d.categoriaGrupo, d.editados])).toEqual(Array(3).fill(['Delivery – Italiano', 'Delivery', ['categoria', 'tipo']]))
    expect(aplicarEdiciones(items, c).find((d) => d.comercio === 'Café Ñandú')!.editados).toBeUndefined()
  })

  it('una edición de un descuento solo toca ese beneficio y gana sobre la del comercio', () => {
    let c = editar(SIN_EDICIONES, de('Restorán Uno'), 'comercio', { categoria: 'Otra' })
    c = editar(c, de('Restorán Uno', 'Banco Beta'), 'descuento', { categoria: 'Específica', pct: 0.25 })
    const r = aplicarEdiciones(items, c).filter((d) => d.comercio === 'Restorán Uno')
    expect(r.map((d) => `${d.tarjeta}:${d.categoria}:${d.pct}`)).toEqual(['Banco Alfa:Otra:0.4', 'Banco Beta:Específica:0.25', 'Banco Alfa:Otra:0.4'])
    // Volver a lo del Excel para el de Beta quita ambas (la suya y la del comercio).
    expect(quitarEdiciones(c, de('Restorán Uno', 'Banco Beta')).ediciones).toEqual([])
  })

  it('solo guarda lo que difiere del Excel', () => {
    const d = de('Café Ñandú')
    expect(editar(SIN_EDICIONES, d, 'descuento', { categoria: d.categoria, pct: d.pct }).ediciones).toEqual([])
    expect(editar(SIN_EDICIONES, d, 'descuento', { categoria: 'Cafés', pct: d.pct }).ediciones[0].valores).toEqual({ categoria: 'Cafés' })
  })

  it('el Excel exportado trae las ediciones sin marcas y, al volver a cargarlo, se reconocen como incluidas', () => {
    const c = editar(SIN_EDICIONES, de('Restorán Uno'), 'comercio', { categoria: 'Delivery – Italiano' })
    const bytes = exportarDescuentos(reg, c)
    const pd = readWorkbook(bytes).sheets.find((s) => s.name === 'Por día')!
    const fila = pd.rows.findIndex((r) => r?.[7]?.v === 'Restorán Uno')
    expect(pd.rows[fila][8]?.v).toBe('Delivery – Italiano')
    // Sin marcas de "editado en la app": ni relleno celeste ni columna extra.
    expect(pd.rows[fila][8]?.fill).toBeUndefined()
    expect(pd.rows[0].some((x) => /en la app/i.test(String(x?.v ?? '')))).toBe(false)
    const re = importarLibro('export.xlsx', bytes)
    if (!re.ok || re.registro.tipo !== 'descuentos') throw new Error()
    const r = reconciliarEdiciones(re.registro.datos.items, c)
    expect(r.cambios.ediciones).toEqual([])
    expect(r.notas.join(' ')).toMatch(/ya está en el Excel/)
  })

  it('al cargar otro mes: la de comercio se mantiene, la de un beneficio que ya no existe se quita', () => {
    let c = editar(SIN_EDICIONES, de('Restorán Uno'), 'comercio', { categoria: 'X' })
    c = editar(c, de('Café Ñandú'), 'descuento', { condiciones: 'Solo en local' })
    const otroMes = items.filter((d) => d.comercio !== 'Café Ñandú' && d.comercio !== 'Restorán Uno')
    const r = reconciliarEdiciones(otroMes, c)
    expect(r.cambios.ediciones.map((e) => e.alcance)).toEqual(['comercio'])
    expect(r.notas.join(' ')).toMatch(/ya no están? en el Excel/)
  })
})
