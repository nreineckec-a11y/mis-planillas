import { useMemo, useState } from 'react'
import { Chip, Etiqueta, Sheet, colorTarjeta, cx } from '../components/ui'
import { MESES, today, type Ymd } from '../lib/dates'
import { editar } from '../lib/descuentos/ediciones'
import { conEmoji, conEmojiCategoria } from '../lib/descuentos/emoji'
import type { DescuentoEnDias } from '../lib/descuentos/filtros'
import { revisarCategorias, type Problema } from '../lib/descuentos/revision'
import { nuevoId } from '../lib/cuentas/cambios'
import { clp, pct } from '../lib/format'
import type { Descuento } from '../lib/model'
import { norm, toNumber } from '../lib/text'
import { useDatos, useHoy } from '../state'

const INPUT = 'min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-950'
const BOTON = 'min-h-12 w-full rounded-xl bg-teal-700 font-semibold text-white disabled:opacity-50 dark:bg-teal-600'
const BOTON_SEC = 'min-h-12 w-full rounded-xl border border-slate-300 font-semibold dark:border-slate-700'

// ---------- Favoritos ----------

export function useFavoritos() {
  const { extras, actualizarExtras } = useDatos()
  const es = (comercio: string) => norm(comercio) in extras.favoritos
  const alternar = (comercio: string) =>
    actualizarExtras((e) => {
      const f = { ...e.favoritos }
      if (norm(comercio) in f) delete f[norm(comercio)]
      else f[norm(comercio)] = comercio
      return { ...e, favoritos: f }
    })
  return { es, alternar, cantidad: Object.keys(extras.favoritos).length }
}

/** Botones del detalle: favorito y "usé este descuento". */
export function AccionesDetalle({ d }: { d: Descuento }) {
  const fav = useFavoritos()
  const [ahorro, setAhorro] = useState(false)
  const es = fav.es(d.comercio)
  return (
    <>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => fav.alternar(d.comercio)} aria-pressed={es} className={cx(BOTON_SEC, es && 'border-amber-400 bg-amber-50 dark:bg-amber-950/50')}>
          {es ? '⭐ Favorito' : '☆ Favorito'}
        </button>
        <button type="button" onClick={() => setAhorro(true)} className={BOTON_SEC}>
          💰 Usé este descuento
        </button>
      </div>
      {ahorro && <FormAhorro d={d} onClose={() => setAhorro(false)} />}
    </>
  )
}

// ---------- Destacados de hoy ----------

export function Destacados({ aplican, onDetalle }: { aplican: DescuentoEnDias[]; onDetalle: (d: Descuento) => void }) {
  const { extras } = useDatos()
  const favoritos = aplican.filter((x) => norm(x.d.comercio) in extras.favoritos).slice(0, 5)
  const sectores = new Set(extras.misSectores)
  const enSectores = sectores.size
    ? aplican.filter((x) => sectores.has(x.d.sector) && /restaur/.test(norm(x.d.categoriaGrupo)) && !(norm(x.d.comercio) in extras.favoritos)).slice(0, 3)
    : []
  if (!favoritos.length && !enSectores.length) return null
  const fila = ({ d }: DescuentoEnDias) => (
    <li key={d.id}>
      <button type="button" onClick={() => onDetalle(d)} className="flex min-h-11 w-full items-center justify-between gap-3 py-1.5 text-left">
        <span className="min-w-0">
          <span className="block truncate font-semibold">{d.comercio}</span>
          <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
            {d.tarjeta}
            {d.sector ? ` · ${d.sector}` : ''}
          </span>
        </span>
        <span className="shrink-0 text-lg font-bold tabular-nums text-teal-700 dark:text-teal-400">{d.pct !== null ? pct(d.pct) : d.montoFijo !== null ? clp(d.montoFijo) : '—'}</span>
      </button>
    </li>
  )
  return (
    <section className="mt-4 rounded-2xl border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900 dark:bg-amber-950/30">
      {favoritos.length > 0 && (
        <>
          <h2 className="text-sm font-semibold">⭐ Tus favoritos</h2>
          <ul className="divide-y divide-amber-100 dark:divide-amber-900/60">{favoritos.map(fila)}</ul>
        </>
      )}
      {enSectores.length > 0 && (
        <>
          <h2 className={cx('text-sm font-semibold', favoritos.length > 0 && 'mt-2')}>🍽️ Lo mejor en tus sectores</h2>
          <ul className="divide-y divide-amber-100 dark:divide-amber-900/60">{enSectores.map(fila)}</ul>
        </>
      )}
    </section>
  )
}

