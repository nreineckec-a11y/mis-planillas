// Copia de seguridad: un archivo .json con todo lo que la app guarda en el teléfono
// (Excel originales, cambios y ediciones hechas en la app, favoritos, ahorro, etc.).
// Sirve para no perderlo si se borra la app o para pasarlo a otro teléfono.
import { importarLibro } from './importar'
import type { Registro, Tipo } from './model'
import * as storage from './storage'

const MARCA = 'mis-planillas-respaldo'

interface ArchivoRespaldo {
  tipo: Tipo
  archivo: string
  fechaCarga: string
  base64: string
}

export interface Respaldo {
  app: typeof MARCA
  version: 1
  creado: string
  archivos: ArchivoRespaldo[]
  /** Registros ya leídos (por si falta el archivo original). */
  registros: Registro[]
  cambios: unknown
  ediciones: unknown
  extras: unknown
  preferencias: Record<string, string>
}

function aBase64(b: ArrayBuffer): string {
  const u = new Uint8Array(b)
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return btoa(s)
}

function deBase64(s: string): ArrayBuffer {
  const bin = atob(s)
  const u = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i)
  return u.buffer
}

function preferencias(): Record<string, string> {
  const out: Record<string, string> = {}
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k?.startsWith('mp:')) out[k] = localStorage.getItem(k) ?? ''
    }
  } catch {
    /* sin almacenamiento local */
  }
  return out
}

export async function crearRespaldo(ahora = new Date()): Promise<Uint8Array> {
  const archivos: ArchivoRespaldo[] = []
  const registros: Registro[] = []
  for (const tipo of ['cuentas', 'descuentos'] as const) {
    const a = await storage.leerArchivo(tipo).catch(() => undefined)
    if (a) archivos.push({ tipo, archivo: a.archivo, fechaCarga: a.fechaCarga, base64: aBase64(a.datos) })
    const r = await storage.leer(tipo).catch(() => undefined)
    // Si está el archivo original no hace falta el registro leído (se vuelve a leer al restaurar).
    if (r && !a) registros.push(r)
  }
  const respaldo: Respaldo = {
    app: MARCA,
    version: 1,
    creado: ahora.toISOString(),
    archivos,
    registros,
    cambios: await storage.leerCambios(),
    ediciones: await storage.leerEdiciones(),
    extras: await storage.leerExtras(),
    preferencias: preferencias(),
  }
  return new TextEncoder().encode(JSON.stringify(respaldo))
}

export interface ResumenRespaldo {
  creado: string
  archivos: string[]
}

export function leerRespaldo(bytes: ArrayBuffer): Respaldo {
  let r: Respaldo
  try {
    r = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    throw new Error('El archivo no es una copia de seguridad de la app.')
  }
  if (r?.app !== MARCA) throw new Error('El archivo no es una copia de seguridad de Mis Planillas.')
  if (r.version !== 1) throw new Error('Esta copia es de una versión más nueva de la app; actualízala y vuelve a intentar.')
  return r
}

/** Reemplaza todo lo guardado por el contenido de la copia. */
export async function restaurarRespaldo(r: Respaldo): Promise<void> {
  for (const tipo of ['cuentas', 'descuentos'] as const) {
    await storage.borrar(tipo)
    const a = r.archivos.find((x) => x.tipo === tipo)
    if (a) {
      const datos = deBase64(a.base64)
      const leido = importarLibro(a.archivo, datos)
      if (leido.ok && leido.registro.tipo === tipo) {
        await storage.guardar({ ...leido.registro, fechaCarga: a.fechaCarga })
        await storage.guardarArchivo(tipo, { archivo: a.archivo, fechaCarga: a.fechaCarga, datos })
        continue
      }
    }
    const reg = r.registros.find((x) => x.tipo === tipo)
    if (reg) await storage.guardar(reg)
  }
  await storage.guardarCambios(r.cambios as Parameters<typeof storage.guardarCambios>[0])
  await storage.guardarEdiciones(r.ediciones as Parameters<typeof storage.guardarEdiciones>[0])
  await storage.guardarExtras(r.extras as Parameters<typeof storage.guardarExtras>[0])
  try {
    for (const [k, v] of Object.entries(r.preferencias ?? {})) if (k.startsWith('mp:')) localStorage.setItem(k, v)
  } catch {
    /* sin almacenamiento local */
  }
}
