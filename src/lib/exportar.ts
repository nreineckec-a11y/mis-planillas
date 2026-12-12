// Exporta lo que muestra la app a .xlsx (en el dispositivo). Las hojas usan los mismos
// nombres y encabezados que los Excel de origen, así el archivo se puede volver a cargar.
import { agruparPorMes, calcularComp, ESTADOS_HE, montoHE, neto, ordenarComp, ordenarHE, resumenPersonal, textoFechaHE, totalesComp, totalesHE, valorHoraHE } from './cuentas/calc'
import { combinarComp, combinarHE, type CambiosTrabajo } from './cuentas/cambios'
import { combinarPersonal } from './cuentas/cambiosPersonal'
import { DIAS, MESES, toDayNumber, toIsoDate, today, weekday, type Ymd } from './dates'
import type { DiaDcto, RegistroCuentas, RegistroDescuentos } from './model'
import { aplicarEdiciones, NOMBRE_CAMPO, SIN_EDICIONES, type CambiosDescuentos, type CampoEditable } from './descuentos/ediciones'
import { escribirLibro, type CeldaW, type HojaW } from './xlsx/writer'

const ENC = { negrita: true, relleno: 'E2E8F0' } as const
const AMARILLO = 'FFF2CC'
const CELESTE = 'DDEBF7'
const h = (v: string): CeldaW => ({ v, e: ENC })
const clp = (v: number | null | undefined): CeldaW => ({ v: v ?? null, e: { formato: 'clp' } })
const num = (v: number | null | undefined): CeldaW => ({ v: v ?? null, e: { formato: 'num' } })
const fecha = (y: Ymd): CeldaW => ({ v: toDayNumber(y) + 25569, e: { formato: 'fecha' } })
const negrita = (v: string | number): CeldaW => ({ v, e: { negrita: true } })

export const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

// ---------- Cuentas y trabajo ----------