// ---------- Ahorro ----------

function ahorroSugerido(d: Descuento, compra: number | null): number | null {
  if (d.montoFijo !== null && d.pct === null) return d.montoFijo
  if (compra === null || d.pct === null) return null
  const a = Math.round(compra * d.pct)
  return d.tope !== null ? Math.min(a, d.tope) : a
}

function FormAhorro({ d, onClose }: { d: Descuento; onClose: () => void }) {
  const { actualizarExtras } = useDatos()
  const hoy = today(useHoy())
  const [compraTxt, setCompraTxt] = useState('')
  const [ahorroTxt, setAhorroTxt] = useState('')
  const compra = compraTxt.trim() ? toNumber(compraTxt.trim()) : null
  const sugerido = ahorroSugerido(d, compra)
  const ahorro = ahorroTxt.trim() ? toNumber(ahorroTxt.trim()) : sugerido
  const valido = ahorro !== null && ahorro > 0
  return (
    <Sheet open onClose={onClose} titulo={`Usé el descuento en ${d.comercio}`}>
      <div className="space-y-4 pb-2">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {d.tarjeta} · {d.pct !== null ? pct(d.pct) : d.montoFijo !== null ? clp(d.montoFijo) : ''}
          {d.tope !== null ? ` · tope ${clp(d.tope)}` : ''}
        </p>
        {d.pct !== null && (
          <label className="block">
            <span className="text-sm font-medium">Monto de la cuenta (antes del descuento)</span>
            <input className={cx(INPUT, 'mt-1')} inputMode="numeric" value={compraTxt} onChange={(e) => setCompraTxt(e.target.value)} placeholder="Ej: 60000" autoFocus />
          </label>
        )}
        <label className="block">
          <span className="text-sm font-medium">Ahorro</span>
          <input className={cx(INPUT, 'mt-1')} inputMode="numeric" value={ahorroTxt} onChange={(e) => setAhorroTxt(e.target.value)} placeholder={sugerido !== null ? String(sugerido) : 'Ej: 15000'} />
          {sugerido !== null && !ahorroTxt && <span className="mt-1 block text-xs text-slate-500">Calculado: {clp(sugerido)}{d.tope !== null && compra !== null && compra * (d.pct ?? 0) > d.tope ? ' (llegó al tope)' : ''}</span>}
        </label>
        <button
          type="button"
          disabled={!valido}
          className={BOTON}
          onClick={async () => {
            await actualizarExtras((e) => ({
              ...e,
              ahorros: [...e.ahorros, { id: nuevoId(), fecha: hoy, comercio: d.comercio, tarjeta: d.tarjeta, compra, ahorro: Math.round(ahorro!) }],
            }))
            onClose()
          }}
        >
          Guardar ahorro
        </button>
      </div>
    </Sheet>
  )
}

const mesClave = (f: Ymd) => `${f.y}-${String(f.m).padStart(2, '0')}`

