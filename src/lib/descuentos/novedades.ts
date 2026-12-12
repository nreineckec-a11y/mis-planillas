// Diferencias entre el Excel de descuentos anterior y el nuevo, por comercio + tarjeta + día.
import { DIAS } from '../dates'
import { clp, pct } from '../format'
import type { DatosDescuentos, Descuento } from '../model'
import type { Novedades } from '../extras'
import { norm } from '../text'

const dia = (d: Descuento) => (typeof d.dia === 'number' ? DIAS[d.dia] : d.dia === 'todos' ? 'Todos los días' : d.fechaEspecifica || 'Fechas específicas')
const valor = (d: Descuento) => (d.pct !== null ? pct(d.pct) : d.montoFijo !== null ? clp(d.montoFijo) : '—')
const clave = (d: Descuento) => `${norm(d.comercio)}|${norm(d.tarjeta)}|${dia(d)}`

export function calcularNovedades(anterior: DatosDescuentos, nuevo: DatosDescuentos, ahora = new Date()): Novedades {
  const mapa = (ds: Descuento[]) => {
    const m = new Map<string, Descuento>()
    for (const d of ds) {
      const k = clave(d)
      const ya = m.get(k)
      // Si hay dos filas con la misma clave, se compara la de mejor descuento.
      if (!ya || (d.pct ?? 0) > (ya.pct ?? 0)) m.set(k, d)
    }
    return m
  }
  const a = mapa(anterior.items)
  const b = mapa(nuevo.items)
  const fila = (d: Descuento) => ({ comercio: d.comercio, tarjeta: d.tarjeta, dia: dia(d), valor: valor(d) })
  const orden = <T extends { comercio: string }>(xs: T[]) => xs.sort((x, y) => x.comercio.localeCompare(y.comercio, 'es'))
  return {
    titulo: nuevo.titulo,
    anterior: anterior.titulo,
    cuando: ahora.toISOString(),
    nuevos: orden([...b].filter(([k]) => !a.has(k)).map(([, d]) => fila(d))),
    desaparecidos: orden([...a].filter(([k]) => !b.has(k)).map(([, d]) => fila(d))),
    cambiados: orden(
      [...b]
        .filter(([k, d]) => a.has(k) && valor(a.get(k)!) !== valor(d))
        .map(([k, d]) => ({ comercio: d.comercio, tarjeta: d.tarjeta, dia: dia(d), antes: valor(a.get(k)!), ahora: valor(d) })),
    ),
    vista: false,
  }
}
