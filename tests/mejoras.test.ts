import { describe, expect, it } from 'vitest'
import { importarLibro } from '../src/lib/importar'
import { calcularNovedades } from '../src/lib/descuentos/novedades'
import { revisarCategorias } from '../src/lib/descuentos/revision'
import { aplicarEdiciones, editar, SIN_EDICIONES } from '../src/lib/descuentos/ediciones'
import { estadoCobro } from '../src/lib/cuentas/seguimiento'
import { leerRespaldo } from '../src/lib/respaldo'
import type { DatosDescuentos, RegistroDescuentos } from '../src/lib/model'
import { fixture } from './helpers'

const reg = (importarLibro('descuentos.xlsx', fixture('descuentos.xlsx')) as { registro: RegistroDescuentos }).registro
const items = reg.datos.items

describe('novedades del mes', () => {
  it('detecta nuevos, desaparecidos y cambios de %', () => {
    const anterior: DatosDescuentos = { ...reg.datos, titulo: 'Descuentos de septiembre 2026' }
    const nuevo: DatosDescuentos = {
      ...reg.datos,
      items: [
        ...items.filter((d) => d.comercio !== 'Café Ñandú').map((d) => (d.comercio === 'Sushi Test' ? { ...d, pct: 0.3 } : d)),
        { ...items[0], id: 999, comercio: 'Comercio Nuevo' },
      ],
    }
    const n = calcularNovedades(anterior, nuevo)
    expect(n.nuevos.map((x) => x.comercio)).toEqual(['Comercio Nuevo'])
    expect(n.desaparecidos.map((x) => x.comercio)).toEqual(['Café Ñandú'])
    expect(n.cambiados).toEqual([expect.objectContaining({ comercio: 'Sushi Test', antes: '50%', ahora: '30%' })])
    expect(n.vista).toBe(false)
  })
})

describe('revisar categorías', () => {
  it('encuentra "Por confirmar", varias categorías y subcategorías que no corresponden', () => {
    const datos = [
      ...items,
      { ...items[0], id: 900, comercio: 'Restorán Uno', categoria: 'Panoramas y entretención', tipo: 'Entretención' },
      { ...items[0], id: 902, comercio: 'En Local Y App', categoria: 'Restaurantes' },
      { ...items[0], id: 903, comercio: 'En Local Y App', categoria: 'Delivery' },
      { ...items[0], id: 901, comercio: 'Óptica Rara', categoria: 'Salud, belleza y bienestar', tipo: 'Pizzería' },
    ]
    const p = revisarCategorias(datos)
    const de = (t: string) => p.filter((x) => x.tipo === t).map((x) => x.comercio)
    expect(de('por-confirmar')).toContain('Café Ñandú')
    expect(de('varias-categorias')).toContain('Restorán Uno')
    // Restaurantes y Delivery a la vez es solo otro canal: no es un problema.
    expect(de('varias-categorias')).not.toContain('En Local Y App')
    expect(de('tipo-no-corresponde')).toEqual(['Óptica Rara'])
    expect(p.find((x) => x.comercio === 'Óptica Rara')!.opciones).toContain('Óptica')
    // "Está bien así" los saca de la lista.
    expect(revisarCategorias(datos, ['optica rara']).some((x) => x.comercio === 'Óptica Rara')).toBe(false)
  })

  it('corregir con una edición de comercio hace desaparecer el problema', () => {
    const cafe = items.find((d) => d.comercio === 'Café Ñandú')!
    const c = editar(SIN_EDICIONES, cafe, 'comercio', { tipo: 'Cafetería' })
    expect(revisarCategorias(aplicarEdiciones(items, c)).some((x) => x.comercio === 'Café Ñandú')).toBe(false)
  })

  it('una segunda corrección del mismo comercio no borra la primera', () => {
    const cafe = items.find((d) => d.comercio === 'Café Ñandú')!
    let c = editar(SIN_EDICIONES, cafe, 'comercio', { categoria: 'Cafés, heladerías y pastelerías' })
    c = editar(c, cafe, 'comercio', { tipo: 'Cafetería' })
    expect(c.ediciones).toHaveLength(1)
    expect(c.ediciones[0].valores).toEqual({ categoria: 'Cafés, heladerías y pastelerías', tipo: 'Cafetería' })
  })
})

describe('seguimiento de cobros', () => {
  const ahora = new Date('2026-12-12T10:00:00-03:00')
  it('cuenta los días desde el cobro y marca los atrasados', () => {
    expect(estadoCobro({ cuando: '2026-12-12T08:00:00-03:00', monto: 1000 }, 1000, 7, ahora)).toMatchObject({ dias: 0, texto: 'Cobro enviado hoy', atrasado: false })
    expect(estadoCobro({ cuando: '2026-12-01T20:00:00-03:00', monto: 1000 }, 1000, 7, ahora)).toMatchObject({ dias: 11, atrasado: true })
    // Si ya no me debe, no hay seguimiento.
    expect(estadoCobro({ cuando: '2026-12-01T20:00:00-03:00', monto: 1000 }, 0, 7, ahora)).toBeNull()
    expect(estadoCobro(undefined, 1000, 7, ahora)).toBeNull()
  })
})

describe('copia de seguridad', () => {
  it('rechaza archivos que no son una copia', () => {
    const enc = (o: unknown) => new TextEncoder().encode(JSON.stringify(o)).buffer as ArrayBuffer
    expect(() => leerRespaldo(new TextEncoder().encode('hola').buffer as ArrayBuffer)).toThrow(/no es una copia/)
    expect(() => leerRespaldo(enc({ app: 'otra' }))).toThrow(/Mis Planillas/)
    expect(() => leerRespaldo(enc({ app: 'mis-planillas-respaldo', version: 2 }))).toThrow(/más nueva/)
    expect(leerRespaldo(enc({ app: 'mis-planillas-respaldo', version: 1, archivos: [] })).version).toBe(1)
  })
})