function SheetAhorro({ onClose }: { onClose: () => void }) {
  const { extras, actualizarExtras } = useDatos()
  const hoy = today(useHoy())
  const meses = [...new Set([mesClave(hoy), ...extras.ahorros.map((a) => mesClave(a.fecha))])].sort().reverse()
  const [mes, setMes] = useState(meses[0])
  const delMes = extras.ahorros.filter((a) => mesClave(a.fecha) === mes).sort((a, b) => b.fecha.d - a.fecha.d)
  const total = delMes.reduce((s, a) => s + a.ahorro, 0)
  const porTarjeta = new Map<string, number>()
  delMes.forEach((a) => porTarjeta.set(a.tarjeta, (porTarjeta.get(a.tarjeta) ?? 0) + a.ahorro))
  const nombreMes = (k: string) => `${MESES[Number(k.slice(5)) - 1]} ${k.slice(0, 4)}`
  return (
    <Sheet open onClose={onClose} titulo="💰 Mi ahorro">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {meses.map((m) => (
          <Chip key={m} active={m === mes} onClick={() => setMes(m)} className="min-h-10 whitespace-nowrap px-3">
            {nombreMes(m)}
          </Chip>
        ))}
      </div>
      <div className="mt-3 text-3xl font-bold tabular-nums text-teal-700 dark:text-teal-400">{clp(total)}</div>
      <p className="text-sm text-slate-500">ahorrado en {nombreMes(mes)}</p>
      {porTarjeta.size > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {[...porTarjeta].sort((a, b) => b[1] - a[1]).map(([t, v]) => (
            <li key={t} className="flex items-center justify-between gap-3">
              <Etiqueta className={colorTarjeta(t)}>{t}</Etiqueta>
              <span className="font-semibold tabular-nums">{clp(v)}</span>
            </li>
          ))}
        </ul>
      )}
      <ul className="mt-4 divide-y divide-slate-100 text-sm dark:divide-slate-800">
        {delMes.map((a) => (
          <li key={a.id} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0">
              <span className="block font-medium">{a.comercio}</span>
              <span className="block text-xs text-slate-500">
                {a.fecha.d} {MESES[a.fecha.m - 1].slice(0, 3)} · {a.tarjeta}
                {a.compra !== null ? ` · cuenta ${clp(a.compra)}` : ''}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <span className="font-semibold tabular-nums">{clp(a.ahorro)}</span>
              <button type="button" aria-label="Eliminar" className="min-h-11 min-w-11 text-rose-600" onClick={() => actualizarExtras((e) => ({ ...e, ahorros: e.ahorros.filter((x) => x.id !== a.id) }))}>
                ✕
              </button>
            </span>
          </li>
        ))}
        {delMes.length === 0 && <li className="py-6 text-center text-slate-500">Sin ahorros registrados. En el detalle de un descuento, toca "💰 Usé este descuento".</li>}
      </ul>
    </Sheet>
  )
}

// ---------- Novedades ----------

function SheetNovedades({ onClose }: { onClose: () => void }) {
  const { extras } = useDatos()
  const n = extras.novedades
  if (!n) return null
  const grupo = (titulo: string, filas: { comercio: string; tarjeta: string; dia: string; texto: string }[]) =>
    filas.length > 0 && (
      <section className="mt-4">
        <h3 className="text-sm font-semibold">
          {titulo} ({filas.length})
        </h3>
        <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
          {filas.map((f, i) => (
            <li key={i} className="flex items-baseline justify-between gap-3 py-1.5">
              <span className="min-w-0">
                <span className="block font-medium">{f.comercio}</span>
                <span className="block text-xs text-slate-500">
                  {f.tarjeta} · {f.dia}
                </span>
              </span>
              <span className="shrink-0 font-semibold tabular-nums">{f.texto}</span>
            </li>
          ))}
        </ul>
      </section>
    )
  return (
    <Sheet open onClose={onClose} titulo="🆕 Novedades">
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {n.titulo ?? 'Excel nuevo'} comparado con {n.anterior ?? 'el anterior'} (por comercio, tarjeta y día).
      </p>
      {grupo('Nuevos', n.nuevos.map((x) => ({ ...x, texto: x.valor })))}
      {grupo('Cambiaron', n.cambiados.map((x) => ({ ...x, texto: `${x.antes} → ${x.ahora}` })))}
      {grupo('Ya no están', n.desaparecidos.map((x) => ({ ...x, texto: x.valor })))}
    </Sheet>
  )
}

// ---------- Revisar categorías ----------

