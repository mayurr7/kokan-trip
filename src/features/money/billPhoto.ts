const MAX_EDGE = 1600
const MAX_BYTES = 400 * 1024

async function decode(file: Blob, name: string): Promise<ImageBitmap> {
  try { return await createImageBitmap(file) } catch (e) {
    // Most browsers other than Safari cannot open iPhone HEIC photos.
    if (!/hei[cf]/i.test(file.type) && !/\.hei[cf]$/i.test(name)) throw e
    const { heicTo } = await import('heic-to')
    return createImageBitmap(await heicTo({ blob: file, type: 'image/jpeg', quality: 0.9 }))
  }
}

/** Shrinks a photo to a JPEG of at most 1600px and about 400 KB. Throws if it is not a readable image. */
export async function compressImage(file: File): Promise<Blob> {
  const image = await decode(file, file.name)
  try {
    let edge = Math.min(MAX_EDGE, Math.max(image.width, image.height))
    let smallest: Blob | null = null
    for (let round = 0; round < 4; round++, edge *= 0.75) {
      const scale = edge / Math.max(image.width, image.height)
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Canvas is not available')
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      for (const quality of [0.82, 0.7, 0.55]) {
        const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality))
        if (!blob) throw new Error('Could not make a JPEG')
        if (blob.size <= MAX_BYTES) return blob
        smallest = blob
      }
    }
    return smallest!
  } finally { image.close() }
}
