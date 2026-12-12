import type { CobroEnviado } from '../extras'

export interface EstadoCobro {
  dias: number
  texto: string
  /** Pasó el plazo para volver a cobrar y sigue pendiente. */
  atrasado: boolean
}

/** Seguimiento de un cobro enviado: solo cuando la persona todavía me debe. */
export function estadoCobro(enviado: CobroEnviado | undefined, netoPendiente: number, diasRecordar: number, ahora = new Date()): EstadoCobro | null {
  if (!enviado || Math.round(netoPendiente) <= 0) return null
  const desde = new Date(enviado.cuando)
  const inicio = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const dias = Math.max(0, Math.round((inicio(ahora) - inicio(desde)) / 86400000))
  const texto = dias === 0 ? 'Cobro enviado hoy' : dias === 1 ? 'Cobro enviado ayer' : `Cobro enviado hace ${dias} días`
  return { dias, texto, atrasado: dias >= diasRecordar }
}
