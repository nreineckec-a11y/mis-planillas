import { useRef, useState } from 'react'
import { BotonCargar, Card, Chip, Colapsable, Header, Segmented } from '../components/ui'
import { fechaHora } from '../lib/format'
import { resumenAdvertencias } from '../lib/importar'
import type { Advertencia, Registro, Tipo } from '../lib/model'
import { useMostrarFotos, useTema } from '../lib/prefs'
import { entregarArchivo, type Entrega } from '../lib/descargar'
import { exportarCuentas, exportarDescuentos, MIME_XLSX, nombreArchivo } from '../lib/exportar'
import { BotonMiExcel } from '../components/BotonMiExcel'
import { crearRespaldo, leerRespaldo, restaurarRespaldo, type Respaldo as RespaldoLeido } from '../lib/respaldo'
import { toIsoDate, today } from '../lib/dates'
import { useDatos } from '../state'
import { totalCambios } from '../lib/cuentas/cambios'
import { totalCambiosPersonal } from '../lib/cuentas/cambiosPersonal'
import { PanelCambiosTrabajo } from './Trabajo'
import { PanelCambiosPersonas } from './Personas'
import { PanelEdiciones } from './Descuentos'

const NOMBRE: Record<Tipo, string> = { cuentas: 'Cuentas por cobrar', descuentos: 'Descuentos' }

export function ListaAdvertencias({ adv }: { adv: Advertencia[] }) {
  if (adv.length === 0) return null
  return (
    <ul className="mt-1 max-h-72 space-y-1 overflow-y-auto text-xs text-slate-600 dark:text-slate-300">
      {adv.map((a, i) => (
        <li key={i} className="rounded-lg bg-amber-50 px-2 py-1.5 dark:bg-amber-950/50">
          <span className="font-semibold">{a.donde}:</span> {a.mensaje}
        </li>
      ))}
    </ul>
  )
}

function Bloque({ tipo, r, obsoleto }: { tipo: Tipo; r?: Registro; obsoleto: boolean }) {
  const { borrar } = useDatos()
  const [confirmar, setConfirmar] = useState(false)
  return (
    <Card className="mt-3">
      <h2 className="font-semibold">{NOMBRE[tipo]}</h2>
      {obsoleto && <p className="mt-1 text-sm text-amber-700 dark:text-amber-400">La app se actualizó: vuelve a cargar este Excel una vez para ver las novedades.</p>}
      {r ? (
        <>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-slate-500">Archivo</dt>
            <dd className="truncate">{r.archivo}</dd>
            <dt className="text-slate-500">Cargado</dt>
            <dd>{fechaHora(r.fechaCarga)}</dd>
            <dt className="text-slate-500">Filas</dt>
            <dd>{r.filas}</dd>
          </dl>
          {r.advertencias.length > 0 && (
            <div className="mt-2">
              <Colapsable titulo={resumenAdvertencias(r.advertencias)}>
                <ListaAdvertencias adv={r.advertencias} />
              </Colapsable>
            </div>
          )}
          {confirmar ? (
            <div className="mt-3 flex gap-2">
              <button type="button" className="min-h-11 flex-1 rounded-xl border border-slate-300 font-semibold dark:border-slate-700" onClick={() => setConfirmar(false)}>
                Cancelar
              </button>
              <button
                type="button"
                className="min-h-11 flex-1 rounded-xl bg-rose-600 font-semibold text-white"
                onClick={async () => {
                  await borrar(tipo)
                  setConfirmar(false)
                }}
              >
                Sí, borrar
              </button>
            </div>
          ) : (
            <button type="button" className="mt-3 min-h-11 w-full rounded-xl border border-rose-300 font-semibold text-rose-700 dark:border-rose-800 dark:text-rose-400" onClick={() => setConfirmar(true)}>
              Borrar datos
            </button>
          )}
        </>
      ) : (
        <p className="mt-1 text-sm text-slate-500">Sin datos cargados.</p>
      )}
    </Card>
  )
}

/** Cambios hechos en la app que aún no están en el Excel: ver, deshacer o exportar. */
function CambiosHechos() {
  const { cambios, ediciones, cuentas, descuentos } = useDatos()
  const hay = (cuentas && totalCambios(cambios) + totalCambiosPersonal(cambios) > 0) || (descuentos && ediciones.ediciones.length > 0)
  if (!hay) return null
  return (
    <Card className="mt-3 text-sm">
      <h2 className="font-semibold">Cambios sin pasar al Excel</h2>
      <p className="mt-1 text-slate-600 dark:text-slate-300">Para revisarlos, deshacerlos o descargar tu Excel con ellos.</p>
      <div className="mt-3 space-y-2">
        <PanelCambiosTrabajo />
        <PanelCambiosPersonas />
        <PanelEdiciones />
      </div>
    </Card>
  )
}

