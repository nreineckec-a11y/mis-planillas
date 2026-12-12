// Detecta categorías por corregir en los descuentos, según los criterios del prompt con
// que se arma el Excel: "Por confirmar", un comercio con varias categorías y
// subcategorías que no corresponden a su categoría.
import type { Descuento } from '../model'
import { norm } from '../text'

export const TIPOS_COMIDA = [
  'Sushi y nikkei', 'Peruano', 'Asiático (china, thai, india)', 'Pizzería', 'Italiano', 'Hamburguesas', 'Carnes y parrilla',
  'Pescados y mariscos', 'Mexicano y tex-mex', 'Comida rápida (completos, sándwiches, pollo)', 'Árabe y kebab', 'Francés',
  'Mediterráneo', 'Chileno', 'Saludable y bowls', 'Buffet', 'Bar y restobar', 'Bistró y cocina de autor', 'Cafetería',
  'Pastelería y chocolatería', 'Heladería', 'Snacks y jugos',
]

/** Subcategorías esperadas por categoría (las de comida se aceptan en las tres categorías de comida). */
export const SUBCATEGORIAS: Record<string, string[]> = {
  'Ropa, calzado y deporte': ['Ropa y accesorios', 'Calzado', 'Ropa infantil', 'Deporte y outdoor'],
  'Hogar, tecnología y servicios': ['Hogar y deco', 'Cocina y electro', 'Tecnología', 'Servicios', 'Juguetes', 'Energía solar'],
  'Supermercado, vinos y gourmet': ['Supermercado y alimentos', 'Vinos', 'Carnicería y pescadería', 'Gourmet'],
  'Salud, belleza y bienestar': ['Clínicas y dental', 'Óptica', 'Farmacia y cuidado', 'Belleza y cosmética', 'Estética', 'Bienestar y fitness'],
  'Viajes, autos y estacionamientos': ['Estacionamiento', 'Arriendo de autos', 'Viajes y hoteles', 'Viajes y equipaje', 'Transporte', 'Movilidad eléctrica', 'Taller y autos'],
  'Bencina y gas': ['Bencina', 'Gas'],
  'Panoramas y entretención': ['Entretención', 'Cine', 'Teatro y eventos', 'Streaming'],
  'Educación y librerías': ['Idiomas y cursos', 'Cursos y preuniversitario', 'Librería'],
  Mascotas: ['Tienda de mascotas'],
}

const COMIDA = new Set(['restaurantes', 'delivery', 'cafes, heladerias y pastelerias'].map(norm))
const CANAL_COMIDA = new Set(['restaurantes', 'delivery'].map(norm))
export const esCategoriaComida =(cat: string) => COMIDA.has(norm(cat)) || /restaur|delivery|cafe/.test(norm(cat))

export type TipoProblema = 'por-confirmar' | 'varias-categorias' | 'tipo-no-corresponde'

export interface Problema {
  tipo: TipoProblema
  /** Nombre normalizado del comercio (identifica el problema). */
  clave: string
  comercio: string
  /** Un descuento del comercio (para guardar la corrección). */
  ejemplo: Descuento
  detalle: string
  /** Valores sugeridos para corregir con un toque. */
  opciones: string[]
  /** Campo que corrigen las opciones. */
  campo: 'tipo' | 'categoria'
}

export function revisarCategorias(items: Descuento[], ignorados: string[] = []): Problema[] {
  const fuera = new Set(ignorados)
  const porComercio = new Map<string, Descuento[]>()
  for (const d of items) {
    const k = norm(d.comercio)
    if (!porComercio.has(k)) porComercio.set(k, [])
    porComercio.get(k)!.push(d)
  }
  const problemas: Problema[] = []
  const tiposComidaVistos = [...new Set([...TIPOS_COMIDA, ...items.filter((d) => esCategoriaComida(d.categoria) && d.tipo && norm(d.tipo) !== 'por confirmar').map((d) => d.tipo)])]
  for (const [k, ds] of porComercio) {
    if (fuera.has(k)) continue
    const d = ds[0]
    const categorias = [...new Set(ds.map((x) => x.categoria).filter(Boolean))]
    // En local (Restaurantes) y por app (Delivery) a la vez es normal: cambia el canal, no la categoría.
    const soloCanal = categorias.every((c) => CANAL_COMIDA.has(norm(c)))
    if (categorias.length > 1 && !soloCanal) {
      problemas.push({
        tipo: 'varias-categorias',
        clave: k,
        comercio: d.comercio,
        ejemplo: d,
        detalle: `Aparece como ${categorias.join(' y ')}. Si una tarjeta da el descuento solo por app y otra en el local, puede estar bien.`,
        opciones: categorias,
        campo: 'categoria',
      })
    }
    const conProblema = ds.find((x) => esCategoriaComida(x.categoria) && (!x.tipo || norm(x.tipo) === 'por confirmar'))
    if (conProblema) {
      problemas.push({
        tipo: 'por-confirmar',
        clave: k,
        comercio: d.comercio,
        ejemplo: conProblema,
        detalle: `${conProblema.categoria} · tipo ${conProblema.tipo || 'vacío'}${conProblema.comuna ? ` · ${conProblema.comuna}` : ''}`,
        opciones: tiposComidaVistos,
        campo: 'tipo',
      })
      continue
    }
    const raro = ds.find((x) => {
      if (!x.tipo) return false
      const comida = TIPOS_COMIDA.some((t) => norm(t) === norm(x.tipo)) || norm(x.tipo) === 'varios (plataforma)'
      if (esCategoriaComida(x.categoria)) return !comida && !tiposComidaVistos.some((t) => norm(t) === norm(x.tipo))
      const esperadas = Object.entries(SUBCATEGORIAS).find(([c]) => norm(c) === norm(x.categoria))?.[1]
      return comida || (esperadas !== undefined && !esperadas.some((t) => norm(t) === norm(x.tipo)))
    })
    if (raro) {
      const esperadas = esCategoriaComida(raro.categoria) ? TIPOS_COMIDA : (Object.entries(SUBCATEGORIAS).find(([c]) => norm(c) === norm(raro.categoria))?.[1] ?? [])
      problemas.push({
        tipo: 'tipo-no-corresponde',
        clave: k,
        comercio: d.comercio,
        ejemplo: raro,
        detalle: `«${raro.tipo}» no es una subcategoría de ${raro.categoria}.`,
        opciones: esperadas,
        campo: 'tipo',
      })
    }
  }
  const orden: Record<TipoProblema, number> = { 'por-confirmar': 0, 'tipo-no-corresponde': 1, 'varias-categorias': 2 }
  return problemas.sort((a, b) => orden[a.tipo] - orden[b.tipo] || a.comercio.localeCompare(b.comercio, 'es'))
}
