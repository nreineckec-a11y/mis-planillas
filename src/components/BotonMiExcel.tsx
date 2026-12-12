import { useState } from 'react'
import { entregarArchivo } from '../lib/descargar'
import { cuentasConCambios, descuentosConCambios } from '../lib/excelBase'
import { MIME_XLSX } from '../lib/exportar'
import { toIsoDate, today } from '../lib/dates'
import type { Tipo } from '../lib/model'
import * as storage from '../lib/storage'
import { useDatos } from '../state'
import { cx } from './ui'

/** Descarga el Excel original (el último cargado) con los cambios hechos en la app escritos dentro. */
export function BotonMiExcel({ tipo, className }: { tipo: Tipo; className?: string }) {
  const { cuentas, descuentos, cambios, ediciones } = useDatos()
  const [ocupado, setOcupado] = useState(false)
  const [mensajes, setMensajes] = useState<string[]>([])
  const registro = tipo === 'cuentas' ? cuentas : descuentos

  const descargar = async () => {
    if (!registro) return
    setOcupado(true)
    setMensajes([])
    try {
      const original = await storage.leerArchivo(tipo).catch(() => undefined)
      if (!original) {
        setMensajes(['No tengo guardada la copia de tu Excel original. Vuelve a cargarlo una vez (Ajustes → Cargar Excel) y luego descárgalo con los cambios.'])
        return
      }
      const r =
        registro.tipo === 'cuentas'
          ? cuentasConCambios(original.datos, registro, cambios)
          : descuentosConCambios(original.datos, registro, ediciones)
      const base = original.archivo.replace(/\.xlsx$/i, '')
      const entrega = await entregarArchivo(`${base}_con_cambios_${toIsoDate(today())}.xlsx`, r.bytes, MIME_XLSX)
      setMensajes(entrega === 'cancelado' ? ['Cancelado.'] : [entrega === 'descargado' ? '✓ Descargado.' : '✓ Listo.', ...r.notas])
    } catch {
      setMensajes(['No se pudo generar el archivo.'])
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div>
      <button
        type="button"
        disabled={!registro || ocupado}
        onClick={descargar}
        className={cx('min-h-12 w-full rounded-xl bg-teal-700 font-semibold text-white disabled:opacity-50 dark:bg-teal-600', className)}
      >
        {ocupado ? 'Generando…' : `⬇︎ Mi Excel de ${tipo === 'cuentas' ? 'cuentas' : 'descuentos'} con los cambios`}
      </button>
      {mensajes.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-xs text-slate-500 dark:text-slate-400">
          {mensajes.map((m, i) => (
            <li key={i}>{m}</li>
          ))}
        </ul>
      )}
    </div>
  )
}