export default function Ajustes() {
  const { cuentas, descuentos, obsoletos, persistido } = useDatos()
  const [fotos, setFotos] = useMostrarFotos()
  const [tema, setTema] = useTema()
  return (
    <>
      <Header titulo="Ajustes" />
      <div className="px-4 pb-8">
        <Card className="mt-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Carga uno o ambos Excel (.xlsx). La app detecta cuál es cuál por sus hojas y reemplaza los datos anteriores de ese tipo.
          </p>
          <BotonCargar className="mt-3 w-full" />
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            En iPhone, carga los Excel desde la app instalada en la pantalla de inicio (no desde Safari): cada una guarda sus propios datos. Si el
            Excel te llegó por WhatsApp o correo, primero guárdalo en Archivos.
          </p>
        </Card>
        <Bloque tipo="descuentos" r={descuentos} obsoleto={obsoletos.includes('descuentos')} />
        <Bloque tipo="cuentas" r={cuentas} obsoleto={obsoletos.includes('cuentas')} />

        <CambiosHechos />
        <Exportar />

        <Preferencias />
        <Respaldo />

        <Card className="mt-3 text-sm">
          <h2 className="font-semibold">Apariencia</h2>
          <Segmented
            value={tema}
            onChange={setTema}
            options={[
              { value: 'auto', label: 'Automático' },
              { value: 'claro', label: '☀️ Claro' },
              { value: 'oscuro', label: '🌙 Oscuro' },
            ]}
          />
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Automático sigue el modo claro u oscuro del teléfono.</p>
        </Card>

        <Card className="mt-3 text-sm">
          <h2 className="font-semibold">Privacidad</h2>
          <p className="mt-1 text-slate-600 dark:text-slate-300">
            Los Excel se leen y guardan solo en este teléfono. La app no envía datos a ningún servidor y funciona sin conexión.
          </p>
          <label className="mt-3 flex min-h-11 items-center justify-between gap-3">
            <span>
              <span className="block font-medium">Mostrar fotos de los locales</span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                Las fotos se descargan desde los enlaces de la columna "Foto" del Excel (ese sitio ve que se pidió la imagen, no tus datos). Las ya vistas
                quedan guardadas para verlas sin conexión.
              </span>
            </span>
            <input type="checkbox" className="h-6 w-6 shrink-0 accent-teal-700" checked={fotos} onChange={(e) => setFotos(e.target.checked)} />
          </label>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Almacenamiento persistente:{' '}
            {persistido === true ? 'concedido ✓' : persistido === false ? 'no concedido (el sistema podría borrar los datos si falta espacio)' : 'se pedirá al cargar un Excel'}
          </p>
        </Card>
        <p className="mt-4 text-center text-xs text-slate-400">
          Mis Planillas · versión {__APP_VERSION__}
          <br />
          Si el teléfono muestra una versión distinta a la del computador, cierra la app por completo y vuelve a abrirla con conexión.
        </p>
      </div>
    </>
  )
}

function Exportar() {
  const { cuentas, descuentos, cambios, ediciones } = useDatos()
  const [estado, setEstado] = useState<{ cual: string; r: Entrega | 'error' } | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const exportar = async (cual: string, base: string, generar: () => Uint8Array) => {
    setOcupado(cual)
    setEstado(null)
    try {
      const datos = generar()
      setEstado({ cual, r: await entregarArchivo(nombreArchivo(base), datos, MIME_XLSX) })
    } catch {
      setEstado({ cual, r: 'error' })
    } finally {
      setOcupado(null)
    }
  }
  const mensaje = (cual: string) => {
    if (estado?.cual !== cual) return null
    const textos: Record<Entrega | 'error', string> = {
      compartido: '✓ Listo',
      descargado: '✓ Descargado',
      cancelado: 'Cancelado',
      error: 'No se pudo generar el archivo.',
    }
    return <span className="text-xs text-slate-500 dark:text-slate-400">{textos[estado.r]}</span>
  }
  const boton = 'min-h-12 w-full rounded-xl border border-teal-700 font-semibold text-teal-800 disabled:opacity-50 dark:border-teal-500 dark:text-teal-300'
  return (
    <Card className="mt-3 text-sm">
      <h2 className="font-semibold">Exportar a Excel</h2>
      <h3 className="mt-2 font-medium">Tu Excel con los cambios</h3>
      <p className="mt-1 text-slate-600 dark:text-slate-300">
        Tu propio archivo (el último que cargaste), con sus fórmulas, formato y hojas, más lo que cambiaste en la app: pagos, estados, cobros, personas,
        turnos de horas extra y compensatorias, y ediciones de descuentos. Las filas nuevas van al final de cada tabla.
      </p>
      <div className="mt-3 space-y-2">
        <BotonMiExcel tipo="cuentas" />
        <BotonMiExcel tipo="descuentos" />
      </div>
      <h3 className="mt-4 font-medium">Resumen armado por la app</h3>
      <p className="mt-1 text-slate-600 dark:text-slate-300">
        Un Excel nuevo con lo que ves en la app y los cálculos ya hechos (montos, saldos, columna «Origen»). Se puede volver a cargar.
      </p>
      <div className="mt-3 space-y-2">
        <div>
          <button
            type="button"
            className={boton}
            disabled={!cuentas || ocupado !== null}
            onClick={() => cuentas && exportar('cuentas', 'Cuentas_y_trabajo', () => exportarCuentas(cuentas, cambios))}
          >
            {ocupado === 'cuentas' ? 'Generando…' : '⬇︎ Cuentas y trabajo'}
          </button>
          {mensaje('cuentas')}
        </div>
        <div>
          <button
            type="button"
            className={boton}
            disabled={!descuentos || ocupado !== null}
            onClick={() => descuentos && exportar('descuentos', 'Descuentos', () => exportarDescuentos(descuentos, ediciones))}
          >
            {ocupado === 'descuentos' ? 'Generando…' : '⬇︎ Descuentos'}
          </button>
          {mensaje('descuentos')}
        </div>
      </div>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
        En el teléfono se abre el menú de compartir (Guardar en Archivos, WhatsApp, correo); en el computador se descarga. Las fotos incrustadas no se
        exportan.
      </p>
    </Card>
  )
}