export function hojasCuentas(r: RegistroCuentas, cambios: CambiosTrabajo, ahora = new Date()): HojaW[] {
  const hoy = today(ahora)
  const hojas: HojaW[] = []
  const resumen: HojaW = { nombre: 'Resumen', filas: [], anchos: [34, 18, 18, 18, 18] }
  hojas.push(resumen)
  resumen.filas.push([negrita('Mis Planillas — cuentas y trabajo')])
  resumen.filas.push([`Exportado el ${toIsoDate(hoy)} desde la app, con los cambios hechos en ella. Archivo de origen: ${r.archivo}.`])
  resumen.filas.push([])

  // Personas
  const vista = combinarPersonal(r.datos.personal, cambios)
  if (r.datos.personal || vista.items.length) {
    const rp = resumenPersonal(vista)
    resumen.filas.push([negrita('Personas'), h('Me deben'), h('Yo debo'), h('Neto pendiente'), h('Ya pagado (neto)')])
    resumen.filas.push(['Total', clp(rp.meDebenPendiente), clp(rp.yoDeboPendiente), clp(rp.netoPendiente), clp(rp.netoPagado)])
    resumen.filas.push([])

    hojas.push({
      nombre: 'Personal - Resumen',
      encabezado: 1,
      anchos: [28, 18, 18, 18, 16, 18],
      filas: [
        [h('Persona'), h('Me debe (pendiente)'), h('Yo debo (pendiente)'), h('Neto pendiente'), h('Ítems pendientes'), h('Neto ya pagado')],
        ...rp.personas.map((p) => {
          const meDebe = p.pendientes.filter((i) => i.direccion === 'me_debe').reduce((a, i) => a + i.monto, 0)
          const yoDebo = p.pendientes.filter((i) => i.direccion === 'yo_debo').reduce((a, i) => a + i.monto, 0)
          return [p.persona, clp(meDebe), clp(yoDebo), clp(p.netoPendiente), p.pendientes.length, clp(p.netoPagado)]
        }),
      ],
    })
    hojas.push({
      nombre: 'Personal - Detalle',
      encabezado: 1,
      anchos: [30, 24, 12, 14, 9, 14, 26],
      filas: [
        [h('Concepto'), h('Persona'), h('Dirección'), h('Monto (CLP)'), h('Pagado'), h('Neto'), h('Origen')],
        ...vista.items.map((i) => [
          i.concepto,
          i.persona,
          i.direccion === 'me_debe' ? 'Me debe' : i.direccion === 'yo_debo' ? 'Yo debo' : '',
          clp(i.monto),
          i.pagado ? 'Sí' : 'No',
          clp(neto(i)),
          i.origen === 'app' ? 'Agregado en la app' : i.modificado ? 'Pago cambiado en la app' : 'Excel',
        ]),
      ],
    })
  }

  // Horas extra
  for (const hoja of r.datos.horasExtra) {
    const he = combinarHE(hoja, cambios)
    const filas = ordenarHE(he.filas, he.anio, 'asc')
    const t = totalesHE(he)
    resumen.filas.push([negrita(`Horas extra ${he.anio ?? ''}`.trim()), h('Horas'), h('Monto bruto estimado')])
    for (const e of [...ESTADOS_HE, 'Total'] as const) resumen.filas.push([e, num(t[e].horas), clp(t[e].monto)])
    resumen.filas.push([])
    hojas.push({
      nombre: hoja.hoja,
      encabezado: 5,
      anchos: [12, 16, 30, 9, 10, 12, 18, 12, 24, 30, 22],
      filas: [
        ['Valor hora ordinaria', clp(he.valorHora)],
        ['Factor 25%', num(he.factor25)],
        ['Factor 50%', num(he.factor50)],
        [],
        [h('Mes'), h('Fecha'), h('Detalle'), h('Horas'), h('Recargo'), h('Valor hora'), h('Monto bruto estimado'), h('Estado'), h('Liquidación en que se pagó'), h('Observaciones'), h('Origen')],
        ...agruparPorMes(filas).flatMap((g) =>
          g.filas.map((f) => [
            f.mes,
            textoFechaHE(f),
            f.detalle,
            num(f.horas),
            f.recargo ? `${f.recargo}%` : '',
            clp(valorHoraHE(he, f)),
            clp(montoHE(he, f)),
            f.estado ?? f.estadoRaw,
            f.liquidacion,
            f.observaciones,
            f.origen === 'app' ? 'Agregado en la app' : f.modificado ? 'Estado cambiado en la app' : 'Excel',
          ]),
        ),
      ],
    })
  }

  // Compensatorias
  for (const hoja of r.datos.compensatorias) {
    const co = combinarComp(hoja, cambios)
    const filas = ordenarComp(calcularComp(co, hoy), 'asc')
    const t = totalesComp(filas)
    resumen.filas.push([negrita(`Compensatorias ${co.anio ?? ''} (al ${toIsoDate(hoy)})`.trim()), h('Realizadas'), h('Programadas'), h('Total')])
    resumen.filas.push(['Horas generadas', num(t.Realizada.generadas), num(t.Programada.generadas), num(t.Total.generadas)])
    resumen.filas.push(['Horas tomadas', num(t.Realizada.tomadas), num(t.Programada.tomadas), num(t.Total.tomadas)])
    resumen.filas.push(['Saldo a favor (horas)', num(t.Realizada.saldo), num(t.Programada.saldo), num(t.Total.saldo)])
    resumen.filas.push(['Equivalente ($)', clp(t.Realizada.equivalente), clp(t.Programada.equivalente), clp(t.Total.equivalente)])
    resumen.filas.push([])
    hojas.push({
      nombre: hoja.hoja,
      encabezado: 5,
      anchos: [12, 12, 11, 30, 10, 10, 8, 14, 12, 12, 12, 14, 30, 20],
      filas: [
        ['Factor 25% (semana)', num(co.factor25)],
        ['Factor 50% (fds/feriado)', num(co.factor50)],
        ['Valor hora ordinaria', clp(co.valorHora)],
        [],
        [
          h('Mes'), h('Fecha'), h('Día'), h('Detalle'), h('Horas trabajadas'), h('Recargo'), h('Factor'), h('Horas compensatorias generadas'),
          h('Estado'), h('Horas ya tomadas'), h('Saldo a favor'), h('Equivalente ($)'), h('Observaciones'), h('Origen'),
        ],
        ...filas.map((f) => [
          MESES[f.fecha.m - 1].replace(/^./, (c) => c.toUpperCase()),
          fecha(f.fecha),
          DIAS[weekday(f.fecha)],
          f.detalle,
          num(f.horasTrabajadas),
          f.recargo ? `${f.recargo}%` : '',
          num(f.factor),
          num(f.generadas),
          f.estado,
          num(f.horasTomadas),
          num(f.saldo),
          clp(f.equivalente),
          f.observaciones,
          f.origen === 'app' ? 'Agregado en la app' : 'Excel',
        ]),
      ],
    })
  }
  return hojas
}

