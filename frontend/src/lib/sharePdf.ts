/**
 * Entrega un PDF al usuario. En el celular abre el menú «Compartir» de Android
 * (WhatsApp, correo, Drive, guardar en el teléfono...). Las demás plataformas
 * usan la impresión del navegador y no pasan por acá.
 */
function toBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes)
  let binary = ''
  for (let i = 0; i < view.length; i += 0x8000) binary += String.fromCharCode(...view.subarray(i, i + 0x8000))
  return btoa(binary)
}

export async function sharePdf(filename: string, bytes: ArrayBuffer, title: string): Promise<void> {
  // Se cargan recién acá para no sumar los plugins al resto de la app.
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')])

  const file = await Filesystem.writeFile({ path: filename, data: toBase64(bytes), directory: Directory.Cache })

  try {
    await Share.share({ title, files: [file.uri], dialogTitle: title })
  } finally {
    // El PDF contiene datos del cliente: no se deja una copia en el teléfono.
    await Filesystem.deleteFile({ path: filename, directory: Directory.Cache }).catch(() => undefined)
  }
}
