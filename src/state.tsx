import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { desactualizado, importarLibro, normalizarRegistro, type ResultadoImportacion } from './lib/importar'
import { SCHEMA, type Registro, type RegistroCuentas, type RegistroDescuentos, type Tipo } from './lib/model'
import * as storage from './lib/storage'
import { reconciliar, SIN_CAMBIOS, type CambiosTrabajo } from './lib/cuentas/cambios'
import { reconciliarEdiciones, SIN_EDICIONES, type CambiosDescuentos } from './lib/descuentos/ediciones'

interface Estado {
  cargando: boolean
  cuentas?: RegistroCuentas
  descuentos?: RegistroDescuentos
  /** Datos leídos con una versión anterior y sin copia del Excel para releerlos: hay que volver a cargarlo. */
  obsoletos: Tipo[]
  persistido: boolean | null
  ultimaImportacion: ResultadoImportacion[] | null
  importando: boolean
  importar: (files: FileList | File[]) => Promise<void>
  borrar: (tipo: Tipo) => Promise<void>
  cerrarImportacion: () => void
  /** Turnos agregados y marcas de pago hechas en la app. */
  cambios: CambiosTrabajo
  actualizarCambios: (fn: (c: CambiosTrabajo) => CambiosTrabajo) => Promise<void>
  /** Ediciones de descuentos hechas en la app. */
  ediciones: CambiosDescuentos
  actualizarEdiciones: (fn: (c: CambiosDescuentos) => CambiosDescuentos) => Promise<void>
}

const Ctx = createContext<Estado | null>(null)