// ---------- Descuentos ----------

const TEXTO_DIA = (d: DiaDcto) => (typeof d === 'number' ? DIAS[d] : d === 'todos' ? 'Todos los días' : 'Fechas específicas')

export function hojasDescuentos(r: RegistroDescuentos, ediciones: CambiosDescuentos = SIN_EDICIONES, ahora = new Date()): HojaW[] {
  const { titulo } = r.datos
  const items = aplicarEdiciones(r.datos.items, ediciones)
  const editadas = items.filter((d) => d.editados?.length).length
  const porTarjeta = new Map<string, number>()
  items.forEach((d) => porTarjeta.set(d.tarjeta, (porTarjeta.get(d.tarjeta) ?? 0) + 1))
  const resumen: HojaW = {
    nombre: 'Resumen',
    anchos: [44, 12],
    filas: [
      // A1: título del set (la app lee de aquí el mes al volver a cargarlo).
      [negrita(titulo ?? 'Descuentos')],
      [`Exportado el ${toIsoDate(today(ahora))} desde la app. Archivo de origen: ${r.archivo}. Las fotos incrustadas no se incluyen; los enlaces de foto sí.`],
      [editadas ? `${editadas} filas con ediciones hechas en la app: celdas en celeste y columna «Editado en la app».` : 'Sin ediciones hechas en la app.'],
      [],
      [h('Tarjeta'), h('Filas')],
      ...[...porTarjeta].sort((a, b) => b[1] - a[1]).map(([t, n]) => [t, n]),
      [negrita('Total'), negrita(items.length)],
    ],
  }
  const encabezados = [
    'Día', 'Fecha específica', '% dcto.', 'Monto fijo', 'Tope ($)', 'Tipo de tope', 'Tarjeta', 'Comercio', 'Categoría', 'Tipo / subcategoría',
    'Comuna / región', 'Sector', 'Zona (RM/online o Regiones)', 'Canal', 'Tarjetas que aplican', 'Vigencia', 'Condiciones', 'Verificación',
    'Fuente (link a la ficha)', 'Foto', 'Editado en la app',
  ]
  const porDia: HojaW = {
    nombre: 'Por día',
    encabezado: 1,
    anchos: [14, 16, 8, 11, 11, 18, 26, 28, 24, 22, 22, 18, 14, 16, 26, 18, 40, 22, 40, 40, 30],
    filas: [
      encabezados.map(h),
      ...items.map((d) => {
        const marca = d.noVerificado ? { relleno: AMARILLO } : undefined
        const ed = new Set(d.editados ?? [])
        // Celdas editadas en la app en celeste (el amarillo de "no verificado" tiene prioridad).
        const c = (campo: string, v: CeldaW['v'], e?: CeldaW['e']): CeldaW => ({ v, e: ed.has(campo) && !e?.relleno ? { ...e, relleno: CELESTE } : e })
        return [
          TEXTO_DIA(d.dia),
          d.fechaEspecifica,
          c('pct', d.pct, { formato: 'pct' }),
          c('montoFijo', d.montoFijo, { formato: 'clp' }),
          c('tope', d.tope, { formato: 'clp' }),
          c('tipoTope', d.tipoTope),
          d.tarjeta,
          c('comercio', d.comercio, marca),
          c('categoria', d.categoria),
          c('tipo', d.tipo),
          c('comuna', d.comuna),
          c('sector', d.sector),
          c('zona', d.zona),
          c('canal', d.canal),
          d.tarjetasAplican,
          c('vigencia', d.vigencia),
          c('condiciones', d.condiciones),
          c('verificacion', d.verificacion, marca),
          d.fuente ?? '',
          d.foto && !d.foto.startsWith('img:') && !d.foto.startsWith('data:') ? d.foto : '',
          (d.editados ?? []).map((k) => NOMBRE_CAMPO[k as CampoEditable] ?? k).join(', '),
        ]
      }),
    ],
  }
  return [resumen, porDia]
}

export function nombreArchivo(base: string, ahora = new Date()): string {
  return `${base}_${toIsoDate(today(ahora))}.xlsx`
}

export const exportarCuentas = (r: RegistroCuentas, c: CambiosTrabajo, ahora?: Date) => escribirLibro(hojasCuentas(r, c, ahora))
export const exportarDescuentos = (r: RegistroDescuentos, ediciones?: CambiosDescuentos, ahora?: Date) => escribirLibro(hojasDescuentos(r, ediciones, ahora))
