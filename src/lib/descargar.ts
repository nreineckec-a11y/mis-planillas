// Entrega un archivo generado en el dispositivo. En el teléfono abre el menú de
// compartir (Guardar en Archivos, WhatsApp, correo…); en el computador lo descarga.
// Nada se envía a ningún lado sin que la persona lo elija.

export type Entrega = 'compartido' | 'descargado' | 'cancelado'

export async function entregarArchivo(nombre: string, datos: Uint8Array, tipo: string): Promise<Entrega> {
  const blob = new Blob([datos as BlobPart], { type: tipo })
  const tactil = window.matchMedia?.('(pointer: coarse)').matches ?? false
  if (tactil && typeof File !== 'undefined') {
    const file = new File([blob], nombre, { type: tipo })
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: nombre })
        return 'compartido'
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return 'cancelado'
        // Si compartir falla por otra razón, se descarga.
      }
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return 'descargado'
}
