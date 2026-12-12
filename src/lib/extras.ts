// Datos propios de la app que no vienen del Excel: favoritos, sectores preferidos,
// ahorro registrado, seguimiento de cobros, pagos reales de liquidaciones y novedades
// del último Excel de descuentos. Se guardan en el teléfono y entran en la copia de seguridad.
import type { Ymd } from './dates'

export interface Ahorro {
  id: string
  fecha: Ymd
  comercio: string
  tarjeta: string
  /** Monto de la compra (si se registró) y ahorro calculado o ingresado. */
  compra: number | null
  ahorro: number
}

export interface CobroEnviado {
  /** ISO de cuándo se copió/envió el cobro. */
  cuando: string
  /** Neto pendiente en ese momento (para saber si cambió después). */
  monto: number
}

export interface CambioNovedad {
  comercio: string
  tarjeta: string
  dia: string
  antes: string
  ahora: string
}

export interface Novedades {
  /** Título del set nuevo y del anterior. */
  titulo: string | null
  anterior: string | null
  cuando: string
  nuevos: { comercio: string; tarjeta: string; dia: string; valor: string }[]
  desaparecidos: { comercio: string; tarjeta: string; dia: string; valor: string }[]
  cambiados: CambioNovedad[]
  vista: boolean
}

export interface Extras {
  /** Comercios favoritos (nombre normalizado → nombre para mostrar). */
  favoritos: Record<string, string>
  /** Sectores preferidos para "Destacados de hoy". */
  misSectores: string[]
  ahorros: Ahorro[]
  /** Último cobro enviado por persona (nombre normalizado). */
  cobrosEnviados: Record<string, CobroEnviado>
  /** Días tras los que un cobro sin pagar se destaca para volver a cobrar. */
  diasRecordarCobro: number
  /** Monto realmente pagado por liquidación: clave "año|liquidación". */
  pagosLiquidacion: Record<string, number>
  novedades: Novedades | null
  /** Comercios marcados como "categoría correcta" en Revisar categorías (nombre normalizado). */
  categoriasRevisadas: string[]
}

export const SIN_EXTRAS: Extras = {
  favoritos: {},
  misSectores: [],
  ahorros: [],
  cobrosEnviados: {},
  diasRecordarCobro: 7,
  pagosLiquidacion: {},
  novedades: null,
  categoriasRevisadas: [],
}