function SheetRevision({ problemas, base, onClose }: { problemas: Problema[]; base: Descuento[]; onClose: () => void }) {
  const { actualizarEdiciones, actualizarExtras } = useDatos()
  const [abierto, setAbierto] = useState<string | null>(problemas[0] ? `${problemas[0].tipo}|${problemas[0].clave}` : null)
  const titulos: Record<Problema['tipo'], string> = {
    'por-confirmar': 'Tipo por confirmar',
    'tipo-no-corresponde': 'Subcategoría que no corresponde',
    'varias-categorias': 'Varias categorías',
  }
  // La corrección se guarda sobre el descuento tal como viene del Excel.
  const corregir = (p: Problema, valor: string) => {
    const original = base.find((x) => x.id === p.ejemplo.id) ?? p.ejemplo
    return actualizarEdiciones((c) => editar(c, original, 'comercio', { [p.campo]: valor }))
  }
  return (
    <Sheet open onClose={onClose} titulo="🏷️ Revisar categorías">
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Toca la opción correcta: se corrige en todos los descuentos de ese comercio y se mantiene en los meses siguientes (queda en "ediciones hechas en la
        app" y sale en tu Excel con los cambios).
      </p>
      {problemas.length === 0 && <p className="py-8 text-center text-sm text-slate-500">Todo en orden. 🎉</p>}
      <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
        {problemas.map((p) => {
          const k = `${p.tipo}|${p.clave}`
          return (
            <li key={k} className="py-2">
              <button type="button" onClick={() => setAbierto(abierto === k ? null : k)} className="flex min-h-11 w-full items-center justify-between gap-3 text-left">
                <span className="min-w-0">
                  <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">{titulos[p.tipo]}</span>
                  <span className="block font-semibold">{p.comercio}</span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">{p.detalle}</span>
                </span>
                <span aria-hidden>{abierto === k ? '⌃' : '⌄'}</span>
              </button>
              {abierto === k && (
                <div className="mt-2">
                  <div className="flex flex-wrap gap-2">
                    {p.opciones.map((o) => (
                      <Chip key={o} onClick={() => corregir(p, o)} className="min-h-10 px-3">
                        {p.campo === 'tipo' ? conEmoji(o) : conEmojiCategoria(o)}
                      </Chip>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="mt-2 min-h-11 text-sm font-semibold text-slate-500 underline"
                    onClick={() => actualizarExtras((e) => ({ ...e, categoriasRevisadas: [...e.categoriasRevisadas, p.clave] }))}
                  >
                    Está bien así
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </Sheet>
  )
}

// ---------- Barra de accesos ----------

export function BarraExtras({ items, base }: { items: Descuento[]; base: Descuento[] }) {
  const { extras } = useDatos()
  const hoy = today(useHoy())
  const [abierto, setAbierto] = useState<'ahorro' | 'novedades' | 'revision' | null>(null)
  const { actualizarExtras } = useDatos()
  const problemas = useMemo(() => revisarCategorias(items, extras.categoriasRevisadas), [items, extras.categoriasRevisadas])
  const ahorroMes = extras.ahorros.filter((a) => a.fecha.y === hoy.y && a.fecha.m === hoy.m).reduce((s, a) => s + a.ahorro, 0)
  const nov = extras.novedades
  const nNov = nov ? nov.nuevos.length + nov.cambiados.length + nov.desaparecidos.length : 0
  return (
    <>
      <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Accesos">
        <Chip onClick={() => setAbierto('ahorro')} className="min-h-10 whitespace-nowrap px-3">
          💰 Ahorro {clp(ahorroMes)}
        </Chip>
        {nov && nNov > 0 && (
          <Chip
            onClick={() => {
              setAbierto('novedades')
              if (!nov.vista) void actualizarExtras((e) => (e.novedades ? { ...e, novedades: { ...e.novedades, vista: true } } : e))
            }}
            className={cx('min-h-10 whitespace-nowrap px-3', !nov.vista && 'border-sky-400 bg-sky-50 dark:bg-sky-950/60')}
          >
            🆕 Novedades {nNov}
          </Chip>
        )}
        {problemas.length > 0 && (
          <Chip onClick={() => setAbierto('revision')} className="min-h-10 whitespace-nowrap px-3">
            🏷️ Revisar categorías {problemas.length}
          </Chip>
        )}
      </div>
      {abierto === 'ahorro' && <SheetAhorro onClose={() => setAbierto(null)} />}
      {abierto === 'novedades' && <SheetNovedades onClose={() => setAbierto(null)} />}
      {abierto === 'revision' && <SheetRevision problemas={problemas} base={base} onClose={() => setAbierto(null)} />}
    </>
  )
}