function Preferencias() {
  const { descuentos, extras, actualizarExtras } = useDatos()
  const sectores = [...new Set((descuentos?.datos.items ?? []).map((d) => d.sector).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'))
  const alternar = (s: string) =>
    actualizarExtras((e) => ({ ...e, misSectores: e.misSectores.includes(s) ? e.misSectores.filter((x) => x !== s) : [...e.misSectores, s] }))
  return (
    <Card className="mt-3 text-sm">
      <h2 className="font-semibold">Preferencias</h2>
      <h3 className="mt-2 font-medium">Mis sectores</h3>
      <p className="text-xs text-slate-500 dark:text-slate-400">Para "Lo mejor en tus sectores" en Descuentos (restaurantes con descuento ese día).</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {sectores.map((s) => (
          <Chip key={s} active={extras.misSectores.includes(s)} onClick={() => alternar(s)} className="min-h-10 px-3">
            {s}
          </Chip>
        ))}
        {sectores.length === 0 && <span className="text-xs text-slate-500">Carga el Excel de descuentos para elegir.</span>}
      </div>
      <h3 className="mt-4 font-medium">Recordar un cobro después de</h3>
      <Segmented
        value={String(extras.diasRecordarCobro)}
        onChange={(v) => actualizarExtras((e) => ({ ...e, diasRecordarCobro: Number(v) }))}
        options={['3', '7', '14', '30'].map((d) => ({ value: d, label: `${d} días` }))}
      />
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">En Personas se destacan con ⏰ los cobros enviados hace más tiempo que siguen sin pagar.</p>
    </Card>
  )
}

function Respaldo() {
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [pendiente, setPendiente] = useState<RespaldoLeido | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const descargar = async () => {
    setMensaje(null)
    try {
      const datos = await crearRespaldo()
      const r = await entregarArchivo(`Mis_Planillas_respaldo_${toIsoDate(today())}.json`, datos, 'application/json')
      setMensaje(r === 'cancelado' ? 'Cancelado.' : '✓ Copia lista. Guárdala en Archivos, iCloud o tu correo.')
    } catch {
      setMensaje('No se pudo crear la copia.')
    }
  }
  return (
    <Card className="mt-3 text-sm">
      <h2 className="font-semibold">Copia de seguridad</h2>
      <p className="mt-1 text-slate-600 dark:text-slate-300">
        Todo lo que la app guarda vive solo en este teléfono. La copia reúne tus Excel, los cambios hechos aquí, favoritos, ahorro, cobros enviados y
        preferencias en un archivo, para recuperarlos si borras la app o pasarlos a otro teléfono.
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={descargar} className="min-h-12 rounded-xl bg-teal-700 font-semibold text-white dark:bg-teal-600">
          ⬇︎ Crear copia
        </button>
        <button type="button" onClick={() => input.current?.click()} className="min-h-12 rounded-xl border border-slate-300 font-semibold dark:border-slate-700">
          Restaurar copia
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          try {
            setPendiente(leerRespaldo(await f.arrayBuffer()))
            setMensaje(null)
          } catch (err) {
            setMensaje(err instanceof Error ? err.message : 'No se pudo leer el archivo.')
          }
        }}
      />
      {pendiente && (
        <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
          <p>
            Copia del {fechaHora(pendiente.creado)} con {pendiente.archivos.map((a) => a.archivo).join(' y ') || 'datos de la app'}. Reemplaza todo lo que hay
            ahora en la app.
          </p>
          <div className="mt-2 flex gap-2">
            <button type="button" className="min-h-11 flex-1 rounded-xl border border-slate-300 font-semibold dark:border-slate-700" onClick={() => setPendiente(null)}>
              Cancelar
            </button>
            <button
              type="button"
              className="min-h-11 flex-1 rounded-xl bg-amber-600 font-semibold text-white"
              onClick={async () => {
                await restaurarRespaldo(pendiente)
                window.location.reload()
              }}
            >
              Sí, restaurar
            </button>
          </div>
        </div>
      )}
      {mensaje && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{mensaje}</p>}
    </Card>
  )
}