export function DataProvider({ children }: { children: ReactNode }) {
  const [cargando, setCargando] = useState(true)
  const [cuentas, setCuentas] = useState<RegistroCuentas>()
  const [descuentos, setDescuentos] = useState<RegistroDescuentos>()
  const [obsoletos, setObsoletos] = useState<Tipo[]>([])
  const [persistido, setPersistido] = useState<boolean | null>(null)
  const [ultimaImportacion, setUltima] = useState<ResultadoImportacion[] | null>(null)
  const [importando, setImportando] = useState(false)
  const [cambios, setCambios] = useState<CambiosTrabajo>(SIN_CAMBIOS)
  // Copia sincrónica para encadenar actualizaciones sin perder ninguna.
  const cambiosRef = useRef<CambiosTrabajo>(SIN_CAMBIOS)

  const [ediciones, setEdiciones] = useState<CambiosDescuentos>(SIN_EDICIONES)
  const edicionesRef = useRef<CambiosDescuentos>(SIN_EDICIONES)
  const fijarEdiciones = useCallback(async (c: CambiosDescuentos) => {
    edicionesRef.current = c
    setEdiciones(c)
    await storage.guardarEdiciones(c)
  }, [])

  const fijarCambios = useCallback(async (c: CambiosTrabajo) => {
    cambiosRef.current = c
    setCambios(c)
    await storage.guardarCambios(c)
  }, [])

  const aplicar = useCallback((r: Registro) => {
    if (r.tipo === 'cuentas') setCuentas(r)
    else setDescuentos(r)
  }, [])

  useEffect(() => {
    ;(async () => {
      const viejos: Tipo[] = []
      for (const tipo of ['cuentas', 'descuentos'] as const) {
        try {
          const r = await storage.leer(tipo)
          if (!r) continue
          if (!desactualizado(r)) {
            aplicar(r)
            continue
          }
          // La app se actualizó: se vuelve a leer el Excel guardado con el parser nuevo.
          const original = await storage.leerArchivo(tipo).catch(() => undefined)
          const re = original ? importarLibro(original.archivo, original.datos) : null
          if (re?.ok && re.registro.tipo === tipo) {
            const registro = { ...re.registro, fechaCarga: original!.fechaCarga }
            await storage.guardar(registro)
            aplicar(registro)
          } else {
            viejos.push(tipo)
            if (r.schema === SCHEMA) aplicar(normalizarRegistro(r))
          }
        } catch {
          /* IndexedDB no disponible: la app parte vacía */
        }
      }
      setObsoletos(viejos)
      try {
        const c = await storage.leerCambios()
        cambiosRef.current = c
        setCambios(c)
        const e = await storage.leerEdiciones()
        edicionesRef.current = e
        setEdiciones(e)
      } catch {
        /* sin cambios guardados */
      }
      setPersistido(await storage.estaPersistido())
      setCargando(false)
    })()
  }, [aplicar])

  const importar = useCallback(
    async (files: FileList | File[]) => {
      setImportando(true)
      const resultados: ResultadoImportacion[] = []
      for (const file of Array.from(files)) {
        const bytes = await file.arrayBuffer()
        const r = importarLibro(file.name, bytes)
        if (r.ok) {
          try {
            await storage.guardar(r.registro)
            await storage.guardarArchivo(r.registro.tipo, { archivo: file.name, fechaCarga: r.registro.fechaCarga, datos: bytes })
          } catch {
            resultados.push({ ok: false, archivo: file.name, error: 'Se leyó, pero no se pudo guardar en el teléfono (¿almacenamiento lleno o modo privado?).' })
            aplicar(r.registro)
            continue
          }
          aplicar(r.registro)
          setObsoletos((o) => o.filter((t) => t !== r.registro.tipo))
          if (r.registro.tipo === 'cuentas') {
            const { cambios: c, notas } = reconciliar(r.registro.datos, cambiosRef.current)
            await fijarCambios(c)
            if (notas.length) r.notas = notas
          } else {
            const { cambios: e, notas } = reconciliarEdiciones(r.registro.datos.items, edicionesRef.current)
            await fijarEdiciones(e)
            if (notas.length) r.notas = notas
          }
        }
        resultados.push(r)
      }
      if (resultados.some((r) => r.ok)) setPersistido(await storage.pedirPersistencia())
      setUltima(resultados)
      setImportando(false)
    },
    [aplicar, fijarCambios, fijarEdiciones],
  )

  const actualizarCambios = useCallback((fn: (c: CambiosTrabajo) => CambiosTrabajo) => fijarCambios(fn(cambiosRef.current)), [fijarCambios])
  const actualizarEdiciones = useCallback((fn: (c: CambiosDescuentos) => CambiosDescuentos) => fijarEdiciones(fn(edicionesRef.current)), [fijarEdiciones])

  const borrar = useCallback(async (tipo: Tipo) => {
    await storage.borrar(tipo)
    if (tipo === 'cuentas') setCuentas(undefined)
    else setDescuentos(undefined)
    setObsoletos((o) => o.filter((t) => t !== tipo))
  }, [])

  const value = useMemo<Estado>(
    () => ({
      cargando,
      cuentas,
      descuentos,
      obsoletos,
      persistido,
      ultimaImportacion,
      importando,
      importar,
      borrar,
      cerrarImportacion: () => setUltima(null),
      cambios,
      actualizarCambios,
      ediciones,
      actualizarEdiciones,
    }),
    [cargando, cuentas, descuentos, obsoletos, persistido, ultimaImportacion, importando, importar, borrar, cambios, actualizarCambios, ediciones, actualizarEdiciones],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useDatos(): Estado {
  const v = useContext(Ctx)
  if (!v) throw new Error('useDatos fuera de DataProvider')
  return v
}

/** Fecha de hoy; se actualiza si la app queda abierta pasada la medianoche o vuelve del segundo plano. */
export function useHoy() {
  const [ahora, setAhora] = useState(() => new Date())
  useEffect(() => {
    const tick = () => setAhora((prev) => (new Date().toDateString() === prev.toDateString() ? prev : new Date()))
    const id = window.setInterval(tick, 60_000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])
  return ahora
}
